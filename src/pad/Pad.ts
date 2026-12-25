import { CamelAudio } from '../audio/CamelAudio';
import { GAME_TITLE, GAME_TITLE_AR } from '../config';
import type { Game, GuestPage } from '../Game';
import { lang, setLanguage, tr } from '../i18n/locale';
import { RideControls } from '../input/RideControls';
import { loadingRiders, sanitizeName, type LobbyMsg, type RaceMsg, type ResultRow, type SeatView } from '../net/protocol';
import type { CamelDef } from '../race/field';
import { loadSettings, saveSettings, type Settings } from '../settings';
import { controlsChoice, drawControls } from '../ui/controlsChoice';
import { $, icon, show } from '../ui/dom';
import { Hud } from '../ui/Hud';
import { PENCIL } from '../ui/mpArt';
import { bindNameField, nameInput } from '../ui/nameField';
import { isTV, pageAt } from '../util/device';
import { canFullscreen } from '../util/fullscreen';
import { NAME_KEY, load, store } from '../util/storage';
import { allowSleep, keepAwake } from '../util/wakeLock';
import { factBox, newFact } from '../ui/fact';
import { FlatRace } from './FlatRace';
import { PadSession, type FailReason, type PadStatus } from './PadSession';

const CRASH_KEY = 'camel-cup.pad.crashes';
/** Heartbeat frequency while controls are held steady. */
const SEND_HZ = 8;
/** No word of the race for this long (ms): the host's screen is asleep or gone. */
const QUIET = 2500;
/** A phone that ran out of memory this often with the 3D race on it rides without. */
const MAX_CRASHES = 2;
/** Loading stands aside this long for a phone joining a room (ms). */
const JOIN_FIRST = 6000;

type Screen = 'join' | 'pick' | 'race' | 'results';

const badgeOf = (s: { post: number; cloth: string; accent: string }) =>
  `<span class="cloth" style="--c:${s.cloth};--a:${s.accent}">${s.post}</span>`;

const nameOf = (s: { name: string; nameAr: string }) => (lang() === 'ar' ? s.nameAr : s.name);

/**
 * How often this tab died with the page on screen: a phone short of memory reloads the page without a goodbye.
 * Leaving, reloading or locking the phone doesn't count.
 */
function countCrashes(): number {
  const crashes = Number(load(CRASH_KEY, () => sessionStorage)) || 0;
  const mark = () => store(CRASH_KEY, String(crashes + (document.visibilityState === 'visible' ? 1 : 0)), () => sessionStorage);
  mark();
  document.addEventListener('visibilitychange', mark);
  addEventListener('pagehide', () => store(CRASH_KEY, String(crashes), () => sessionStorage));
  return crashes;
}

/**
 * A rider's phone in a multiplayer race (the page opened from the host's QR code, `?join=1234`): join with a
 * name, pick a camel, then ride it in the normal 3D race, seen from that camel. The race itself runs on the
 * host's screen: this page sends it the riding and shows what comes back (see multi/RaceFollower). The 3D race
 * loads behind the first pages; a rider who is called to the start before it is there rides without the picture
 * until it is.
 */
