import { Scene, type ShaderMaterial } from 'three';
import { CamelAudio } from './audio/CamelAudio';
import { Commentator } from './audio/Commentator';
import { CAM_LABEL, CameraRig, SHADOW_RADIUS, type CamContext } from './camera/CameraRig';
import { MenuFraming } from './camera/MenuFraming';
import { LineupPreview } from './menu/LineupPreview';
import { Showcase } from './menu/Showcase';
import type { CarFleet } from './cars/CarFleet';
import { RACE } from './config';
import { loadContent, nextFrame } from './core/loadContent';
import { RenderSurface } from './core/RenderSurface';
import { BlobShadows, type BlobSpot } from './fx/BlobShadows';
import { CamelPost } from './fx/CamelPost';
import { ContactShadows } from './fx/ContactShadows';
import { LensFlare } from './fx/LensFlare';
import { Dust } from './fx/Dust';
import { ScreenFeed } from './fx/ScreenFeed';
import { Commentary } from './game/Commentary';
import { RaceDirector } from './game/RaceDirector';
import { RaceSounds } from './game/RaceSounds';
import { Input } from './input/Input';
import { NO_INPUT } from './input/PlayerInput';
import { RaceHost, savedHost, type HostSave, type NoticeKind } from './multi/RaceHost';
import { makeField, type CamelDef } from './race/field';
import { Race, type Runner } from './race/Race';
import { tr } from './i18n/locale';
import { QUALITY, RACE_CAMS, saveSettings, type RaceCam, type Settings } from './settings';
import { $, camelName } from './ui/dom';
import type { Hud, HomeHandlers } from './ui/Hud';
import { isTouchDevice } from './util/device';
import { TwoFinger } from './input/TwoFinger';
import { ordinal } from './util/format';
import { STATIC_LAYER } from './world/environment';
import type { World } from './world/World';

type Phase = 'home' | 'menu' | 'lobby' | 'practice' | 'intro' | 'countdown' | 'running' | 'results';

/** Seconds of start-camera orbit before the countdown begins. */
const INTRO_TIME = 2.6;

/**
 * Owns the systems and runs the flow: loading → menu → intro → countdown → race → results,
 * plus pause/settings and the frame loop. Multiplayer swaps the menu for the lobby: the phones
 * ride their camels through `RaceHost`, and the computer rides the rest.
 */
export class Game {
  private readonly surface: RenderSurface;
  private readonly scene = new Scene();
  private readonly dust = new Dust(2600);
  private readonly rig: CameraRig;
  private readonly framing: MenuFraming;
  private showcase!: Showcase;
  private readonly director: RaceDirector;
  private readonly input = new Input();
  private readonly touchUI = isTouchDevice();
  private readonly fingers: TwoFinger;
  // built once the assets are in
  private race!: Race;
  private world!: World;
  private fleet!: CarFleet;
  private post!: CamelPost;
  private sounds!: RaceSounds;
  /** The Arabic race caller (recorded clips; silent until `npm run audio` has made them). */
  private commentary!: Commentary;
  private gruntAt = 0;
  /** When the practice camel crossed the finish line (game time), or −1. */
  private practiceEndAt = -1;
  private feed: ScreenFeed | null = null;
  /** Low: soft ovals under camels and cars in place of the live shadow map. */
  private readonly blobs = new BlobShadows();
  private readonly blobSpots: BlobSpot[] = [];
  /** Every quality: the sand darkening under each camel and its hooves, so they stand in it. */
  private readonly contact = new ContactShadows();
  /** High: lens flare, sun rays and summer haze over the frame. */
  private flare!: LensFlare;

  private phase: Phase = 'home';
  private ready = false;
  private pendingStart: 'practice' | 'race' | null = null;
  private preview?: LineupPreview;
  private paused = false;
  private phaseT = 0;
  private elapsed = 0;
  private last = performance.now();
  private field: CamelDef[] = [];
  private selected = 0;
  private distance: number = RACE.defaultDistance;
  private resultsAt = -1;
  private leaderFinishedAt = -1;
  private hudTimer = 0;
  private lastCount = -1;
  private settingsFromPause = false;
  /** Multiplayer: the room this screen hosts (null in single player). */
  private host: RaceHost | null = null;
  private tickTimer = 0;

  readonly homeActions: HomeHandlers = {
    play: () => this.play(), host: () => this.openMulti(),
    practice: () => this.practiceRun(), settings: () => this.openSettings(),
  };

