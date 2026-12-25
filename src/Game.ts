import { Color, Matrix4, Mesh, type Object3D, PlaneGeometry, Scene, type ShaderMaterial, Texture } from 'three';
import { CamelAudio } from './audio/CamelAudio';
import { Commentator } from './audio/Commentator';
import { CAM_LABEL, CameraRig, SHADOW_RADIUS, type CamContext } from './camera/CameraRig';
import { MenuFraming } from './camera/MenuFraming';
import { Showcase } from './menu/Showcase';
import type { CarFleet } from './cars/CarFleet';
import { RACE } from './config';
import { loadContent } from './core/loadContent';
import { nextFrame } from './util/nextFrame';
import { RenderSurface } from './core/RenderSurface';
import { CamelPost } from './fx/CamelPost';
import { ContactShadows } from './fx/ContactShadows';
import { LensFlare } from './fx/LensFlare';
import { Dust } from './fx/Dust';
import { ScreenFeed } from './fx/ScreenFeed';
import { Broadcast } from './game/Broadcast';
import { Commentary } from './game/Commentary';
import { RaceDirector } from './game/RaceDirector';
import { RaceSounds } from './game/RaceSounds';
import type { Input } from './input/Input';
import { NO_INPUT } from './input/PlayerInput';
import { RideControls } from './input/RideControls';
import { RaceFollower } from './multi/RaceFollower';
import { RaceHost, savedHost, type HostSave, type NoticeKind } from './multi/RaceHost';
import type { RaceMsg } from './net/protocol';
import { makeField, type CamelDef } from './race/field';
import { Race, type Runner } from './race/Race';
import { StaminaGuide, sprintFrom } from './race/guide';
import { boostPad } from './world/boostPads';
import { logoWalls } from './world/logoWalls';
import { unpackBoost } from './race/boost';
import { tr } from './i18n/locale';
import { QUALITY, RACE_CAMS, lowerQuality, saveSettings, startQuality, type RaceCam, type Settings } from './settings';
import { camelName } from './ui/dom';
import type { Hud, HomeHandlers } from './ui/Hud';
import { savedName } from './ui/nameField';
import type { RiderTag } from './ui/RiderTags';
import type { TwoFinger } from './input/TwoFinger';
import { ordinal } from './util/format';
import { paint, paintedMaterial } from './util/painted';
import { allowSleep, keepAwake } from './util/wakeLock';
import { buildEnvironment, STATIC_LAYER, type Environment } from './world/environment';
import type { World } from './world/World';

/** 'waiting': a rider's phone between races, when its own pages cover the screen. */
type Phase = 'home' | 'menu' | 'lobby' | 'waiting' | 'practice' | 'intro' | 'countdown' | 'running' | 'results';

/** The page around the race on a rider's own phone (see pad/Pad). */
export interface GuestPage {
  /** How far the race has loaded, 0..1. */
  progress(fraction: number): void;
  /** Resolves when the page can spare the phone for the next heavy step of loading: at once, unless it is just joining a room. */
  settled(): Promise<void>;
  /** Who rides a camel; null for the computer. */
  riderName(post: number): string | null;
  /** Open the settings, or close them. */
  openSettings(): void;
}

/** The desert's own colour, before the ground's pictures are in. */
const SAND = new Color('#dba274');

/** Seconds of start-camera orbit before the countdown begins. */
const INTRO_TIME = 2.6;

/** The longest wait for the browser to say that shaders are ready (ms). */
const SHADER_WAIT = 6000;

/** Who a host that plays too rides as. */
const hostName = () => savedName() || tr('Host');

/**
 * Owns the systems and runs the flow: loading → menu → intro → countdown → race → results,
 * plus pause/settings and the frame loop. Multiplayer swaps the menu for the lobby: the phones
 * ride their camels through `RaceHost`, the computer rides the rest, and this screen shows the race
 * as a live broadcast, or, when the host plays too, from the host's camel like a single-player race. On a
 * rider's phone (`guest`) the same game follows the host's race instead of running one, seen from that rider's camel.
 */
export class Game {
  private readonly surface: RenderSurface;
  private readonly scene = new Scene();
  private readonly dust = new Dust(2600);
  private readonly rig: CameraRig;
  private readonly framing: MenuFraming;
  private showcase!: Showcase;
  private readonly director: RaceDirector;
  private readonly input: Input;
  private readonly fingers: TwoFinger;
  // built once the assets are in
  private race!: Race;
  private env!: Environment;
  private world!: World;
  private fleet!: CarFleet;
  private readonly post: CamelPost;
  private sounds!: RaceSounds;
  /** The Arabic race caller (recorded clips; silent until `npm run audio` has made them). */
  private commentary!: Commentary;
  private gruntAt = 0;
  /** When the practice camel crossed the finish line (game time), or −1. */
  private practiceEndAt = -1;
  private feed: ScreenFeed | null = null;
  /** The sand darkening under each camel and its hooves, so they stand in it; on Low also soft ovals in place of the live shadow map. */
  private readonly contact = new ContactShadows();
  /** High: lens flare, sun rays and summer haze over the frame. */
  private flare: LensFlare | null = null;