export class Pad implements GuestPage {
  static readonly template = /* html */ `
<div id="pad" class="pad">
  <header class="pad-top">
    <div class="pad-title"><b>${GAME_TITLE}</b><span>${GAME_TITLE_AR}</span></div>
    <div class="pad-room" id="pad-room"></div>
    <button class="pad-chip" id="pad-lang" aria-label="Language">${icon('i-globe')}<span id="pad-lang-t"></span></button>
    <button class="pad-chip" id="pad-settings" aria-label="Settings">${icon('i-gear')}</button>
  </header>

  <section class="pad-screen pad-join" id="pad-join">
    <div class="mp-panel pad-panel">
      <button class="round-btn mp-back" id="pad-back" aria-label="Back">${icon('i-chev-l')}</button>
      <h2 class="mp-title">Join room</h2>
      <p class="mp-sub">Enter your name and room ID</p>
      <label class="pad-field"><span>Player name</span><span class="pad-input"><input id="pad-name" maxlength="12" autocomplete="nickname" enterkeyhint="go" placeholder="Enter your name" />${PENCIL}</span></label>
      <label class="pad-field"><span>Room ID (numbers only)</span><span class="pad-input"><input id="pad-code" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" placeholder="0000" /></span></label>
      <button class="btn primary mp-main" id="pad-go">${icon('i-flag')}<span>Join race</span></button>
      <p class="pad-err" id="pad-err"></p>
    </div>
  </section>

  <section class="pad-screen hidden" id="pad-pick">
    <h2 class="mp-title">Choose your camel</h2>
    <label class="pad-input pad-rename">${nameInput('pad-rename')}</label>
    ${controlsChoice('pad-controls')}
    <div class="pad-camels" id="pad-camels"></div>
    <div class="pad-foot">
      <p class="pad-wait" id="pad-wait"></p>
    </div>
  </section>

  <div class="pad-load" id="pad-load"><p id="pad-load-t"></p><div class="pad-bar"><i id="pad-load-bar"></i></div></div>
  ${factBox('pad-fact')}
</div>
<div id="pad-hud"></div>
<p class="pad-help hidden" id="pad-help"></p>
<div class="pad-status hidden" id="pad-status"><div class="pad-spinner"></div><p id="pad-status-t"></p></div>`;

  private readonly settings = loadSettings();
  private readonly audio = new CamelAudio();
  private readonly hud: Hud;
  private readonly controls: RideControls;
  private readonly flat: FlatRace;
  private readonly session: PadSession;
  /** The 3D race: null until its code is here, or when this phone can't show it. */
  private game: Game | null = null;
  /** The 3D race has loaded. */
  private ready = false;
  private loaded = 0;
  private screen: Screen = 'join';
  private link: PadStatus | null = null;
  private field: CamelDef[] = [];
  private lobby: LobbyMsg | null = null;
  private results: { rows: ResultRow[]; you: number } | null = null;
  /** The host's last word on the race, and when it came. */
  private news: RaceMsg | null = null;
  private newsAt = 0;
  private raf = 0;

  constructor(root: HTMLElement) {
    root.innerHTML = Pad.template;
    this.hud = new Hud($('pad-hud'), true);
    this.controls = new RideControls(this.hud.touch);
    this.flat = new FlatRace(this.hud, this.audio);
    const S = this.settings;
    this.controls.use(S.controls);
    this.audio.setVolumes(S.ambience, S.sfx);
    this.audio.setMuted(S.muted);
    this.hud.race.setHints(S.hints);
    this.hud.race.onPause(() => this.openSettings());
    this.hud.race.settingsButton();

    this.session = new PadSession({
      status: (s, why) => this.onStatus(s, why),
      field: (camels) => this.onField(camels),
      lobby: (m) => this.onLobby(m),
      race: (m) => this.onRace(m),
      results: (rows, you, distance) => this.onResults(rows, you, distance),
    });

    const code = (new URLSearchParams(location.search).get('join') ?? '').replace(/\D/g, '').slice(0, 4);
    $<HTMLInputElement>('pad-code').value = code;
    $<HTMLInputElement>('pad-name').value = load(NAME_KEY);
    $('pad-go').onclick = () => this.join();
    $('pad-back').onclick = () => this.home();
    for (const id of ['pad-name', 'pad-code']) $(id).onkeydown = (e) => {
      if (e.key === 'Enter') this.join(); // in braces: returning false would stop every other key from typing
    };
    $('pad-settings').onclick = () => this.openSettings();
    $('pad-lang').onclick = () => this.change('lang', lang() === 'ar' ? 'en' : 'ar');
    this.applyLang();
    // straight from the QR with a name already saved: the name field is all that's left
    $<HTMLInputElement>(code ? 'pad-name' : 'pad-code').focus();
    if (isTV()) void import('../ui/Remote').then(({ Remote, RIDER_SCREENS }) => new Remote(RIDER_SCREENS));
    void this.loadRace();
  }

  // ------------------------------------------------------------ the 3D race

