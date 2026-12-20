import { Scene, type ShaderMaterial } from 'three';
import { CamelAudio } from './audio/CamelAudio';
import { Commentator } from './audio/Commentator';
import { CAM_LABEL, CameraRig, SHADOW_RADIUS, type CamContext } from './camera/CameraRig';
import { MenuFraming } from './camera/MenuFraming';
import { Showcase } from './menu/Showcase';
import type { CarFleet } from './cars/CarFleet';
import { RACE } from './config';
import { loadContent, nextFrame } from './core/loadContent';
import { RenderSurface } from './core/RenderSurface';
import { BlobShadows, type BlobSpot } from './fx/BlobShadows';
import { CamelPost } from './fx/CamelPost';
import { LensFlare } from './fx/LensFlare';
import { Dust } from './fx/Dust';
import { ScreenFeed } from './fx/ScreenFeed';
import { Commentary } from './game/Commentary';
import { RaceDirector } from './game/RaceDirector';
import { RaceSounds } from './game/RaceSounds';
import { Input } from './input/Input';
import { NO_INPUT } from './input/PlayerInput';
import { makeField, type CamelDef } from './race/field';
import { Race, type Runner } from './race/Race';
import { tr } from './i18n/locale';
import { QUALITY, RACE_CAMS, loadSettings, saveSettings, type RaceCam, type Settings } from './settings';
import { camelName } from './ui/dom';
import { Hud } from './ui/Hud';
import { isTouchDevice } from './util/device';
import { ordinal } from './util/format';
import { STATIC_LAYER } from './world/environment';
import type { World } from './world/World';

type Phase = 'loading' | 'home' | 'menu' | 'intro' | 'countdown' | 'running' | 'results';

/** Seconds of start-camera dolly before the countdown begins. */
const INTRO_TIME = 2.6;

/**
 * Owns the systems and runs the flow: loading → menu → intro → countdown → race → results,
 * plus pause/settings and the frame loop.
 */
export class Game {
  private readonly surface: RenderSurface;
  private readonly scene = new Scene();
  private readonly dust = new Dust(2600);
  private readonly rig: CameraRig;
  private readonly framing: MenuFraming;
  private showcase!: Showcase;
  private readonly director: RaceDirector;
  private readonly hud: Hud;
  private readonly input = new Input();
  private readonly audio = new CamelAudio();
  private readonly touchUI = isTouchDevice();
  private readonly settings: Settings = loadSettings();
  // built once the assets are in
  private race!: Race;
  private world!: World;
  private fleet!: CarFleet;
  private post!: CamelPost;
  private sounds!: RaceSounds;
  /** The Arabic race caller (recorded clips; silent until `npm run audio` has made them). */
  private commentary!: Commentary;
  private gruntAt = 0;
  private feed: ScreenFeed | null = null;
  /** Low: soft ovals under camels and cars in place of the live shadow map. */
  private readonly blobs = new BlobShadows();
  private readonly blobSpots: BlobSpot[] = [];
  /** High: lens flare, sun rays and summer haze over the frame. */
  private flare!: LensFlare;

  private phase: Phase = 'loading';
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

  constructor(container: HTMLElement, ui: HTMLElement) {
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
    this.hud = new Hud(ui);
    this.hud.setLanguage(S.lang);
    this.hud.race.setHints(S.hints);
    this.hud.race.onPause(() => this.togglePause());
    this.hud.touch.bind(this.input.touch);
    this.audio.setVolumes(S.ambience, S.sfx);
    this.audio.setMuted(S.muted);
    document.body.classList.toggle('touch-ui', this.touchUI);

    this.surface.onResize((w, h, pr) => {
      this.rig.camera.aspect = w / h;
      this.rig.camera.updateProjectionMatrix();
      this.post?.setSize(w, h, pr);
    });
  }

  private get renderer() {
    return this.surface.renderer;
  }

