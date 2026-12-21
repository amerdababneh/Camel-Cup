import { readTouch, type TouchState } from '../input/Input';
import { TouchControls } from '../ui/TouchControls';
import { GAME_TITLE, GAME_TITLE_AR } from '../config';
import { lang, setLanguage, tr } from '../i18n/locale';
import { sanitizeName, type LobbyMsg, type ResultRow, type SeatView, type TickMsg } from '../net/protocol';
import { loadSettings, saveSettings } from '../settings';
import { $, icon, show } from '../ui/dom';
import { PENCIL } from '../ui/mpArt';
import { ordinal } from '../util/format';
import { allowSleep, keepAwake } from '../util/wakeLock';
import { PadSession, type FailReason, type PadStatus } from './PadSession';
import { TwoFinger } from '../input/TwoFinger';

const NAME_KEY = 'camel-cup.pad.name';
const EASY_KEY = 'camel-cup.pad.easy';
/** Heartbeat frequency while controls are held steady. */
const SEND_HZ = 8;

type Screen = 'join' | 'pick' | 'race' | 'results';

const stars = (v: number) =>
  Array.from({ length: 5 }, (_, k) => `<i class="star ${v >= k + 1 ? 'on' : v >= k + 0.5 ? 'half' : ''}"></i>`).join('');

const badgeOf = (s: { post: number; cloth: string; accent: string }) =>
  `<span class="cloth" style="--c:${s.cloth};--a:${s.accent}">${s.post}</span>`;

const nameOf = (s: { name: string; nameAr: string }) => (lang() === 'ar' ? s.nameAr : s.name);