  private phase: Phase = 'home';
  private ready = false;
  private pendingStart: 'practice' | 'race' | null = null;
  /** Bare sand under the line-up while the venue is still being built. */
  private sand: Mesh | null = null;
  private paused = false;
  private phaseT = 0;
  private elapsed = 0;
  private last = performance.now();
  private field: CamelDef[] = [];
  private selected = 0;
  /** Single player: the name last typed on this device, '' before that. */
  private soloName = '';
  private distance: number = RACE.defaultDistance;
  private resultsAt = -1;
  private leaderFinishedAt = -1;
  private hudTimer = 0;
  private readonly staminaGuide = new StaminaGuide();
  private pad: ReturnType<typeof boostPad> | null = null;
  private lastCount = -1;
  private settingsFromPause = false;
  /** This device can't keep up with the graphics level it is on. */
  private tooSlow = false;
  /** Multiplayer: the room this screen hosts (null in single player). */
  private host: RaceHost | null = null;
  private sendT = 0;
  /** When the start was put on hold for the phones still loading (ms). */
  private heldAt = 0;
  /** On a rider's phone: the host's race, as this phone shows it. */
  private readonly follower: RaceFollower | null;

  readonly homeActions: HomeHandlers = {
    play: () => this.play(), host: () => this.openMulti(),
    practice: () => this.practiceRun(), settings: () => this.openSettings(),
  };

  constructor(
    container: HTMLElement, private readonly hud: Hud, private readonly settings: Settings, private readonly audio: CamelAudio,
    private readonly controls = new RideControls(hud.touch), private readonly guest: GuestPage | null = null,
  ) {
    this.follower = guest && new RaceFollower();
    audio.keepsOn = () => !!this.tv; // everybody hears the TV, whatever its host is doing on the computer
    if (guest) this.phase = 'waiting';
    startQuality(settings);
    this.surface = new RenderSurface(container, QUALITY[settings.quality]);
    this.surface.onTooSlow = () => (this.tooSlow = true);

    // pale red-desert dust. The colour is linear HDR so it still reads lighter than the
    // sunlit sand after tone mapping (a plain sRGB beige comes out the same shade as the ground).
    const dustMat = this.dust.points.material as ShaderMaterial;
    dustMat.uniforms.uColor.value.setRGB(1.55, 1.25, 1.0);
    dustMat.uniforms.uOpacity.value = 0.2;

    this.rig = new CameraRig(innerWidth / innerHeight);
    this.rig.shake = this.settings.shake;
    this.rig.camera.layers.enable(STATIC_LAYER);
    this.post = new CamelPost(this.renderer, this.scene, this.rig.camera); // sets the grade every shader is made with
    this.framing = new MenuFraming(this.rig.camera);
    this.director = new RaceDirector(this.rig, this.settings.camera);

    const S = this.settings;
    this.hud.race.setHints(S.hints);
    if (!guest) this.hud.race.onPause(() => this.togglePause());
    this.input = controls.input;
    this.fingers = controls.fingers;
    controls.onGesture = (g) => {
      if (g !== 'tap' || this.fingers.rhythm.mode === 'pace') this.hud.practice.gesture(g);
    };
    controls.use(S.controls);

    this.surface.onResize((w, h, pr) => {
      this.rig.camera.aspect = w / h;
      this.rig.camera.updateProjectionMatrix();
      this.post.setSize(w, h, pr);
    });
  }

  private get renderer() {
    return this.surface.renderer;
  }

  /** Home and the selection controls are live throughout the background build. */
  async start() {
    const { guest } = this;
    this.commentary = new Commentary(new Commentator(this.audio));
    this.commentary.enabled = this.settings.commentary && !guest; // in a room the race caller is on the host's screen
    if (!this.field.length) this.useField(makeField());
    if (!guest) document.body.classList.add('awaiting-lineup');
    this.renderer.setAnimationLoop(this.frame);
    const resume = guest ? null : savedHost();
    if (resume) this.openMulti(resume);

    const progress = (fraction: number, label: string) => {
      if (guest) return guest.progress(fraction);
      this.hud.loader.progress(fraction, label);
      this.hud.menu.setProgress(fraction);
    };
    const { renderer, scene } = this;
    const { camera } = this.rig;
    const { quality } = this.settings;
    const pause = () => nextFrame().then(() => guest?.settled());
    // the light and the sky first: every shader depends on them, so each is made once, as the race needs it
    await nextFrame();
    this.env = buildEnvironment(scene, renderer, quality);
    scene.add(this.contact.mesh, this.dust.points);
    const content = await loadContent({
      env: this.env, quality, phone: !!guest, progress, pause,
      onLineup: async (makeCamel) => {
        if (!guest) await this.showLineup(makeCamel); // a phone picks its camel on its own page: no line-up there
        await pause();
        this.race = new Race(scene, this.dust, makeCamel);
        this.race.visible = !!guest;
        this.race.setField(this.field, this.selected);
        if (guest) renderer.compile(scene, camera);
      },
      onFetched: () => guest || this.audio.load(), // a phone's page lets its sounds load itself (see pad/Pad)
      onBuilt: (part) => renderer.compile(part, camera, scene),
    });
    this.world = content.world;
    this.fleet = content.fleet;
    scene.add(this.world.root);
    this.pad = boostPad();
    scene.add(this.pad.group);
    scene.add(logoWalls());
    this.placeStart(this.distance);
    this.applyQuality();
    this.sounds = new RaceSounds(this.audio, this.rig, this.race, this.fleet);
    const onSprint = this.race.onSprint;
    this.race.onSprint = (r) => {
      onSprint?.(r);
      this.commentary.sprint(r, this.race);
    };
    this.race.onFinish = (r) => this.onRunnerFinished(r);
    this.race.onBoost = (r) => {
      if (r !== this.race.player || this.tv) return;
      this.hud.messages.boost();
      this.hud.race.boost();
      this.audio.pickup();
    };
    this.race.onSpent = (r) => {
      if (r !== this.race.player) return;
      if (!this.tv) this.hud.messages.toast(tr('Out of stamina! Pace to recover'));
    };

    progress(0.97, tr('Warming up'));
    await nextFrame();
    if (guest) this.rig.setMode('gate');
    if (this.phase === 'home' || guest) this.rig.update(0, this.camContext());
    await this.warmUp();
    progress(1, tr('Ready'));
    document.body.classList.remove('awaiting-lineup');
    this.ready = true;
    this.last = performance.now();
    this.frame(this.last); // the line-up's screen goes straight from bare sand to the whole venue
    this.callField();
    const pending = this.pendingStart;
    if (pending) this.cancelWait();
    if (pending === 'race' && this.host && !this.host.allLoaded) this.host.hold(); // a phone joined in the meantime
    else if (pending === 'race') this.beginRace();
    if (pending === 'practice') this.practiceRun();
  }