  constructor(container: HTMLElement, private readonly hud: Hud, private readonly settings: Settings, private readonly audio: CamelAudio) {
    this.surface = new RenderSurface(container, QUALITY[this.settings.quality]);

    // pale red-desert dust. The colour is linear HDR so it still reads lighter than the
    // sunlit sand after tone mapping (a plain sRGB beige comes out the same shade as the ground).
    const dustMat = this.dust.points.material as ShaderMaterial;
    dustMat.uniforms.uColor.value.setRGB(1.55, 1.25, 1.0);
    dustMat.uniforms.uOpacity.value = 0.2;

    this.rig = new CameraRig(innerWidth / innerHeight);
    this.rig.shake = this.settings.shake;
    this.framing = new MenuFraming(this.rig.camera);
    this.director = new RaceDirector(this.rig, this.settings.camera);

    const S = this.settings;
    this.hud.race.setHints(S.hints);
    this.hud.race.onPause(() => this.togglePause());
    this.hud.touch.bind(this.input.touch);
    // two-finger controls on the race view (touch screens); every gesture lights its side of the screen
    this.fingers = new TwoFinger($('swipe-zone'));
    this.fingers.onGesture = (g, side) => {
      if (g !== 'drift') this.hud.touch.flash(side, g);
      if (g !== 'tap' || this.fingers.rhythm.mode === 'pace') this.hud.practice.gesture(g);
    };
    this.applyControls();

    this.surface.onResize((w, h, pr) => {
      this.rig.camera.aspect = w / h;
      this.rig.camera.updateProjectionMatrix();
      this.post?.setSize(w, h, pr);
    });
  }

  private get renderer() {
    return this.surface.renderer;
  }

  /** Home and the selection controls are live throughout the background build. */
  async start() {
    this.commentary = new Commentary(new Commentator(this.audio));
    this.commentary.enabled = this.settings.commentary;
    this.useField(makeField());
    document.body.classList.add('awaiting-lineup');
    this.renderer.setAnimationLoop(this.frame);
    const resume = savedHost();
    if (resume) this.openMulti(resume);

    const progress = (fraction: number, label: string) => {
      this.hud.loader.progress(fraction, label);
      this.hud.menu.setProgress(fraction);
    };
    const quality = this.settings.quality;
    const content = await loadContent(this.renderer, this.scene, quality, progress, makeCamel => {
      this.showcase = new Showcase(makeCamel);
      this.showcase.setField(this.field);
      this.showcase.select(this.selected, true);
      this.showcase.show(this.phase === 'menu' || this.phase === 'lobby');
      this.preview = new LineupPreview(this.showcase, this.contact);
      this.scene.add(this.showcase.fx.light, this.showcase.fx.light.target);
      this.race = new Race(this.scene, this.dust, makeCamel);
      this.race.setField(this.field, this.selected);
      this.commentary.setField(this.race.runners);
    });
    this.world = content.world;
    this.rig.camera.layers.enable(STATIC_LAYER);
    this.fleet = content.fleet;
    this.placeStart(this.distance);
    this.scene.add(this.fleet.group, this.dust.points);
    this.post = new CamelPost(this.renderer, this.scene, this.rig.camera);
    this.flare = new LensFlare(this.renderer, this.rig.camera);
    this.scene.add(this.flare.occluder, this.blobs.mesh);
    this.applyQuality();
    this.sounds = new RaceSounds(this.audio, this.rig, this.race, this.fleet);
    const onSprint = this.race.onSprint;
    this.race.onSprint = (r) => {
      onSprint?.(r);
      this.commentary.sprint(r, this.race);
    };
    this.race.onFinish = (r) => this.onRunnerFinished(r);
    this.race.onSpent = (r) => {
      if (r !== this.race.player) return;
      if (!this.host) this.hud.messages.toast(tr('Out of stamina! Pace to recover'));
      this.commentary.spent(r);
    };

    progress(0.97, tr('Warming up'));
    await nextFrame();
    if (this.phase === 'home') this.rig.update(0, this.camContext());
    try {
      await this.renderer.compileAsync(this.scene, this.rig.camera);
    } catch {
      /* compile on first draw instead */
    }
    this.preview?.dispose();
    this.preview = undefined;
    this.scene.add(this.showcase.group, this.contact.mesh);
    this.world.bakeShadows();
    const queued = this.hud.menu.queued;
    progress(1, tr('Ready'));
    document.body.classList.remove('awaiting-lineup');
    this.ready = true;
    this.last = performance.now();
    const pending = this.pendingStart;
    if (pending) this.cancelWait();
    if (pending === 'race' || (queued && this.phase === 'menu')) this.beginRace();
    if (pending === 'practice') this.practiceRun();
  }