  /** Load the 3D race behind the first pages. Without it (no WebGL, or no memory for it) the phone rides without the picture. */
  private async loadRace() {
    try {
      if (countCrashes() >= MAX_CRASHES) throw new Error('This phone ran out of memory with the 3D race');
      const { Game } = await import('../Game');
      const game = new Game($('app'), this.hud, this.settings, this.audio, this.controls, this);
      this.game = game;
      if (this.field.length) game.useField(this.field);
      await game.start();
      this.ready = true;
    } catch (error) {
      console.error('Riding without the 3D race', error);
      this.game = null;
    }
    this.loaded = 1;
    this.audio.load(); // the sounds come after the picture
    this.drawLoading();
    this.session.markReady();
  }

  progress(fraction: number) {
    this.loaded = Math.min(0.99, fraction);
    this.drawLoading();
  }

  /** Joining takes a few messages back and forth, which a phone busy loading answers seconds late: let them through first. */
  async settled() {
    for (const until = performance.now() + JOIN_FIRST; this.link === 'connecting' && performance.now() < until; ) await new Promise((r) => setTimeout(r, 50));
  }

  riderName(post: number): string | null {
    return this.lobby?.seats.find((s) => s.post === post)?.rider ?? null;
  }

  private drawLoading() {
    const pct = `${Math.round(this.loaded * 100)}%`;
    const riding = this.screen === 'race';
    show('pad-load', this.screen !== 'join' && this.loaded < 1);
    // a fact to read while picking a camel, until the race is there
    const waiting = this.screen === 'pick' && this.loaded < 1;
    if (waiting && !$('pad-fact').textContent) newFact('pad-fact');
    $('pad-fact').parentElement!.classList.toggle('hidden', !waiting);
    $('pad-load-t').textContent = tr(riding ? 'The race picture is still loading ({0}). You can already ride.' : 'Loading the race: {0}', pct);
    $('pad-load-bar').style.width = pct;
  }

  // ------------------------------------------------------------ joining

  private join() {
    const code = $<HTMLInputElement>('pad-code').value.replace(/\D/g, '');
    const name = sanitizeName($<HTMLInputElement>('pad-name').value);
    if (code.length !== 4) return this.error(tr('Type the 4-digit room code from the race screen.'));
    if (!name) return this.error(tr('Type your name.'));
    store(NAME_KEY, name);
    bindNameField($<HTMLInputElement>('pad-rename'), (to) => {
      $<HTMLInputElement>('pad-name').value = to; // for joining again
      this.session.rename(to);
    });
    this.error('');
    this.audio.start(); // needs this tap
    keepAwake();
    if (canFullscreen()) void document.documentElement.requestFullscreen?.().catch(() => {});
    $('pad-room').textContent = tr('Room {0}', code);
    void this.session.join(code, name);
  }

  private error(text: string) {
    $('pad-err').textContent = text;
  }

  private onStatus(s: PadStatus, why?: FailReason) {
    this.link = s;
    this.drawStatus();
    if (s !== 'failed' && s !== 'ended') return;
    const msg: Record<FailReason, string> = {
      noRoom: tr('No room with this code. Check the number on the race screen.'),
      full: tr('This room is full.'),
      version: tr('A new version is out: reload the page.'),
      lost: tr('Couldn’t reconnect to the room.'),
    };
    this.go('join');
    this.error(s === 'ended' ? tr('The race screen closed the room.') : msg[why ?? 'lost']);
    $('pad-room').textContent = '';
    allowSleep();
  }

  /** Whatever stops the riding right now, over everything else. */
  private drawStatus() {
    const { link, news } = this;
    const racing = this.screen === 'race' && !!news;
    const text =
      link === 'connecting' ? tr('Connecting…')
      : link === 'retrying' ? tr('Connection lost. Reconnecting…')
      : link === 'hostAway' ? tr('The race screen is reconnecting…')
      : racing && performance.now() - this.newsAt > QUIET ? tr('Waiting for the race screen…')
      : racing && news.rate === 0 ? tr('The race is paused on the main screen.')
      : '';
    if ($('pad-status-t').textContent !== text) $('pad-status-t').textContent = text;
    show('pad-status', !!text);
  }

  // ------------------------------------------------------------ lobby and results

  private onField(camels: CamelDef[]) {
    if (JSON.stringify(camels) === JSON.stringify(this.field)) return; // told again after a reconnect
    this.field = camels;
    this.game?.useField(camels);
  }