  /** The race caller learns the field's names. His takes are the biggest download, so they wait until the race can be ridden. */
  private callField() {
    if (this.ready && this.commentary.enabled) this.commentary.setField(this.race.runners);
  }

  /**
   * Make the shaders of `part` while the page goes on. A browser may never say that they are ready, as when other 3D pages
   * keep the graphics chip busy, so the wait has an end: they then compile when first drawn.
   */
  private async compiled(part: Object3D, scene?: Scene) {
    const { renderer } = this;
    const ready = renderer.compileAsync(part, this.rig.camera, scene).catch(() => {});
    const late = await Promise.race([ready.then(() => false), new Promise<boolean>((goOn) => setTimeout(goOn, SHADER_WAIT, true))]);
    if (late) for (const p of renderer.info.programs ?? []) Object.assign(p, { isReady: () => true }); // three.js would go on asking all through the race
  }

  /** The camels on bare sand under the real sky, as soon as there are camels: choosing one can start while the venue is built. */
  private async showLineup(makeCamel: ConstructorParameters<typeof Showcase>[0]) {
    const { scene, field } = this;
    const showcase = new Showcase(makeCamel);
    showcase.setField(field, this.selected);
    const { group, fx } = showcase;
    this.sand = new Mesh(paint(new PlaneGeometry(11000, 11000).rotateX(-Math.PI / 2), new Matrix4(), SAND, [0.97, 0, 0]), paintedMaterial());
    this.sand.position.y = 0.02;
    this.sand.receiveShadow = true;
    scene.add(this.sand, group, fx.light, fx.light.target);
    await this.compiled(scene);
    this.showcase = showcase;
    if (this.field !== field) showcase.setField(this.field, this.selected);
    showcase.select(this.selected, true);
    showcase.show(this.phase === 'menu' || this.phase === 'lobby');
    await nextFrame();
    while (showcase.fill()) await nextFrame();
  }

  /**
   * Everything the first picture of the race would otherwise stop for goes to the graphics chip now, a little at a
   * time: the last shaders, the pictures, then the shapes, with one hidden picture that has them all in it.
   */
  private async warmUp() {
    const { renderer, scene, world } = this;
    await this.compiled(world.root, scene);
    const pictures = new Set<Texture>();
    for (const part of [world.root, this.showcase?.group]) part?.traverse((o) => {
      for (const m of [(o as Mesh).material ?? []].flat()) for (const v of Object.values(m)) if (v instanceof Texture) pictures.add(v);
    });
    for (const p of pictures) {
      if (!p.image) continue; // still on its way (an ad): it goes up when it comes
      renderer.initTexture(p);
      await nextFrame();
    }
    this.sand?.removeFromParent();
    this.sand?.geometry.dispose();
    this.sand = null;
    world.root.visible = true;
    world.bakeShadows();
    this.race.visible = true;
    world.sample(() => this.post.render(0));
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
    this.audio.setCrowd(0.05); // nothing here follows a race left behind: its crowd and engines stop now
    this.audio.setEngines(0, 0);
    this.hud.home.show(this.homeActions);
  }

  /** The Home button, in a race and on its results, and the way out of a lobby. It closes the room, so that is asked first with others in it. */
  private goHome() {
    const leave = () => {
      if (this.host) {
        this.toLobby();
        return this.leaveMulti();
      }
      this.toMenu();
      this.toHome();
    };
    if (!this.host?.hasGuests) return leave();
    const { paused } = this;
    this.paused = true; // Enter doesn't start a race behind the question
    this.hud.ask.show(tr('Close the room?'), tr('Everyone in it will have to join again.'), tr('Close room'), leave, () => {
      this.paused = paused;
      this.last = performance.now();
    });
  }