  private waitForVenue(action: 'practice' | 'race') {
    if (this.ready) return false;
    this.pendingStart = action;
    this.hud.loader.show(() => this.cancelWait());
    return true;
  }

  private cancelWait() {
    this.input.endFrame();
    this.pendingStart = null;
    this.hud.loader.hide();
  }

  /** The home screen: key art, title and PLAY (the selection is set up behind it). */
  private toHome() {
    this.hud.menu.hide();
    this.showcase?.show(false); // the line-up and its key light are the selection screen's only
    this.phase = 'home';
    this.hud.home.show(this.homeActions);
  }

  /** PLAY: start the sound (needs this tap) and go to the camel selection. */
  private play() {
    if (this.phase !== 'home' || this.paused) return;
    this.audio.start();
    this.hud.home.hide();
    this.toMenu();
  }

  // ------------------------------------------------------------ multiplayer

  /** Host a room on this screen and show the lobby (`resume`: reopen the room this page had before a reload). */
  private openMulti(resume: HostSave | null = null) {
    if (this.phase !== 'home' || this.host) return;
    this.audio.start();
    this.hud.home.hide();
    const lobby = this.hud.lobby;
    if (resume) {
      this.distance = resume.distance;
      // the same camels the riders picked from before the reload
      if (Array.isArray(resume.field) && resume.field.length === this.field.length) this.useField(resume.field);
    }
    const host = (this.host = new RaceHost({
      room: (code, url) => lobby.setRoom(code, url),
      change: () => lobby.setSeats(host.seatViews()),
      start: () => this.beginRace(),
      notice: (kind, name, post) => this.onNotice(kind, name, post),
      error: (type) =>
        lobby.setStatus(
          type === 'network' || type === 'server-error' || type === 'socket-error'
            ? 'No internet connection: the room needs it to let phones in.'
            : 'Couldn’t open the room ({0}). Go back and try again.',
          type,
        ),
    }));
    void host.open(this.field, this.distance, resume);
    this.toLobby();
  }

  /** The multiplayer lobby over the camels standing in the desert. */
  private toLobby() {
    const host = this.host;
    if (!host) return this.toMenu();
    this.paused = false;
    this.hud.pause.hide();
    this.hud.settings.hide();
    this.hud.results.hide();
    this.hud.menu.hide();
    this.applyDistance(this.distance);
    this.resetFlow();
    this.phase = 'lobby';
    this.rig.setMode('menu');
    this.hud.race.show(false);
    this.hud.touch.show(false);
    this.showcase?.show(true);
    this.showcase?.select(this.selected, true);
    host.setPhase('lobby');
    this.hud.lobby.setSeats(host.seatViews());
    this.hud.lobby.show(this.distance, {
      start: () => this.beginRace(),
      back: () => this.leaveMulti(),
      distance: (d) => {
        this.applyDistance(d);
        host.setDistance(d);
      },
      fresh: () => this.newField(),
      settings: () => this.openSettings(),
    });
  }

  /** Close the room on purpose (the phones stop retrying) and go home. */
  private leaveMulti() {
    this.host?.close(true);
    this.host = null;
    this.hud.lobby.hide();
    this.showcase?.show(false);
    this.race?.setPlayer(this.selected);
    this.fleet?.setPlayer(this.race.player);
    this.resetFlow();
    this.toHome();
  }

  /** Riders joining, dropping and coming back: a toast on the race screen. */
  private onNotice(kind: NoticeKind, name: string, post: number) {
    const racing = this.phase === 'intro' || this.phase === 'countdown' || this.phase === 'running';
    const text: Record<NoticeKind, string> = {
      joined: tr('{0} rides No. {1}', name, post),
      lost: racing ? tr('{0} lost connection: the computer rides No. {1}', name, post) : tr('{0} lost connection', name),
      left: racing ? tr('{0} left: the computer rides No. {1}', name, post) : tr('{0} left', name),
      back: tr('{0} is back', name),
    };
    this.hud.messages.toast(text[kind]);
  }