  /** Load the models, prepare them, build the world, then show the menu. */
  async start() {
    const loader = this.hud.loader;
    const quality = this.settings.quality;
    const content = await loadContent(this.renderer, this.scene, quality, (f, label) => loader.progress(f, label));
    this.world = content.world;
    this.rig.camera.layers.enable(STATIC_LAYER); // objects with baked shadows live on their own layer
    this.fleet = content.fleet;
    this.race = new Race(this.scene, this.dust, content.makeCamel);
    this.showcase = new Showcase(content.makeCamel);
    this.scene.add(this.showcase.group);
    this.scene.add(this.fleet.group, this.dust.points);
    this.post = new CamelPost(this.renderer, this.scene, this.rig.camera);
    this.flare = new LensFlare(this.renderer, this.rig.camera);
    this.scene.add(this.flare.occluder, this.blobs.mesh);
    this.applyQualityFx();
    if (QUALITY[quality].screenFeed) this.feed = new ScreenFeed(this.world.screen);
    this.sounds = new RaceSounds(this.audio, this.rig, this.race, this.fleet);
    this.commentary = new Commentary(new Commentator(this.audio));
    this.commentary.enabled = this.settings.commentary;
    const onSprint = this.race.onSprint;
    this.race.onSprint = (r) => {
      onSprint?.(r);
      this.commentary.sprint(r, this.race);
    };
    this.race.onFinish = (r) => this.onRunnerFinished(r);
    this.race.onSpent = () => {
      this.hud.messages.toast(tr('Out of stamina! Pace to recover'));
      this.commentary.spent(this.race.player);
    };
    this.newField();

    loader.progress(0.97, tr('Warming up'));
    await nextFrame();
    this.rig.update(0, this.camContext());
    try {
      await this.renderer.compileAsync(this.scene, this.rig.camera);
    } catch {
      /* compile on first draw instead */
    }
    this.world.bakeShadows(); // the static shadow map renders with the next frame
    loader.progress(1, tr('Ready'));
    this.surface.resize();
    this.last = performance.now();
    this.renderer.setAnimationLoop(this.frame);
    loader.hide();
    this.toHome();
  }

  /** The home screen: key art, title and PLAY (the selection is set up behind it). */
  private toHome() {
    this.hud.menu.hide();
    this.phase = 'home';
    this.hud.home.show({ play: () => this.play(), settings: () => this.openSettings() });
  }

  /** PLAY: start the sound (needs this tap) and go to the camel selection. */
  private play() {
    if (this.phase !== 'home' || this.paused) return;
    this.audio.start();
    this.hud.home.hide();
    this.toMenu();
  }

  // ------------------------------------------------------------ flow

  /** A fresh random field, then the menu. */
  private newField() {
    this.field = makeField();
    this.selected = (Math.random() * this.field.length) | 0;
    this.race.setField(this.field, this.selected);
    this.commentary.setField(this.race.runners);
    this.showcase.setField(this.field);
    this.fleet.setPlayer(this.race.player);
    this.toMenu();
  }

  private resetFlow() {
    this.phaseT = 0;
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
    this.showcase.show(true);
    this.showcase.select(this.selected, true);
    this.hud.menu.show(this.field, this.selected, this.distance, {
      select: (i) => {
        this.selected = i;
        this.showcase.select(i);
        this.race.setPlayer(i);
        this.fleet.setPlayer(this.race.player);
      },
      distance: (d) => this.applyDistance(d),
      start: () => this.beginRace(),
      settings: () => this.openSettings(),
      home: () => this.toHome(),
    });
  }

  /** Move the start line, line the camels and cars up behind it. */
  private applyDistance(d: number) {
    this.distance = d;
    this.race.setDistance(d);
    this.world.setStart(this.race.startZ);
    this.world.resetBarrier();
    this.fleet.setup(this.race.runners, this.race.player, this.race.startZ);
  }