  private onLobby(m: LobbyMsg) {
    this.lobby = m;
    if (m.phase === 'race' && m.you) return this.go('race');
    if (m.phase === 'results' && this.results) return;
    this.drawPick();
    this.go('pick');
  }

  private drawPick() {
    const m = this.lobby;
    if (!m) return;
    const list = $('pad-camels');
    const open = m.phase === 'lobby';
    m.seats.forEach((s, i) => {
      const card = this.camelCard(s, s.post === m.you, open);
      const old = list.children[i];
      if (!old) list.append(card);
      else if (old.outerHTML !== card.outerHTML) old.replaceWith(card); // the others stay, so a tap on one isn't lost
    });
    const riders = m.seats.filter((s) => s.rider).length;
    $('pad-wait').textContent = !open
      ? tr('A race is on. Pick a camel for the next one.')
      : !m.you
        ? tr(riders < m.seats.length ? 'Tap a camel to ride it.' : 'All camels are taken.')
        : m.waiting
          ? this.loaded < 1
            ? tr('The race starts as soon as your phone has loaded.')
            : tr('Waiting for {0}. The race will start by itself.', loadingRiders(m.seats).join(lang() === 'ar' ? '، ' : ', '))
          : tr('Waiting for the host to start the race…');
  }

  private camelCard(s: SeatView, mine: boolean, open: boolean): HTMLElement {
    const b = document.createElement('button');
    const taken = !!s.rider && !mine;
    b.className = `pad-camel${mine ? ' mine' : ''}${taken ? ' taken' : ''}`;
    b.disabled = !open || taken;
    b.innerHTML =
      `${badgeOf(s)}<span class="pc-name">${nameOf(s)}</span>` +
      `<span class="pc-stats">${s.speed} ${tr('km/h')} · ${tr('Stamina')} ${s.stamina}</span>` +
      `<span class="pc-who${s.rider && !s.online ? ' away' : ''}"></span>`;
    const who = mine ? tr('You') : (s.rider ?? tr('Free'));
    b.lastElementChild!.textContent = s.rider && s.online && !s.ready ? `${who} · ${tr('Loading')}` : who;
    // The host shuffles coats independently of the numbered race cloths.
    if (s.coat && /^#[a-f0-9]{6}$/i.test(s.coat)) {
      const photo = new Image(240, 160);
      photo.className = 'pc-photo';
      photo.alt = '';
      photo.draggable = false;
      photo.onerror = () => photo.remove();
      photo.src = `${import.meta.env.BASE_URL}ui/camels/${s.post}-${s.coat.slice(1).toLowerCase()}.webp`;
      b.prepend(photo);
    }
    b.onclick = () => this.session.send({ t: 'pick', post: s.post });
    return b;
  }

  private onResults(rows: ResultRow[], you: number, distance: number) {
    const order = rows.flatMap((r) => {
      const def = this.field.find((d) => d.post === r.post);
      return def ? [{ def, place: r.place, finishTime: r.time, rider: r.rider }] : [];
    });
    const me = order.find((r) => r.def.post === you);
    if (!me) return; // rode no camel in this one: stays with the camels for the next
    this.results = { rows, you };
    this.go('results');
    this.hud.results.show(order, me, distance, { home: () => this.leave() }, (r) => order.find((o) => o.def === r.def)?.rider ?? null);
  }

  // ------------------------------------------------------------ riding

  private onRace(m: RaceMsg) {
    const { lobby } = this;
    if (!lobby?.you || m.camels.length !== this.field.length) return;
    this.news = m;
    this.newsAt = performance.now();
    this.go('race');
    if (this.ready) {
      this.flat.stop();
      show('pad', false);
      this.game!.follow(m, lobby.you, lobby.distance);
    } else {
      if (!this.flat.running) this.flat.start(this.field, lobby.you, lobby.distance);
      this.flat.update(m, lobby.distance);
    }
    this.help(m.phase !== 'running');
  }