  /**
   * Who rides what this frame. Single player: the focus camel takes the keys and buttons. Multiplayer:
   * every camel whose phone is connected is ridden by it; a camel whose phone dropped is the computer's
   * until it returns. `live` is false outside the race (no input then).
   */
  private applyInputs(live: boolean) {
    const host = this.host;
    if (!host) return this.race.setSolo(live ? this.input.read() : NO_INPUT);
    for (const r of this.race.runners) {
      r.human = host.isRidden(r.def.post);
      r.input = live && r.human ? host.inputFor(r.def.post) : NO_INPUT;
    }
  }

  /** Each rider's phone gets its camel's place, stamina and speed ten times a second. */
  private sendTicks(raw: number) {
    const host = this.host;
    const p = this.phase;
    if (!host || (p !== 'intro' && p !== 'countdown' && p !== 'running')) return;
    this.tickTimer -= raw;
    if (this.tickTimer > 0) return;
    this.tickTimer = 0.1;
    const count = p === 'intro' ? 3 : p === 'countdown' ? Math.max(1, 3 - Math.floor(this.phaseT)) : 0;
    host.sendTicks(this.race, count);
  }

  // ------------------------------------------------------------ flow

  /** A fresh random field, then the menu (or the lobby). */
  private newField() {
    this.useField(makeField());
    if (this.host) {
      this.host.setField(this.field);
      this.toLobby();
    } else this.toMenu();
  }

  /** Put this field on the course and in the line-up. */
  private useField(field: CamelDef[]) {
    this.field = field;
    this.selected = (Math.random() * this.field.length) | 0;
    if (!this.race) return;
    this.race.setField(this.field, this.selected);
    this.commentary.setField(this.race.runners);
    this.showcase.setField(this.field);
    this.fleet?.setPlayer(this.race.player);
  }

  private resetFlow() {
    this.phaseT = 0;
    this.hud.practice.hide(); // leaving a practice run from the pause menu
    if (this.race?.practice) this.race.setPractice(false);
    this.resultsAt = -1;
    this.leaderFinishedAt = -1;
    this.director.reset();
    this.commentary.reset();
  }

  /** Back to the menu with the current field. */
  private toMenu() {
    this.paused = false;
    this.hud.pause.hide();
    this.hud.settings.hide();
    this.applyDistance(this.distance);
    this.resetFlow();
    this.phase = 'menu';
    this.rig.setMode('menu');
    this.hud.race.show(false);
    this.hud.touch.show(false);
    this.hud.results.hide();
    this.showcase?.show(true);
    this.showcase?.select(this.selected, true);
    this.hud.menu.show(this.field, this.selected, this.distance, {
      select: (i) => {
        this.selected = i;
        this.showcase?.select(i);
        this.race?.setPlayer(i);
        this.fleet?.setPlayer(this.race.player);
      },
      distance: (d) => this.applyDistance(d),
      start: () => this.beginRace(),
      settings: () => this.openSettings(),
      home: () => this.toHome(),
    });
  }

  /** The race distance picked in the menu; the start line moves with it. */
  private applyDistance(d: number) {
    this.distance = d;
    if (this.world) this.placeStart(d);
  }

  /** Move the start line `d` metres before the finish; line the camels and cars up behind it. */
  private placeStart(d: number) {
    this.race.setDistance(d);
    this.world.setStart(this.race.startZ);
    this.world.resetBarrier();
    this.fleet.setup(this.race.runners, this.race.player, this.race.startZ);
  }

  /** Two-finger controls on a touch screen unless Easy Controls are picked (keys work either way). */
  private applyControls() {
    const on = this.touchUI && this.settings.controls === 'fingers';
    this.input.fingers = on ? this.fingers : null;
    this.fingers.reset();
    this.hud.touch.setFingers(on);
  }

  /**
   * The practice run (Home): the player's camel alone on a short course (RACE.practiceDistance) while a card
   * teaches run, pace and drift; then it rides on to the finish line, and back Home.
   */
  private practiceRun() {
    if (this.phase !== 'home' || this.paused) return;
    this.audio.start();
    if (this.waitForVenue('practice')) return;
    this.hud.home.hide();
    this.startPractice();
  }

  /** (Re)start the practice run from its own start line. */
  private startPractice() {
    const { race, hud } = this;
    const d = RACE.practiceDistance;
    this.showcase.show(false); // the line-up stands on this stretch of the course
    this.placeStart(d);
    this.resetFlow();
    race.setPractice(true);
    this.fingers.reset();
    this.practiceEndAt = -1;
    hud.race.setup([race.player], d); // alone on the course strip: no dots for the camels left behind
    hud.race.updatePlayer(race.player, 1, d);
    hud.touch.setMode(race.player.mode, race.player.spent);
    hud.race.show(true);
    hud.touch.show(true);
    this.phase = 'practice';
    this.phaseT = 0;
    this.rig.setMode(this.settings.camera);
    this.world.openBarrier();
    race.start();
    hud.race.racing(true);
    const scheme = this.input.fingers ? 'fingers' : this.touchUI ? 'buttons' : 'keys';
    hud.practice.start(scheme);
  }