  /** PLAY: start the sound (needs this tap) and go to the camel selection. */
  private play() {
    if (this.phase !== 'home' || this.paused) return;
    this.audio.start();
    this.hud.home.hide();
    this.toMenu();
  }

  // ------------------------------------------------------------ multiplayer

  /** The room's host while it only shows the race, as a TV broadcast; null when somebody rides on this screen. */
  private get tv(): RaceHost | null {
    return this.host?.ownPost === 0 ? this.host : null;
  }

  /** Host a room on this screen and show the lobby (`resume`: reopen the room this page had before a reload). */
  private openMulti(resume: HostSave | null = null) {
    if (this.phase !== 'home' || this.host) return;
    this.audio.start();
    keepAwake(); // the riders are on their phones: nobody touches this screen
    this.hud.home.hide();
    const lobby = this.hud.lobby;
    if (resume) {
      this.distance = resume.distance;
      // the same camels the riders picked from before the reload
      if (Array.isArray(resume.field) && resume.field.length === this.field.length) this.useField(resume.field);
    }
    const host = (this.host = new RaceHost({
      room: (code, url) => lobby.setRoom(code, url),
      change: () => {
        lobby.setSeats(host.seatViews(), host.ownPost, host.waiting);
        this.hud.menu.setRiders(this.otherRiders(host));
      },
      notice: (kind, name, post) => this.onNotice(kind, name, post),
      error: (type, local) =>
        lobby.setStatus(
          type !== 'network' && type !== 'server-error' && type !== 'socket-error'
            ? 'Couldn’t open the room ({0}). Go back and try again.'
            : local
              ? 'The game’s server has stopped: phones can’t join until it runs again.'
              : 'No internet connection: the room needs it to let phones in.',
          type,
        ),
    }));
    this.director.slowMotion = false;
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
    host.setPhase('lobby');
    this.showLobby(host);
  }

  /** The lobby's panel, with the host's camel behind it if it has one. */
  private showLobby(host: RaceHost) {
    if (host.ownPost) this.selected = host.ownPost - 1;
    this.showcase?.select(this.selected);
    this.hud.lobby.setSeats(host.seatViews(), host.ownPost, host.waiting);
    this.hud.lobby.show(this.distance, {
      start: () => this.startRoom(),
      back: () => this.goHome(),
      distance: (d) => {
        this.applyDistance(d);
        host.setDistance(d);
      },
      settings: () => this.openSettings(),
      plays: (on) => {
        // the camel on show if it is free, or the first one that is; which one it will be is chosen next
        const free = [this.selected, ...this.field.keys()].find((i) => !host.riderName(i + 1)) ?? -1;
        host.ride(on ? free + 1 : 0, hostName());
        if (host.ownPost) this.chooseCamel(host);
      },
      choose: () => this.chooseCamel(host),
      ride: (post) => {
        host.ride(post, hostName());
        this.selected = host.ownPost - 1;
        this.showcase?.select(this.selected);
      },
    });
  }

  /** A host that plays too picks its camel and types its name on the single-player selection; the camels the phones ride are taken. */
  private chooseCamel(host: RaceHost) {
    const done = () => {
      this.hud.menu.hide();
      host.choose(false);
      this.showLobby(host);
    };
    this.selected = host.ownPost - 1;
    this.showcase?.select(this.selected);
    this.hud.lobby.hide();
    host.choose(true);
    this.hud.menu.show(this.field, this.selected, this.distance, {
      select: (i) => {
        this.selected = i;
        this.showcase?.select(i);
      },
      start: () => {
        host.ride(this.selected + 1, hostName());
        done();
      },
      settings: () => this.openSettings(),
      back: done,
    }, {
      riders: this.otherRiders(host),
      rename: (name) => host.rename(name),
      controls: this.controls.touchUI ? this.settings.controls : null,
      steer: (c) => this.applySetting('controls', c),
    });
  }

  /** Who rides each camel besides the host, by place in the field. */
  private otherRiders(host: RaceHost) {
    return this.field.map((d) => (d.post === host.ownPost ? null : host.riderName(d.post)));
  }

  /** Start, which only the host can press: waits for the phones still loading; pressed again, it goes without them. */
  private startRoom() {
    const { host } = this;
    if (!host || this.phase !== 'lobby') return;
    if (!host.waiting && host.riderCount && !host.allLoaded) {
      this.heldAt = performance.now();
      return host.hold();
    }
    if (host.waiting && performance.now() - this.heldAt < 1000) return; // a double tap is one press
    this.beginRace();
  }

