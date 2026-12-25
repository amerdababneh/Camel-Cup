import { ordinalSuffix } from '../util/format';
import type { Runner } from '../race/Race';
import { $, badge, camelName, icon, show } from './dom';
import { RiderTags } from './RiderTags';

/** What the race screen shows of a camel: a `Runner`, or the bare facts on a phone still loading the 3D race. */
export type HudRunner = Pick<Runner, 'def' | 'dist' | 'speed' | 'energy' | 'mode' | 'spent' | 'finished' | 'isPlayer'>;

/** The speedometer: km/h at its end, just over the fastest camel's sprint, and where the gold for a sprint begins. */
const DIAL = { end: 50, sprint: 43, sweep: 240 };
/** Where a speed is on the dial, degrees from the top. */
const turn = (kmh: number) => (Math.min(1, kmh / DIAL.end) - 0.5) * DIAL.sweep;
const spot = (kmh: number, r: number) => {
  const a = (turn(kmh) * Math.PI) / 180;
  return [60 + r * Math.sin(a), 60 - r * Math.cos(a)].map((v) => v.toFixed(1));
};
const arc = (from: number, to: number, r: number) => `M${spot(from, r)}A${r} ${r} 0 ${+(turn(to) - turn(from) > 180)} 1 ${spot(to, r)}`;
const TENS = [0, 10, 20, 30, 40, 50];
const FACE = `<svg viewBox="0 0 120 120" aria-hidden="true">
  <path class="sd-pace" d="${arc(0, DIAL.sprint, 52)}"/><path class="sd-sprint" d="${arc(DIAL.sprint, DIAL.end, 52)}"/>
  <path class="sd-ticks" d="${TENS.flatMap((v) => [[v, 42], [v + 5, 45]]).filter(([v]) => v <= DIAL.end).map(([v, r]) => `M${spot(v, 48)}L${spot(v, r)}`).join('')}"/>
  <g class="sd-nums">${TENS.map((v) => `<text x="${spot(v, 35)[0]}" y="${+spot(v, 35)[1] + 3}">${v}</text>`).join('')}</g>
</svg>`;

/**
 * In-race overlay, kept to the essentials: position top left, stamina and the course strip top centre,
 * metres to go and pause top right, the speed on a speedometer at the bottom. The camera's name flashes up only when it changes. The Pace / Sprint buttons live in TouchControls (touch screens only).
 * A multiplayer host shows the race as a TV broadcast instead: the standings with the riders' names, and the leader's metres to go.
 *
 * What moves during the race moves by `transform`, and everything is written only when it changes, so the browser
 * never has to lay out or repaint the page for it.
 */
export class RaceHud {
  static readonly template = /* html */ `
<div id="hud" class="hud hidden">
  ${RiderTags.template}
  <div class="hud-tl">
    <div class="pos-card"><b id="pl-pos">–</b><sup id="pl-ord"></sup><span id="pl-of"></span></div>
    <div class="tv-live">LIVE</div>
    <ol class="tv-board" id="tv-board"></ol>
  </div>

  <div class="hud-tc">
    <div class="stamina-pill" id="stamina-pill">
      ${icon('i-bolt', 'sp-ico')}
      <div class="sp-bar"><span><i id="pl-energy"></i></span></div>
    </div>
    <div class="course">
      <div class="co-line"><b class="co-sprint" id="co-sprint"></b><i id="co-fill"></i></div>
      <div class="co-dots" id="pr-dots"></div>
      <span class="co-flag">${icon('i-flag')}</span>
    </div>
    <div class="cam-tag" id="cam-label"></div>
  </div>

  <div class="hud-tr">
    <div class="left-pill"><b id="pl-togo">0</b><small>m</small></div>
    <button class="round-btn" id="btn-pause" aria-label="Pause">${icon('i-pause')}</button>
  </div>

  <div class="speedo">${FACE}<i id="pl-needle"></i><b id="pl-speed">0</b><small>km/h</small></div>
</div>`;

  /** Multiplayer: the riders' names over their camels. */
  readonly tags = new RiderTags();
  private readonly dots = new Map<HudRunner, HTMLElement>();
  private readonly rows = new Map<HudRunner, HTMLElement>();
  /** What each part shows now. */
  private readonly shown = new Map<string, string | boolean>();
  private riderName: ((r: HudRunner) => string | null) | null = null;
  private distance = 1;
  private camTimer = 0;

  show(visible: boolean) {
    show('hud', visible);
  }

  /** Key hints setting: the key letters on the buttons (S on PACE, W on SPRINT). */
  setHints(visible: boolean) {
    document.documentElement.classList.toggle('no-key-hints', !visible);
  }

  /** The race is under way: the speedometer comes up. */
  racing(on: boolean) {
    $('hud').classList.toggle('racing', on);
  }

  /** Flash the camera's name for a moment when it changes. */
  setCamLabel(text: string) {
    const el = $('cam-label');
    if (el.textContent === text) return;
    el.textContent = text;
    el.classList.add('flash');
    clearTimeout(this.camTimer);
    this.camTimer = window.setTimeout(() => el.classList.remove('flash'), 1600);
  }

  onPause(fn: () => void) {
    $<HTMLButtonElement>('btn-pause').onclick = fn;
  }