  /** Over the practice finish line: the crowd cheers, the camel canters down, then Home. */
  private practiceFinished(r: Runner) {
    this.practiceEndAt = this.elapsed;
    this.audio.roar();
    this.hud.practice.hide();
    this.hud.messages.banner(tr('Practice complete!'), tr('{0} m in {1}s', RACE.practiceDistance, r.finishTime.toFixed(1)), 3200);
  }

  /** Practice over: the field back behind the race's own start line, and Home. */
  private endPractice() {
    this.hud.practice.hide();
    this.race.setPractice(false);
    this.fingers.reset();
    this.applyDistance(this.distance);
    this.resetFlow();
    this.hud.race.show(false);
    this.hud.touch.show(false);
    this.rig.setMode('menu');
    this.toHome();
  }

  private beginRace() {
    if ((this.phase !== 'menu' && this.phase !== 'lobby') || this.paused) return;
    if (this.host && !this.host.riderCount) return;
    if (this.phase === 'menu' && !this.ready) {
      this.hud.menu.setQueued(!this.hud.menu.queued);
      return;
    }
    if (this.waitForVenue('race') || !this.race.runners.length) return;
    const { hud, race, host } = this;
    if (host) {
      // the cameras and HUD follow the first ridden camel; every ridden camel takes its phone's input
      const ridden = race.runners.filter((r) => host.riderName(r.def.post));
      if (!ridden.length) return;
      race.setPlayer(race.runners.indexOf(ridden[0]));
      this.fleet.setPlayer(race.player);
      hud.lobby.hide();
      host.setPhase('race');
    }
    this.audio.start();
    hud.menu.hide();
    this.showcase.show(false);
    hud.race.setup(race.runners, this.distance);
    hud.race.racing(false);
    const st = race.standings();
    hud.race.updateStandings(st);
    hud.race.updatePlayer(race.player, st.indexOf(race.player) + 1, this.distance);
    hud.touch.setMode(race.player.mode, race.player.spent);
    hud.race.setCamLabel(tr(CAM_LABEL.gate));
    hud.race.show(true);
    hud.touch.show(!host);
    const p = race.player.def;
    if (host) hud.messages.banner(tr('{0} riding', host.riderCount), tr('{0} m · to the start', this.distance), 2400);
    else hud.messages.banner(camelName(p), tr('No. {0} · {1} m · to the start', p.post, this.distance), 2400);
    this.phase = 'intro';
    this.phaseT = 0;
    this.rig.setMode('gate');
    this.commentary.reset();
    this.commentary.intro();
    this.gruntAt = 0.6;
  }

  /** Same field, same camel, same distance: straight back to the start. */
  private replay() {
    this.hud.results.hide();
    this.applyDistance(this.distance);
    this.resetFlow();
    this.phase = this.host ? 'lobby' : 'menu';
    this.beginRace();
  }

  private go() {
    this.phase = 'running';
    this.phaseT = 0;
    this.applyInputs(false); // who is ridden decides the start reaction
    this.race.start();
    // the off: from the orbit to the player's camera (the ride camera glides in from wide and high)
    this.rig.pullBack();
    this.rig.setMode(this.settings.camera);
    this.hud.race.racing(true);
    this.world.openBarrier();
    this.audio.startHorn();
    this.audio.barrier();
    this.commentary.start();
    this.hud.messages.banner(tr('Go!'), tr('Yalla!'), 900, 'go');
  }

  private onRunnerFinished(r: Runner) {
    if (this.race.practice) {
      if (r.isPlayer) this.practiceFinished(r);
      return;
    }
    if (r.place === 1) {
      this.leaderFinishedAt = this.elapsed;
      this.audio.roar();
    }
    this.commentary.finished(r, this.race);
    if (r.isPlayer) {
      this.hud.messages.banner(r.place === 1 ? tr('You win!') : tr('You finished {0}', ordinal(r.place)), `${camelName(r.def)} · ${r.finishTime.toFixed(2)}s`, 2600);
    } else if (r.place === 1) {
      this.hud.messages.banner(tr('{0} wins', camelName(r.def)), `${r.finishTime.toFixed(2)}s`, 2200);
    }
  }