  /** Close the room on purpose (the phones stop retrying) and go home. */
  private leaveMulti() {
    this.host?.close(true);
    this.host = null;
    allowSleep();
    this.director.broadcast = null;
    this.director.slowMotion = true;
    this.hud.race.tags.update([]);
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
   * every camel whose phone is connected is ridden by it, and the host's own by this screen; a camel whose
   * phone dropped is the computer's until it returns. `live` is false outside the race (no input then).
   */
  private applyInputs(live: boolean) {
    const { host, race } = this;
    if (this.guest) {
      // the page sends this rider's input to the host (see pad/Pad); here it only answers the steering at once
      race.player.input = live ? this.input.read() : NO_INPUT;
      return;
    }
    if (!host) return race.setSolo(live ? this.input.read() : NO_INPUT);
    for (const r of race.runners) {
      const { post } = r.def;
      r.human = host.isRidden(post);
      r.input = !live || !r.human ? NO_INPUT : post === host.ownPost ? this.input.read() : host.inputFor(post);
    }
  }

  /** Multiplayer: who rides a camel, also while their phone is away; null for the computer. */
  private riderName(r: Pick<Runner, 'def'>): string | null {
    return (this.host ?? this.guest)?.riderName(r.def.post) ?? null;
  }

  private get riders(): Runner[] {
    return this.race.runners.filter((r) => this.riderName(r));
  }

  /**
   * A name over every camel in the picture: its rider's, or its own where the computer rides or the rider has none.
   * A rider has them from the countdown on (the title stands there before); a camel that is home has its place there too.
   */
  private updateTags(dt: number) {
    const tags: RiderTag[] = [];
    const { runners, practice } = this.race;
    for (const r of this.tv || this.phase !== 'intro' ? runners : []) {
      const mine = r.isPlayer && !this.tv;
      const { x, y, metre, off } = this.rig.toScreen(r.pos, r.model.tagHeight);
      if (off || !r.model.root.visible) continue;
      const rider = this.host || this.guest ? this.riderName(r) : mine ? this.soloName : null;
      tags.push({ def: r.def, name: rider || camelName(r.def), look: mine ? 'me' : rider ? 'rider' : 'camel', away: !!rider && !r.human, place: r.finished && !practice ? r.place : 0, x, y, size: metre * r.model.tagHeight });
    }
    this.hud.race.tags.update(tags, dt);
  }

  /** Every rider's phone gets the race 20 times a second; also while it is paused, so it stands still there too. */
  private sendRace(real: number) {
    const { host, phase } = this;
    if (!host || (phase !== 'intro' && phase !== 'countdown' && phase !== 'running')) return;
    this.sendT -= real;
    if (this.sendT > 0) return;
    this.sendT = Math.max(0, this.sendT + 0.05);
    host.sendRace(this.race, phase, this.phaseT, this.paused ? 0 : 1);
  }

  // ------------------------------------------------------------ on a rider's phone (called by pad/Pad)

  /** The race as the host has it. The first word of a new race puts this rider on camel `post`. */
  follow(m: RaceMsg, post: number, distance: number) {
    const restarted = this.phase === 'running' && (m.phase !== 'running' || m.time < this.follower!.raceT);
    if (this.phase === 'waiting' || this.phase === 'results' || restarted) {
      this.selected = post - 1;
      this.race.setPlayer(this.selected);
      this.follower!.reset();
      this.hud.results.hide();
      this.applyDistance(distance);
      this.resetFlow();
      this.toStart(m.phase !== 'running');
    }
    this.follower!.receive(m);
    this.race.boost = unpackBoost(m.boost);
    this.pad?.place(this.race.boost, this.distance);
  }

  /** The race is over: the page shows the result, the camera goes round the rider's camel. */
  guestResults() {
    if (this.phase === 'waiting') return;
    this.phase = 'results';
    this.director.results();
    this.hud.race.show(false);
    this.hud.touch.show(false);
    this.hud.settings.hide();
  }

  /** No race to show: the phone's own pages cover the screen again. */
  guestWait() {
    if (this.phase === 'waiting') return;
    this.guestResults();
    this.hud.results.hide();
    this.resetFlow();
    this.phase = 'waiting';
    this.audio.setCrowd(0.05);
    this.sounds.update(true);
  }

  /** The host's clock runs the start: the sweep of the field, 3-2-1 and the off. */
  private followPhase() {
    const { phase, phaseT, raceT } = this.follower!;
    if (!phase || this.phase === 'waiting' || this.phase === 'results') return;
    this.phaseT = phaseT;
    if (phase === this.phase) return;
    if (phase === 'running') return this.go(raceT > 2);
    this.phase = phase;
    this.lastCount = -1;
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

  /** Put this field on the course and in the line-up (on a phone: the host's camels). */
  useField(field: CamelDef[]) {
    this.field = field;
    this.selected = (Math.random() * this.field.length) | 0;
    if (!this.race) return this.showcase?.setField(this.field); // still loading: the race gets it when it is made
    const clear = this.race.setField(this.field, this.selected);
    // a phone gets the host's camels while it loads: with their shaders shared before the old ones go, none is built twice
    if (this.guest && this.fleet) for (const r of this.race.runners) this.renderer.compile(r.model.root, this.rig.camera, this.scene);
    clear();
    if (!this.guest) {
      this.callField();
      this.showcase.setField(this.field);
    }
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
      back: () => this.toHome(),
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
    if (this.pad) {
      this.pad.group.visible = true;
      this.pad.place(this.race.boost, d);
    }
    this.fleet.setup(this.race.runners, this.race.player, this.race.startZ);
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
    if (this.pad) this.pad.group.visible = false; // the lessons are enough to watch
    this.resetFlow();
    race.setPractice(true);
    this.fingers.reset();
    this.practiceEndAt = -1;
    hud.race.setup([race.player], d); // alone on the course strip: no dots for the camels left behind
    hud.race.updatePlayer(race.player, 1, d, sprintFrom(race.player, d));
    hud.touch.setMode(race.player.mode, race.player.spent);
    hud.race.show(true);
    hud.touch.show(true);
    this.phase = 'practice';
    this.phaseT = 0;
    this.rig.setMode(this.settings.camera);
    this.world.openBarrier();
    race.start();
    hud.race.racing(true);
    hud.practice.start(this.scheme, (c) => {
      this.applySetting('controls', c);
      hud.settings.sync();
    });
  }

  /** How this screen rides right now. */
  private get scheme() {
    return this.input.fingers ? 'fingers' : this.controls.touchUI ? 'buttons' : 'keys';
  }

  /** Over the practice finish line: the crowd cheers, the camel canters down, then Home. */
  private practiceFinished(r: Runner) {
    this.practiceEndAt = this.elapsed;
    this.audio.roar();
    this.hud.practice.hide();
    this.hud.messages.banner(tr('Practice complete!'), tr('{0} m in {1}s', RACE.practiceDistance, r.finishTime.toFixed(1)), 3200, 'finish');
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
    if (this.waitForVenue('race') || !this.race.runners.length) return;
    const { hud, race, host } = this;
    if (host) {
      const ridden = this.riders;
      if (!ridden.length) return;
      race.setPlayer(race.runners.indexOf(ridden.find((r) => r.def.post === host.ownPost) ?? ridden[0]));
      this.fleet.setPlayer(race.player);
      this.director.broadcast = this.tv && new Broadcast(this.rig);
      hud.lobby.hide();
      host.setPhase('race');
    }
    this.audio.start();
    hud.menu.hide();
    this.showcase.show(false);
    this.toStart();
  }

  /** The race screen over the camels at the start line. `announce`: with the title, not on a phone that comes in mid-race. */
  private toStart(announce = true) {
    const { hud, race, tv } = this;
    this.soloName = savedName();
    hud.race.setup(race.runners, this.distance, tv && ((r) => this.riderName(r)));
    hud.race.racing(false);
    const st = race.standings();
    hud.race.updateStandings(st);
    hud.race.updatePlayer(race.player, st.indexOf(race.player) + 1, this.distance, sprintFrom(race.player, this.distance));
    hud.touch.setMode(race.player.mode, race.player.spent);
    hud.race.setCamLabel(tr(CAM_LABEL.gate));
    hud.race.show(true);
    hud.touch.show(!tv);
    const p = race.player.def;
    if (tv) hud.messages.banner(tr('{0} riding', tv.riderCount), tr('{0} m · to the start', this.distance), 2400);
    else if (announce) hud.messages.banner(camelName(p), tr('No. {0} · {1} m · to the start', p.post, this.distance), 2400);
    if (!tv && !this.guest && this.scheme === 'fingers') hud.guide.tour(); // a rider's phone shows its own (pad/Pad)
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

  /** They're off. `late`: a phone that comes in with the race already on its way. */
  private go(late = false) {
    this.phase = 'running';
    this.phaseT = 0;
    this.hud.guide.hide();
    this.applyInputs(false); // who is ridden decides the start reaction
    this.race.start();
    // the off: from the orbit to the player's camera (the ride camera glides in from wide and high),
    // or to the broadcast's opening shot
    this.rig.pullBack();
    if (this.director.broadcast) this.director.broadcast.open(this.riders);
    else this.rig.setMode(this.settings.camera);
    this.hud.race.racing(true);
    this.world.openBarrier();
    if (late) return;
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
    const rider = this.riderName(r);
    if (r.isPlayer && !this.tv) {
      this.hud.messages.banner(r.place === 1 ? tr('You win!') : tr('You finished {0}', ordinal(r.place)), `${camelName(r.def)} · ${r.finishTime.toFixed(2)}s`, 2600, 'finish');
    } else if (r.place === 1) {
      const time = `${r.finishTime.toFixed(2)}s`;
      this.hud.messages.banner(tr('{0} wins', rider ?? camelName(r.def)), rider ? `${camelName(r.def)} · ${time}` : time, 2200, 'finish');
    }
  }

  private showResults() {
    this.phase = 'results';
    this.director.results();
    this.hud.race.show(false);
    this.hud.touch.show(false);
    const { host, race, tv } = this;
    const order = race.standings(); // those still out on the course come last, by how far they got
    order.forEach((r, i) => (r.place = i + 1));
    // the broadcast's camera goes round the camel of the best-placed rider
    if (tv) race.setPlayer(race.runners.indexOf(order.find((r) => this.riderName(r)) ?? order[0]));
    if (host) {
      host.sendResults(order);
      host.setPhase('results');
    }
    this.hud.results.show(
      order, tv ? null : race.player, this.distance,
      { again: () => (host ? this.toLobby() : this.replay()), fresh: () => this.newField(), home: () => this.goHome(), back: () => this.toLobby() },
      host ? (r) => this.riderName(r) : undefined,
    );
  }

  // ------------------------------------------------------------ pause & settings

  /** Esc / P / the pause button: open or close pause (in a race) or settings (in the menu). */
  private togglePause() {
    if (this.hud.ask.isOpen) return this.hud.ask.no();
    if (this.guest) return this.guest.openSettings(); // a rider's phone can't stop everyone's race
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
      home: () => this.goHome(),
    }, !!this.host);
  }

  private closePause() {
    this.paused = false;
    this.hud.pause.hide();
    this.last = performance.now();
  }

  /** Settings screen, over the menu or from the pause sheet (closing goes back to where it came from). */
  private openSettings() {
    const fromPause = this.paused;
    this.paused = true;
    this.hud.settings.show(this.settings, {
      change: (key, value) => this.applySetting(key, value),
      close: () => this.closeSettings(),
    }, this.tv && 'host');
    this.settingsFromPause = fromPause;
  }

  private closeSettings() {
    this.hud.settings.hide();
    if (this.settingsFromPause) {
      this.paused = false; // togglePause re-opens the pause sheet
      this.togglePause();
    } else this.closePause();
  }

  applySetting<K extends keyof Settings>(key: K, value: Settings[K]) {
    const S = this.settings;
    S[key] = value;
    switch (key) {
      case 'ambience':
      case 'sfx':
        this.audio.setVolumes(S.ambience, S.sfx);
        break;
      case 'commentary':
        this.commentary.enabled = S.commentary;
        if (S.commentary) this.callField();
        else this.commentary.reset();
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
        this.controls.use(S.controls);
        this.hud.practice.setScheme(this.scheme);
        this.hud.menu.setControls(S.controls);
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

  /** Too slow for this graphics level: a lower one, before or after a race. In the middle of one, the change would show as a stop. */
  private easeGraphics() {
    if (this.phase !== 'menu' && this.phase !== 'lobby' && this.phase !== 'results') return;
    this.tooSlow = false;
    if (!lowerQuality(this.settings)) return;
    this.applyQuality();
    this.hud.settings.sync();
  }

  /** The lens flare (High). */
  private applyQualityFx() {
    const on = QUALITY[this.settings.quality].effects;
    if (on && !this.flare) {
      this.flare = new LensFlare(this.renderer, this.rig.camera);
      this.scene.add(this.flare.occluder);
    }
    this.flare?.setEnabled(on);
  }

  /** Contact shadows for this frame: the camels on show and, on Low, the owners' cars. */
  private updateContact(inMenu: boolean) {
    const c = this.contact;
    const broad = QUALITY[this.settings.quality].shadowMap === 0;
    c.begin();
    if (inMenu) for (const v of this.showcase.camels) c.add(v, broad);
    else for (const r of this.race.runners) c.add(r.model, broad);
    if (broad && this.fleet) for (const car of this.fleet.cars) c.oval(car.x, car.z, car.yaw, 2.4, 5.4);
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
      subjects: this.director.broadcast?.shot.on ?? this.director.around,
      keep: this.director.broadcast ? undefined : this.director.around[0],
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
    this.elapsed += raw;
    this.phaseT += raw;
    const inp = this.input;

    if (this.phase === 'waiting') return inp.endFrame(); // the phone's own pages cover the screen
    if (this.pendingStart) {
      if (inp.consume('Escape')) this.cancelWait();
      inp.endFrame();
      return;
    }
    if (inp.consume('Escape') || inp.consume('KeyP')) this.togglePause();
    if (inp.consume('KeyM')) this.toggleMute();
    if (!this.paused) this.updatePhase(raw);
    if (this.phase === 'home' || this.pendingStart) {
      // the key art covers the screen: no need to draw the 3D scene behind it
      inp.endFrame();
      return;
    }

    if (!this.ready) {
      if (this.showcase?.group.visible) {
        this.showcase.update(raw, this.rig.camera, this.renderer.domElement.height);
        this.framing.update(true);
        this.env.update(this.elapsed, this.showcase.focus, SHADOW_RADIUS.menu);
        this.updateContact(true);
        this.post.render(raw);
        document.body.classList.remove('awaiting-lineup');
      }
      inp.endFrame();
      return;
    }

    this.surface.sample(real);
    this.pad?.update(raw, !this.tv && !!this.race.player?.boosted);
    if (this.tooSlow) this.easeGraphics();
    this.applyInputs((this.phase === 'running' || this.phase === 'practice') && !this.paused);
    const { follower } = this;
    const dt = raw * (follower ? follower.rate : this.director.timeScale);
    const inMenu = this.phase === 'menu' || this.phase === 'lobby';
    this.race.visible = !inMenu;
    if (follower) follower.update(this.race, dt, this.race.player.input);
    else if (!inMenu) this.race.update(dt);
    this.sendRace(real);
    const leader = this.race.standings()[0];
    const camPos = this.rig.camera.position;
    this.fleet.update(dt, { started: this.race.started, time: this.race.time, startZ: this.race.startZ, excitement: this.director.honkEx }, this.dust, camPos, leader.pos);
    this.dust.update(dt);

    if (inMenu) this.showcase.update(raw, this.rig.camera, this.renderer.domElement.height);
    else if (!this.paused) this.rig.update(raw, this.camContext());
    if (!inMenu) this.updateTags(raw);
    this.framing.update(inMenu);
    this.dust.setViewport(this.renderer.domElement.height, this.rig.camera.fov);
    this.world.update(dt, this.elapsed, inMenu ? this.showcase.focus : this.rig.target, this.director.excite, SHADOW_RADIUS[this.rig.mode], this.rig.camera);
    this.feed?.update(this.renderer, this.scene, this.rig.camera, inMenu ? this.showcase.focus : this.race.started ? leader.pos : this.race.player.pos, this.elapsed, 6);

    this.updateContact(inMenu);
    this.flare?.update(real, this.env.sunDir);

    this.sounds.update(this.paused);
    if (!inMenu && !this.paused && this.phase !== 'practice') this.commentary.update(this.race);
    this.post.render(raw);
    this.flare?.render();
    inp.endFrame();
  };

  /** The camel selection on the keyboard: the arrows or A and D for the next camel, Enter for the big button. */
  private selectionKeys() {
    const { input, hud: { menu } } = this;
    if (input.consume('ArrowRight') || input.consume('KeyD')) menu.step(1);
    if (input.consume('ArrowLeft') || input.consume('KeyA')) menu.step(-1);
    if (input.consume('Enter')) menu.enter();
  }

  private updatePhase(raw: number) {
    const inp = this.input;
    if (this.guest) this.followPhase();
    switch (this.phase) {
      case 'home':
        if (inp.consume('Enter') || inp.consume('Space')) this.play();
        break;
      case 'menu':
      case 'lobby':
        if (this.hud.menu.isOpen) this.selectionKeys();
        else if (inp.consume('Enter')) this.startRoom();
        if (this.host?.waiting && this.host.allLoaded) this.beginRace();
        this.audio.setCrowd(0.05);
        break;
      case 'intro':
        this.audio.setCrowd(0.2);
        // camels grumbling at the start line
        if (this.phaseT > this.gruntAt) {
          this.gruntAt = this.phaseT + 1.6 + Math.random() * 2.5;
          this.audio.grunt(0.35 + Math.random() * 0.3, Math.random() * 1.6 - 0.8);
        }
        if (this.phaseT > INTRO_TIME && !this.guest) {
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
        if (this.phaseT >= 3 && !this.guest) this.go();
        break;
      }
      case 'running':
        this.cameraKeys();
        this.updateRunning(raw);
        break;
      case 'practice': {
        const p = this.race.player;
        this.hud.race.updateStandings([p]);
        const from = sprintFrom(p, this.race.distance);
        this.hud.race.updatePlayer(p, 1, this.race.distance - p.dist, from);
        this.hud.touch.setMode(p.mode, p.spent);
        this.hud.practice.update(raw, p.input, p.dist / this.race.distance, from / this.race.distance);
        this.audio.setCrowd(p.finished ? 0.4 : 0.1);
        // ridden all the way to the line: a moment to pull up, then Home
        if (this.practiceEndAt >= 0 && this.elapsed - this.practiceEndAt > 3.5) this.endPractice();
        break;
      }
      case 'results':
        this.audio.setCrowd(0.3);
        if (inp.consume('Enter') && !this.guest) this.replay();
        break;
    }
  }

  /** C cycles the race cameras, 1–3 picks one (not in a broadcast, which cuts by itself). */
  private cameraKeys() {
    if (this.tv) return;
    const inp = this.input;
    if (inp.consume('KeyC')) this.pickCamera(this.director.nextCamera());
    RACE_CAMS.forEach((cam, i) => {
      if (inp.consume(`Digit${i + 1}`)) this.pickCamera(cam);
    });
  }

  private updateRunning(raw: number) {
    const { race, director } = this;
    director.update(raw, race, this.riders);
    this.hud.race.setCamLabel(tr(CAM_LABEL[this.rig.mode]));

    const st = race.standings();
    const p = race.player;
    this.hudTimer -= raw;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.1;
      this.hud.race.updateStandings(st);
    }
    if (this.tv) this.hud.race.setToGo(race.distance - st[0].dist);
    else {
      const from = sprintFrom(p, race.distance);
      this.hud.race.updatePlayer(p, st.indexOf(p) + 1, race.distance - p.dist, from);
      this.hud.touch.setMode(p.mode, p.spent);
      const hint = this.staminaGuide.check(p, race.distance, from, raw);
      if (hint) this.hud.messages.hint(hint);
    }

    // the crowd is at the finish: louder as the camera gets there
    const camZ = this.rig.camera.position.z;
    this.audio.setCrowd(director.excite * (0.35 + 0.65 * Math.max(0, 1 - Math.abs(camZ) / 350)), 0.35);

    if (this.guest) return; // the host says when it's over
    if (race.allFinished() && this.resultsAt < 0) this.resultsAt = this.elapsed + 4.5; // time to see who is who
    if (this.leaderFinishedAt > 0 && this.elapsed - this.leaderFinishedAt > 30 && this.resultsAt < 0) this.resultsAt = this.elapsed;
    if (this.resultsAt > 0 && this.elapsed >= this.resultsAt) this.showResults();
  }
}