  /** Send this rider's input to the host: changes at once, held input at SEND_HZ. */
  private startRiding() {
    this.controls.fingers.reset();
    this.drawHelp();
    let lastMode: string | null = null;
    let lastSteer = 0;
    let lastSent = -Infinity;
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      const { mode, drive = 1, steer } = this.controls.input.read();
      if (mode !== lastMode || steer !== lastSteer || now - lastSent >= 1000 / SEND_HZ) {
        this.session.send({ t: 'in', mode, drive: Math.round(drive * 100) / 100, steer: Math.sign(steer) as -1 | 0 | 1 });
        lastMode = mode;
        lastSteer = steer;
        lastSent = now;
      }
      this.drawStatus();
    };
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(loop);
  }

  /** How to ride, before the off: the swipe arrows, or a line of text for the buttons and the keys. */
  private help(on: boolean) {
    const swipe = this.controls.touchUI && this.settings.controls === 'fingers';
    if (on && swipe) this.hud.guide.tour();
    else this.hud.guide.hide();
    show('pad-help', on && !swipe);
  }

  private drawHelp() {
    $('pad-help').textContent = tr(
      !this.controls.touchUI
        ? 'Hold W to sprint, S to pace · A and D to drift'
        : 'Hold Sprint to run, Pace to save stamina · arrows to drift',
    );
  }

  private stopRiding() {
    cancelAnimationFrame(this.raf);
    this.flat.stop();
    this.news = null;
    this.help(false);
    this.hud.race.show(false);
    this.hud.touch.show(false);
  }

  // ------------------------------------------------------------ screens

  private go(s: Screen) {
    if (s === this.screen) return;
    if (this.screen === 'race') this.stopRiding();
    if (this.screen === 'results') this.hud.results.hide();
    this.screen = s;
    if (s !== 'results') this.results = null;
    const paged = s === 'join' || s === 'pick';
    if (paged) show('pad', true);
    $('pad').classList.toggle('riding', !paged);
    show('pad-join', s === 'join');
    show('pad-pick', s === 'pick');
    if (this.ready) {
      if (paged) this.game!.guestWait();
      if (s === 'results') this.game!.guestResults();
    }
    if (s === 'race') this.startRiding();
    this.drawLoading();
    this.drawStatus();
  }

  /** The game's own home, where a race alone or another room can start. */
  private home() {
    location.assign(pageAt());
  }

  /** Home from inside a room: gives the camel back, so it is asked first. */
  private leave() {
    this.hud.ask.show(tr('Leave the room?'), tr('You can join again with room ID {0}.', $<HTMLInputElement>('pad-code').value), tr('Leave room'), () => this.session.leave(() => this.home()));
  }

  // ------------------------------------------------------------ settings

  /** The gear, on the first pages and in the race (Esc or P closes it again). */
  openSettings() {
    const { settings } = this.hud;
    if (settings.isOpen) return settings.hide();
    settings.show(this.settings, {
      change: (key, value) => this.change(key, value),
      close: () => settings.hide(),
      home: this.screen === 'join' ? undefined : () => this.leave(),
    }, 'guest');
  }

  private change<K extends keyof Settings>(key: K, value: Settings[K]) {
    const { game, settings: S } = this;
    if (game) game.applySetting(key, value);
    else {
      S[key] = value;
      this.audio.setVolumes(S.ambience, S.sfx);
      this.controls.use(S.controls);
      this.hud.race.setHints(S.hints);
      saveSettings(S);
    }
    if (key === 'lang') this.applyLang();
    this.drawControls();
    this.drawHelp();
  }

  /** How to ride, picked with the name and the camel. */
  private drawControls() {
    if (this.controls.touchUI) drawControls('pad-controls', this.settings.controls, (c) => this.change('controls', c));
  }

  private applyLang() {
    const { hud, settings } = this;
    setLanguage(settings.lang, $('ui'));
    hud.setLanguage(settings.lang);
    $('pad-lang-t').textContent = lang() === 'ar' ? 'English' : 'العربية';
    for (const id of ['pad-name', 'pad-rename']) $<HTMLInputElement>(id).placeholder = tr('Enter your name');
    this.drawControls();
    this.drawPick();
    $('pad-fact').textContent = ''; // said again in the new language
    this.drawLoading();
    this.drawStatus();
  }
}