  private showResults() {
    this.phase = 'results';
    this.director.results();
    this.hud.race.show(false);
    this.hud.touch.show(false);
    const host = this.host;
    if (host) {
      host.sendResults(this.race.finishOrder);
      host.setPhase('results');
      this.hud.results.show(this.race.finishOrder, this.race.player, this.distance, { again: () => this.toLobby(), fresh: () => this.newField() }, (r) =>
        host.riderName(r.def.post),
      );
    } else this.hud.results.show(this.race.finishOrder, this.race.player, this.distance, { again: () => this.replay(), fresh: () => this.newField() });
  }

  // ------------------------------------------------------------ pause & settings

  /** Esc / P / the pause button: open or close pause (in a race) or settings (in the menu). */
  private togglePause() {
    if (this.phase === 'results') return;
    if (this.hud.settings.isOpen) return this.closeSettings();
    if (this.paused) return this.closePause();
    if (this.phase === 'menu' || this.phase === 'home' || this.phase === 'lobby') return this.openSettings();
    this.paused = true;
    this.audio.setCrowd(0.05);
    this.commentary.hush();
    this.hud.pause.show({
      resume: () => this.closePause(),
      restart: () => {
        this.closePause();
        if (this.phase === 'practice') this.startPractice();
        else this.replay();
      },
      menu: () => (this.host ? this.toLobby() : this.toMenu()),
      settings: () => {
        this.hud.pause.hide();
        this.openSettings();
      },
    });
  }

  private closePause() {
    this.paused = false;
    this.hud.pause.hide();
    this.last = performance.now();
  }

  /** Settings screen, over the menu or from the pause sheet (closing goes back to where it came from). */
  private openSettings() {
    this.hud.menu.setQueued(false);
    const fromPause = this.paused;
    this.paused = true;
    this.hud.settings.show(this.settings, {
      change: (key, value) => this.applySetting(key, value),
      close: () => this.closeSettings(),
    });
    this.settingsFromPause = fromPause;
  }

  private closeSettings() {
    this.hud.settings.hide();
    if (this.settingsFromPause) {
      this.paused = false; // togglePause re-opens the pause sheet
      this.togglePause();
    } else this.closePause();
  }

  private applySetting<K extends keyof Settings>(key: K, value: Settings[K]) {
    const S = this.settings;
    S[key] = value;
    switch (key) {
      case 'ambience':
      case 'sfx':
        this.audio.setVolumes(S.ambience, S.sfx);
        break;
      case 'commentary':
        this.commentary.enabled = S.commentary;
        if (!S.commentary) this.commentary.reset();
        break;
      case 'lang':
        this.hud.setLanguage(S.lang);
        this.hud.race.setCamLabel(tr(CAM_LABEL[this.rig.mode]));
        break;
      case 'quality':
        this.applyQuality();
        break;
      case 'camera':
        this.director.setCamera(S.camera, this.race);
        break;
      case 'hints':
        this.hud.race.setHints(S.hints);
        break;
      case 'shake':
        this.rig.shake = S.shake;
        break;
      case 'controls':
        this.applyControls();
        break;
    }
    saveSettings(S);
  }

  /**
   * Graphics change, applied live: resolution, shadows, anti-aliasing and the big-screen feed.
   * Crowd size, parked cars and shadow-map detail are built with the venue and follow on the next visit.
   */
  private applyQuality() {
    const q = QUALITY[this.settings.quality];
    this.surface.setQuality(q);
    this.surface.resize();
    if (!this.world) return;
    this.world.setQuality(this.settings.quality);
    this.applyQualityFx();
    if (q.screenFeed && !this.feed) this.feed = new ScreenFeed(this.world.screen);
    else if (!q.screenFeed && this.feed) {
      this.feed.dispose();
      this.feed = null;
    }
  }

  /** Effects that differ by quality and live in Game: blob shadows (Low) and the lens flare (High). */
  private applyQualityFx() {
    const q = QUALITY[this.settings.quality];
    this.blobs.mesh.visible = q.shadowMap === 0;
    this.flare.setEnabled(q.effects);
  }