function load(key: string): string {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function store(key: string, v: string) {
  try {
    localStorage.setItem(key, v);
  } catch {
    /* private mode */
  }
}

/**
 * The phone in a multiplayer race (the page opened from the TV's QR code, `?join=1234`): join with a
 * name, pick a camel, then ride it. Default controls: swipe down with the left and right finger in
 * turn to run (faster strokes, faster camel), alternate taps to pace, swipe sideways to drift. Easy Controls
 * swaps these for SPRINT / PACE buttons and drift arrows.
 */
export class Pad {
  static readonly template = /* html */ `
<div id="pad" class="pad">
  <header class="pad-top">
    <div class="pad-title"><b>${GAME_TITLE}</b><span>${GAME_TITLE_AR}</span></div>
    <button class="pad-chip pr-switch hidden" id="pr-switch"><span id="pr-switch-t"></span></button>
    <div class="pad-room" id="pad-room"></div>
    <button class="pad-chip" id="pad-lang" aria-label="Language">${icon('i-globe')}<span id="pad-lang-t"></span></button>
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
    <div class="pad-camels" id="pad-camels"></div>
    <div class="pad-foot">
      <p class="pad-wait" id="pad-wait"></p>
      <button class="btn primary pad-big hidden" id="pad-start">${icon('i-flag')}<span>Start the race</span></button>
    </div>
  </section>

  <section class="pad-screen pad-race hidden" id="pad-race">
    <div class="pr-head">
      <div class="pr-me" id="pr-me"></div>
      <div class="pr-place"><b id="pr-place">–</b><span id="pr-of"></span></div>
      <div class="pr-togo"><b id="pr-togo">–</b><span>m to go</span></div>
    </div>
    <div class="pr-bars">
      <div class="pr-bar"><span>Stamina</span><div class="pr-track"><i id="pr-energy"></i></div></div>
      <div class="pr-bar"><span>Rhythm</span><div class="pr-track rhythm"><i id="pr-drive"></i></div></div>
    </div>
    <div class="pr-zone" id="pr-zone">
      <div class="pr-center">
        <div class="pr-count hidden" id="pr-count"></div>
        <div class="pr-mode" id="pr-mode"></div>
        <div class="pr-speed"><b id="pr-speed">0</b> <span>km/h</span></div>
        <p class="pr-help" id="pr-help">Alternate left and right taps to pace · swipe down to run · swipe sideways to drift</p>
      </div>
      ${TouchControls.template}
    </div>
  </section>

  <section class="pad-screen hidden" id="pad-results">
    <div class="pad-res-me" id="pad-res-me"></div>
    <ol class="pad-res" id="pad-res"></ol>
    <p class="pad-wait">Waiting for the next race…</p>
  </section>

  <div class="pad-status hidden" id="pad-status"><div class="pad-spinner"></div><p id="pad-status-t"></p></div>
</div>`;

  private readonly session: PadSession;
  private fingers!: TwoFinger;
  private screen: Screen = 'join';
  private lobby: LobbyMsg | null = null;
  private results: { rows: ResultRow[]; you: number } | null = null;
  private easy: boolean;
  private readonly controls = new TouchControls();
  private readonly touch: TouchState = { mode: null, left: false, right: false };
  private lastTick: TickMsg | null = null;
  private raf = 0;
  private lastFrame = 0;

  constructor(root: HTMLElement) {
    root.innerHTML = Pad.template;
    document.getElementById('app')?.remove(); // no 3D on the phone in this mode
    const settings = loadSettings();
    const preferred = load(EASY_KEY);
    this.easy = preferred ? preferred === '1' : settings.controls === 'easy';
    setLanguage(settings.lang, root);
    this.langLabel();

    this.session = new PadSession({
      status: (s, why) => this.onStatus(s, why),
      lobby: (m) => this.onLobby(m),
      tick: (m) => this.onTick(m),
      results: (rows, you) => this.onResults(rows, you),
    });

    const params = new URLSearchParams(location.search);
    $<HTMLInputElement>('pad-code').value = (params.get('join') ?? '').replace(/\D/g, '').slice(0, 4);
    $<HTMLInputElement>('pad-name').value = load(NAME_KEY);
    $('pad-go').onclick = () => this.join();
    $('pad-back').onclick = () => location.assign(location.pathname); // back to the game's home
    $('pad-name').onkeydown = (e) => e.key === 'Enter' && this.join();
    $('pad-start').onclick = () => this.session.send({ t: 'start' });
    $('pad-lang').onclick = () => this.toggleLang();
    $('pr-switch').onclick = () => this.setEasy(!this.easy);
    this.controls.bind(this.touch);
    this.fingers = new TwoFinger($('swipe-zone'));
    this.fingers.onGesture = (g, side) => {
      if (g !== 'drift') this.controls.flash(side, g);
    };
    this.setEasy(this.easy);
    // straight from the QR with a name already saved: the name field is all that's left
    (params.get('join') ? $<HTMLInputElement>('pad-name') : $<HTMLInputElement>('pad-code')).focus();
  }

  // ------------------------------------------------------------ joining

  private join() {
    const code = $<HTMLInputElement>('pad-code').value.replace(/\D/g, '');
    const name = sanitizeName($<HTMLInputElement>('pad-name').value);
    if (code.length !== 4) return this.error(tr('Type the 4-digit room code from the race screen.'));
    if (!name) return this.error(tr('Type your name.'));
    store(NAME_KEY, name);
    this.error('');
    keepAwake();
    void document.documentElement.requestFullscreen?.().catch(() => {});
    $('pad-room').textContent = tr('Room {0}', code);
    void this.session.join(code, name);
  }

  private error(text: string) {
    $('pad-err').textContent = text;
  }

  private onStatus(s: PadStatus, why?: FailReason) {
    const text: Partial<Record<PadStatus, string>> = {
      connecting: tr('Connecting…'),
      retrying: tr('Connection lost. Reconnecting…'),
      hostAway: tr('The race screen is reconnecting…'),
    };
    show('pad-status', !!text[s]);
    $('pad-status-t').textContent = text[s] ?? '';
    if (s === 'failed' || s === 'ended') {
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
  }

  // ------------------------------------------------------------ lobby and results

  private onLobby(m: LobbyMsg) {
    this.lobby = m;
    if (m.phase === 'race' && m.you) return this.go('race');
    if (m.phase === 'results' && this.results) return this.go('results');
    this.drawPick();
    this.go('pick');
  }

  private drawPick() {
    const m = this.lobby;
    if (!m) return;
    const list = $('pad-camels');
    list.innerHTML = '';
    const open = m.phase === 'lobby';
    for (const s of m.seats) list.appendChild(this.camelCard(s, s.post === m.you, open));
    const riders = m.seats.filter((s) => s.rider).length;
    $('pad-wait').textContent = !open
      ? tr('A race is on. Pick a camel for the next one.')
      : !m.you
        ? tr('Tap a camel to ride it.')
        : m.captain
          ? tr('{0} riding. Start when everyone is ready.', riders)
          : tr('Waiting for the race to start…');
    show('pad-start', open && m.captain && !!m.you);
  }

  private camelCard(s: SeatView, mine: boolean, open: boolean): HTMLElement {
    const b = document.createElement('button');
    const taken = !!s.rider && !mine;
    b.className = `pad-camel${mine ? ' mine' : ''}${taken ? ' taken' : ''}`;
    b.disabled = !open || taken;
    const who = mine ? tr('You') : s.rider ? s.rider : tr('Free');
    b.innerHTML =
      `${badgeOf(s)}<span class="pc-name">${nameOf(s)}</span>` +
      `<span class="pc-stars">${stars(s.stars)}</span>` +
      `<span class="pc-stats">${s.speed} ${tr('km/h')} · ${tr('Stamina')} ${s.stamina}</span>` +
      `<span class="pc-who${s.rider && !s.online ? ' away' : ''}">${who}</span>`;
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

  private onResults(rows: ResultRow[], you: number) {
    this.results = { rows, you };
    const me = rows.find((r) => r.post === you);
    $('pad-res-me').innerHTML = me
      ? `<b>${ordinal(me.place)}</b><span>${badgeOf(me)} ${nameOf(me)} · ${me.time.toFixed(2)}s</span>`
      : `<span>${tr('{0} wins', nameOf(rows[0]))}</span>`;
    const ol = $('pad-res');
    ol.innerHTML = '';
    for (const r of rows) {
      const li = document.createElement('li');
      if (r.post === you) li.className = 'me';
      li.innerHTML = `<span class="pr-pos">${ordinal(r.place)}</span>${badgeOf(r)}<span class="pr-n">${nameOf(r)}</span><span class="pr-r">${r.rider ?? tr('Computer')}</span><span class="pr-t">${r.time.toFixed(2)}s</span>`;
      ol.appendChild(li);
    }
    this.go('results');
  }

  // ------------------------------------------------------------ riding

  private onTick(m: TickMsg) {
    if (this.screen !== 'race') this.go('race');
    this.lastTick = m;
    const seat = this.lobby?.seats.find((s) => s.post === this.lobby?.you);
    if (seat) $('pr-me').innerHTML = `${badgeOf(seat)}<span>${nameOf(seat)}</span>`;
    $('pr-place').textContent = m.count > 0 ? '–' : ordinal(m.place);
    $('pr-of').textContent = tr('of {0}', m.of);
    $('pr-togo').textContent = String(m.toGo);
    $('pr-energy').style.width = `${Math.round(m.energy * 100)}%`;
    $('pr-energy').classList.toggle('low', m.spent || m.energy < 0.2);
    $('pr-speed').textContent = String(m.speed);
    show('pr-count', m.count > 0);
    $('pr-count').textContent = String(m.count);
    $('pr-mode').textContent = m.finished
      ? tr('Finished {0}', ordinal(m.place))
      : m.ai
        ? tr('The computer is riding')
        : m.spent
          ? tr('Tired: pace to recover')
          : m.count > 0
            ? tr('Get ready')
            : tr(m.mode === 'sprint' ? 'Running' : m.mode === 'pace' ? 'Pacing' : 'Stopped');
    $('pad-race').classList.toggle('spent', m.spent);
    this.controls.setMode(m.mode, m.spent);
  }

  private setEasy(on: boolean) {
    this.easy = on;
    store(EASY_KEY, on ? '1' : '0');
    this.controls.setFingers(!on);
    $('pr-zone').classList.toggle('easy', on);
    $('pr-switch-t').textContent = on ? tr('Two-finger controls') : tr('Easy controls');
    this.fingers.reset();
  }

  private startRiding() {
    this.controls.show(true);
    cancelAnimationFrame(this.raf);
    this.lastFrame = performance.now();
    let lastMode: TouchState['mode'] = null;
    let lastSteer = 0, lastSent = -Infinity;
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
      this.lastFrame = now;
      this.fingers.update(dt);
      const { mode, drive, steer } = readTouch(this.touch, this.easy ? null : this.fingers);
      const strength = Math.round(drive * 100) / 100;
      // Send releases and changes immediately, and refresh held input at SEND_HZ.
      if (mode !== lastMode || steer !== lastSteer || now - lastSent >= 1000 / SEND_HZ) {
        this.session.send({ t: 'in', mode, drive: strength, steer });
        lastMode = mode;
        lastSteer = steer;
        lastSent = now;
      }
      $('pr-drive').style.width = `${mode === 'sprint' ? Math.round(drive * 100) : 0}%`;
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  private stopRiding() {
    cancelAnimationFrame(this.raf);
    this.fingers.reset();
    this.controls.show(false);
  }

  // ------------------------------------------------------------ screens

  private go(s: Screen) {
    if (s === this.screen) return;
    if (this.screen === 'race') this.stopRiding();
    this.screen = s;
    show('pr-switch', s === 'race');
    $('pad').classList.toggle('riding', s === 'race');
    for (const id of ['join', 'pick', 'race', 'results'] as const) show(`pad-${id}`, id === s);
    if (s === 'race') {
      this.lastTick = null;
      this.startRiding();
    }
    if (s === 'pick') this.results = null;
  }

  private toggleLang() {
    const S = loadSettings();
    S.lang = lang() === 'ar' ? 'en' : 'ar';
    saveSettings(S);
    setLanguage(S.lang, $('pad'));
    this.langLabel();
    this.setEasy(this.easy);
    if (this.screen === 'pick') this.drawPick();
    if (this.screen === 'results' && this.results) this.onResults(this.results.rows, this.results.you);
    if (this.lastTick) this.onTick(this.lastTick);
  }

  private langLabel() {
    $('pad-lang-t').textContent = lang() === 'ar' ? 'English' : 'العربية';
    $<HTMLInputElement>('pad-name').placeholder = tr('Enter your name');
  }
}