  /** On a rider's phone in a room the race can't be paused: the button opens the settings. */
  settingsButton() {
    const b = $('btn-pause');
    b.innerHTML = icon('i-gear');
    b.setAttribute('aria-label', 'Settings');
  }

  /** `riderName` (a multiplayer host): show the broadcast, with these names in the standings. */
  setup(runners: HudRunner[], distance: number, riderName: ((r: HudRunner) => string | null) | null = null) {
    this.distance = distance;
    this.riderName = riderName;
    $('hud').classList.toggle('tv', !!riderName);
    this.buildDots(runners);
    this.buildBoard(riderName ? runners : []);
    $('pl-of').textContent = `/${runners.length}`;
  }

  /** The broadcast's standings carry the camels' names: redraw them in the current language. */
  refresh() {
    for (const [r, row] of this.rows) this.nameRow(r, row);
  }

  /** Move each camel's dot along the course strip, and its line in the broadcast's standings. */
  updateStandings(standings: HudRunner[]) {
    standings.forEach((r, i) => {
      const dot = this.dots.get(r);
      if (!dot) return;
      const f = Math.min(1, Math.max(0, r.dist / this.distance));
      dot.style.transform = `translateX(${f * 100}%)`;
      if (this.riderName ? i === 0 : r.isPlayer) this.fill('co-fill', f);
      const row = this.rows.get(r);
      if (!row) return;
      row.style.setProperty('--i', String(i));
      row.firstElementChild!.textContent = String(i + 1);
      row.classList.toggle('finished', r.finished);
    });
  }

  /** Metres left to the finish: the rider's own, or the leader's in the broadcast. */
  setToGo(remaining: number) {
    this.text('pl-togo', String(Math.max(0, Math.ceil(remaining))));
  }

  /** `sprintFrom`: metres from the start where the stamina begins to last to the line; the course strip is green from there on. */
  updatePlayer(p: HudRunner, place: number, remaining: number, sprintFrom: number) {
    const zone = `translateX(${((sprintFrom / this.distance) * 100).toFixed(1)}%)`;
    if (this.changes('zone', zone)) $('co-sprint').style.transform = zone;
    this.text('pl-pos', String(place));
    this.text('pl-ord', ordinalSuffix(place));
    const e = Math.max(0, p.energy);
    this.fill('pl-energy', e);
    this.mark('low', e < 0.25);
    this.mark('spent', p.spent);
    this.mark('sprint', p.mode === 'sprint' && !p.spent && !p.finished);
    if (this.changes('finished', p.finished)) $('hud').classList.toggle('finished', p.finished);
    this.setToGo(remaining);
    this.setSpeed(p.speed * 3.6);
  }

  /** The rider's speed right now, km/h. */
  private setSpeed(kmh: number) {
    this.text('pl-speed', String(Math.round(kmh)));
    const needle = `rotate(${Math.round(turn(kmh))}deg)`;
    if (this.changes('needle', needle)) $('pl-needle').style.transform = needle;
  }

  /** True the first time a part gets this value. */
  private changes(part: string, value: string | boolean): boolean {
    if (this.shown.get(part) === value) return false;
    this.shown.set(part, value);
    return true;
  }

  private text(id: string, text: string) {
    if (this.changes(id, text)) $(id).textContent = text;
  }

  /** Fill a bar from the left, 0..1. */
  private fill(id: string, f: number) {
    const x = `translateX(${(Math.min(1, f) * 100 - 100).toFixed(1)}%)`;
    if (this.changes(id, x)) $(id).style.transform = x;
  }

  /** The stamina bar flashes as it fills. */
  boost() {
    const pill = $('stamina-pill');
    pill.classList.remove('boost');
    void pill.offsetWidth; // restart the animation
    pill.classList.add('boost');
  }

  /** A state of the stamina bar. */
  private mark(state: string, on: boolean) {
    if (this.changes(state, on)) $('stamina-pill').classList.toggle(state, on);
  }

  private buildBoard(runners: HudRunner[]) {
    const board = $('tv-board');
    board.innerHTML = '';
    this.rows.clear();
    runners.forEach((r, i) => {
      const row = document.createElement('li');
      row.innerHTML = `<b>${i + 1}</b>${badge(r.def)}<span dir="auto"></span>`;
      row.style.setProperty('--i', String(i));
      board.appendChild(row);
      this.rows.set(r, row);
      this.nameRow(r, row);
    });
  }

  private nameRow(r: HudRunner, row: HTMLElement) {
    const rider = this.riderName?.(r);
    row.classList.toggle('ridden', !!rider);
    row.lastElementChild!.textContent = rider ?? camelName(r.def);
  }

  private buildDots(runners: HudRunner[]) {
    const dots = $('pr-dots');
    dots.innerHTML = '';
    this.dots.clear();
    for (const r of runners) {
      const d = document.createElement('span');
      if (r.isPlayer && !this.riderName) {
        d.className = 'me';
        d.innerHTML = `<i class="co-me">${icon('i-camel')}</i>`;
      } else {
        const ridden = this.riderName?.(r) ? ' ridden' : '';
        d.className = ridden;
        d.innerHTML = `<i class="co-dot${ridden}"></i>`;
        d.style.setProperty('--c', r.def.look.cloth);
      }
      dots.appendChild(d);
      this.dots.set(r, d);
    }
  }
}