  /** Blob shadow spots for this frame: the field, the owners' cars and, in the menu, the line-up. */
  private updateBlobs(inMenu: boolean) {
    if (!this.blobs.mesh.visible) return;
    const out = this.blobSpots;
    out.length = 0;
    for (const r of this.race.runners) out.push({ x: r.pos.x, z: r.pos.z, yaw: r.yaw, w: 1.5, l: 3.4 });
    for (const c of this.fleet.cars) out.push({ x: c.x, z: c.z, yaw: c.yaw, w: 2.4, l: 5.4 });
    if (inMenu) for (const p of this.showcase.stands) out.push({ x: p.x, z: p.z, yaw: Showcase.YAW, w: 1.5, l: 3.4 });
    this.blobs.update(out);
  }

  /** Contact shadows for this frame: the field and, in the menu, the line-up. */
  private updateContact(inMenu: boolean) {
    const c = this.contact;
    const body = !this.blobs.mesh.visible; // Low's blob shadow already darkens under the body
    c.begin();
    for (const r of this.race.runners) c.add(r.model, body);
    if (inMenu) for (const v of this.showcase.camels) c.add(v, body);
    c.end();
  }

  private toggleMute() {
    const S = this.settings;
    S.muted = !S.muted;
    this.audio.setMuted(S.muted);
    this.hud.messages.toast(tr(S.muted ? 'Sound off' : 'Sound on'));
    saveSettings(S);
  }

  /** Race camera from the keys: same as picking it in Settings. */
  private pickCamera(cam: RaceCam) {
    this.applySetting('camera', cam);
    this.hud.settings.sync();
    this.hud.messages.toast(tr(CAM_LABEL[cam]));
  }

  // ------------------------------------------------------------ loop

  private camContext(): CamContext {
    const st = this.race.standings();
    return {
      focus: this.race.player,
      runners: this.race.runners,
      leader: st[0],
      playerCar: this.fleet.playerCar,
      startZ: this.race.startZ,
      distance: this.distance,
      // start camera orbit progress: runs through intro + countdown, then holds
      phaseT: this.phase === 'intro' ? this.phaseT : this.phase === 'countdown' ? INTRO_TIME + this.phaseT : 99,
      time: this.elapsed,
    };
  }

  private frame = (now: number) => {
    const real = (now - this.last) / 1000;
    const raw = this.paused ? 0 : Math.min(0.05, Math.max(0, real));
    this.last = now;
    this.surface.sample(real);
    this.elapsed += raw;
    this.phaseT += raw;
    const inp = this.input;

    if (this.pendingStart) {
      if (inp.consume('Escape')) this.cancelWait();
      inp.endFrame();
      return;
    }
    if (this.hud.menu.queued && inp.consume('Escape')) this.hud.menu.setQueued(false);
    if (inp.consume('Escape') || inp.consume('KeyP')) this.togglePause();
    if (inp.consume('KeyM')) this.toggleMute();
    if (!this.paused) this.updatePhase(raw);
    if (this.phase === 'home' || this.pendingStart) {
      // the key art covers the screen: no need to draw the 3D scene behind it
      inp.endFrame();
      return;
    }

    if (!this.ready) {
      if (this.preview) {
        this.showcase.update(raw, this.rig.camera, this.renderer.domElement.height);
        this.framing.update(true);
        this.contact.begin();
        for (const camel of this.showcase.camels) this.contact.add(camel, true);
        this.contact.end();
        this.renderer.render(this.preview.scene, this.rig.camera);
        document.body.classList.remove('awaiting-lineup');
      }
      inp.endFrame();
      return;
    }

    this.applyInputs((this.phase === 'running' || this.phase === 'practice') && !this.paused);
    const dt = raw * this.director.timeScale;
    this.race.update(dt);
    this.sendTicks(raw);
    const leader = this.race.standings()[0];
    const camPos = this.rig.camera.position;
    this.fleet.update(dt, { started: this.race.started, time: this.race.time, startZ: this.race.startZ, excitement: this.director.honkEx }, this.dust, camPos, leader.pos);
    this.dust.update(dt);

    const inMenu = this.phase === 'menu' || this.phase === 'lobby';
    if (inMenu) this.showcase.update(raw, this.rig.camera, this.renderer.domElement.height);
    else if (!this.paused) this.rig.update(raw, this.camContext());
    this.framing.update(inMenu);
    this.dust.setViewport(this.renderer.domElement.height, this.rig.camera.fov);
    this.world.update(dt, this.elapsed, inMenu ? this.showcase.focus : this.rig.target, this.director.excite, SHADOW_RADIUS[this.rig.mode], camPos);
    this.feed?.update(this.renderer, this.scene, this.race.started ? leader.pos : this.race.player.pos, this.elapsed, 6);

    this.updateBlobs(inMenu);
    this.updateContact(inMenu);
    this.flare.update(real, this.world.env.sunDir);

    this.sounds.update(this.paused);
    if (!inMenu && this.phase !== 'practice') this.commentary.update(this.race);
    this.post.render(raw);
    this.flare.render();
    inp.endFrame();
  };