  private beginRace() {
    if (this.phase !== 'menu' || this.paused || !this.race.runners.length) return;
    const { hud, race } = this;
    this.audio.start();
    hud.menu.hide();
    this.showcase.show(false);
    hud.race.setup(race.runners, this.distance);
    hud.race.racing(false);
    const st = race.standings();
    hud.race.updateStandings(st);
    hud.race.updatePlayer(race.player, st.indexOf(race.player) + 1, this.distance);
    hud.touch.setMode(race.player.mode, race.player.spent);
    hud.race.setCamLabel(tr(CAM_LABEL[this.settings.camera]));
    hud.race.show(true);
    hud.touch.show(true);
    const p = race.player.def;
    hud.messages.banner(camelName(p), tr('No. {0} · {1} m · to the start', p.post, this.distance), 2400);
    this.phase = 'intro';
    this.phaseT = 0;
    this.rig.setMode(this.settings.camera); // start on the player's own camera (behind the camel by default)
    this.commentary.reset();
    this.commentary.intro();
    this.gruntAt = 0.6;
  }

  /** Same field, same camel, same distance: straight back to the start. */
  private replay() {
    this.hud.results.hide();
    this.applyDistance(this.distance);
    this.resetFlow();
    this.phase = 'menu';
    this.beginRace();
  }

  private go() {
    this.phase = 'running';
    this.phaseT = 0;
    this.race.start();
    this.hud.race.racing(true);
    this.world.openBarrier();
    this.audio.startHorn();
    this.audio.barrier();
    this.commentary.start();
    this.hud.messages.banner(tr('Go!'), tr('Yalla!'), 900, 'go');
  }

  private onRunnerFinished(r: Runner) {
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
    this.hud.results.show(this.race.finishOrder, this.race.player, this.distance, { again: () => this.replay(), fresh: () => this.newField() });
  }

  // ------------------------------------------------------------ pause & settings

  /** Esc / P / the pause button: open or close pause (in a race) or settings (in the menu). */
  private togglePause() {
    if (this.phase === 'loading' || this.phase === 'results') return;
    if (this.hud.settings.isOpen) return this.closeSettings();
    if (this.paused) return this.closePause();
    if (this.phase === 'menu' || this.phase === 'home') return this.openSettings();
    this.paused = true;
    this.audio.setCrowd(0.05);
    this.commentary.hush();
    this.hud.pause.show({
      resume: () => this.closePause(),
      restart: () => this.replay(),
      menu: () => this.toMenu(),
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
      // start camera dolly progress: runs through intro + countdown, then holds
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

    if (inp.consume('Escape') || inp.consume('KeyP')) this.togglePause();
    if (inp.consume('KeyM')) this.toggleMute();
    if (!this.paused) this.updatePhase(raw);
    if (this.phase === 'home') {
      // the key art covers the screen: no need to draw the 3D scene behind it
      inp.endFrame();
      return;
    }

    const input = this.phase === 'running' && !this.paused ? inp.read() : NO_INPUT;
    const dt = raw * this.director.timeScale;
    this.race.update(dt, input);
    const leader = this.race.standings()[0];
    const camPos = this.rig.camera.position;
    this.fleet.update(dt, { started: this.race.started, time: this.race.time, startZ: this.race.startZ, excitement: this.director.honkEx }, this.dust, camPos, leader.pos);
    this.dust.update(dt);

    const inMenu = this.phase === 'menu';
    if (inMenu) this.showcase.update(raw, this.rig.camera);
    else if (!this.paused) this.rig.update(raw, this.camContext());
    this.framing.update(inMenu);
    this.dust.setViewport(this.renderer.domElement.height, this.rig.camera.fov);
    this.world.update(dt, this.elapsed, inMenu ? this.showcase.focus : this.rig.target, this.director.excite, SHADOW_RADIUS[this.rig.mode], camPos);
    this.feed?.update(this.renderer, this.scene, this.race.started ? leader.pos : this.race.player.pos, this.elapsed, 6);

    this.updateBlobs(inMenu);
    this.flare.update(real, this.world.env.sunDir);

    this.sounds.update(this.paused);
    if (this.phase !== 'menu' && this.phase !== 'loading') this.commentary.update(this.race);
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