  private updatePhase(raw: number) {
    const inp = this.input;
    switch (this.phase) {
      case 'home':
        if (inp.consume('Enter') || inp.consume('Space')) this.play();
        break;
      case 'menu':
        if (inp.consume('Enter')) this.beginRace();
        if (inp.consume('ArrowRight') || inp.consume('KeyD')) this.hud.menu.step(1);
        if (inp.consume('ArrowLeft') || inp.consume('KeyA')) this.hud.menu.step(-1);
        this.audio.setCrowd(0.05);
        break;
      case 'lobby':
        if (inp.consume('Enter')) this.beginRace();
        this.audio.setCrowd(0.05);
        break;
      case 'intro':
        this.audio.setCrowd(0.2);
        // camels grumbling at the start line
        if (this.phaseT > this.gruntAt) {
          this.gruntAt = this.phaseT + 1.6 + Math.random() * 2.5;
          this.audio.grunt(0.35 + Math.random() * 0.3, Math.random() * 1.6 - 0.8);
        }
        if (this.phaseT > INTRO_TIME) {
          this.phase = 'countdown';
          this.phaseT = 0;
          this.lastCount = -1;
          this.commentary.ready();
        }
        break;
      case 'countdown': {
        const n = 3 - Math.floor(this.phaseT);
        if (n > 0 && n !== this.lastCount) {
          this.lastCount = n;
          this.hud.messages.banner(String(n), '', 800, 'count');
          this.audio.beep(false);
        }
        if (this.phaseT >= 3) this.go();
        break;
      }
      case 'running':
        this.cameraKeys();
        this.updateRunning(raw);
        break;
      case 'practice': {
        const p = this.race.player;
        this.hud.race.updateStandings([p]);
        this.hud.race.updatePlayer(p, 1, this.race.distance - p.dist);
        this.hud.touch.setMode(p.mode, p.spent);
        this.hud.practice.update(raw, { mode: p.mode, steer: p.input.steer });
        this.race.markerVisible = this.rig.mode !== 'chase'; // the ride camera sits right behind it
        this.audio.setCrowd(p.finished ? 0.4 : 0.1);
        // ridden all the way to the line: a moment to pull up, then Home
        if (this.practiceEndAt >= 0 && this.elapsed - this.practiceEndAt > 3.5) this.endPractice();
        break;
      }
      case 'results':
        this.audio.setCrowd(0.3);
        if (inp.consume('Enter')) this.replay();
        break;
    }
  }

  /** C cycles the race cameras, 1–3 picks one. */
  private cameraKeys() {
    const inp = this.input;
    if (inp.consume('KeyC')) this.pickCamera(this.director.nextCamera());
    RACE_CAMS.forEach((cam, i) => {
      if (inp.consume(`Digit${i + 1}`)) this.pickCamera(cam);
    });
  }

  private updateRunning(raw: number) {
    const { race, director } = this;
    director.update(raw, race);
    this.hud.race.setCamLabel(tr(CAM_LABEL[this.rig.mode]));
    this.race.markerVisible = this.rig.mode !== 'chase'; // the ride camera sits right behind it

    const st = race.standings();
    const p = race.player;
    this.hudTimer -= raw;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.1;
      this.hud.race.updateStandings(st);
    }
    this.hud.race.updatePlayer(p, st.indexOf(p) + 1, race.distance - p.dist);
    this.hud.touch.setMode(p.mode, p.spent);

    // the crowd is at the finish: louder as the camera gets there
    const camZ = this.rig.camera.position.z;
    this.audio.setCrowd(director.excite * (0.35 + 0.65 * Math.max(0, 1 - Math.abs(camZ) / 350)));

    if (race.allFinished() && this.resultsAt < 0) this.resultsAt = this.elapsed + 2.5;
    if (this.leaderFinishedAt > 0 && this.elapsed - this.leaderFinishedAt > 30 && this.resultsAt < 0) this.resultsAt = this.elapsed;
    if (this.resultsAt > 0 && this.elapsed >= this.resultsAt) this.showResults();
  }
}
