import { ordinalSuffix } from '../util/format';
import type { Runner } from '../race/Race';
import { $, badge, camelName, icon, show } from './dom';
import { RiderTags } from './RiderTags';

/** What the race screen shows of a camel: a `Runner`, or the bare facts on a phone still loading the 3D race. */
export type HudRunner = Pick<Runner, 'def' | 'dist' | 'energy' | 'mode' | 'spent' | 'finished' | 'isPlayer'>;

/**
 * In-race overlay, kept to the essentials: position top left, stamina and the course strip top centre,
 * metres to go and pause top right. The camera's name flashes up only when it changes. The Pace / Sprint buttons live in TouchControls (touch screens only).
 * A multiplayer host shows the race as a TV broadcast instead: the standings with the riders' names, and the leader's metres to go.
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
      <div class="sp-bar"><i id="pl-energy"></i></div>
    </div>
    <div class="course">
      <div class="co-line"><i id="co-fill"></i></div>
      <div class="co-dots" id="pr-dots"></div>
      <span class="co-flag">${icon('i-flag')}</span>
    </div>
    <div class="cam-tag" id="cam-label"></div>
  </div>

  <div class="hud-tr">
    <div class="left-pill"><b id="pl-togo">0</b><small>m</small></div>
    <button class="round-btn" id="btn-pause" aria-label="Pause">${icon('i-pause')}</button>
  </div>
</div>`;

  /** Multiplayer: the riders' names over their camels. */
  readonly tags = new RiderTags();
  private readonly dots = new Map<HudRunner, HTMLElement>();
  private readonly rows = new Map<HudRunner, HTMLElement>();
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

  /** The race is under way (styling hook). */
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
      dot.style.left = `${f * 100}%`;
      if (this.riderName ? i === 0 : r.isPlayer) $('co-fill').style.width = `${f * 100}%`;
      const row = this.rows.get(r);
      if (!row) return;
      row.style.setProperty('--i', String(i));
      row.firstElementChild!.textContent = String(i + 1);
      row.classList.toggle('home', r.finished);
    });
  }

  /** Metres left to the finish: the rider's own, or the leader's in the broadcast. */
  setToGo(remaining: number) {
    $('pl-togo').textContent = String(Math.max(0, Math.ceil(remaining)));
  }

  updatePlayer(p: HudRunner, place: number, remaining: number) {
    $('pl-pos').textContent = String(place);
    $('pl-ord').textContent = ordinalSuffix(place);
    const e = Math.max(0, p.energy);
    $('pl-energy').style.width = `${e * 100}%`;
    const pill = $('stamina-pill');
    pill.classList.toggle('low', e < 0.25);
    pill.classList.toggle('spent', p.spent);
    pill.classList.toggle('sprint', p.mode === 'sprint' && !p.spent && !p.finished);
    this.setToGo(remaining);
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
        d.className = 'co-me';
        d.innerHTML = icon('i-camel');
      } else {
        d.className = `co-dot${this.riderName?.(r) ? ' ridden' : ''}`;
        d.style.setProperty('--c', r.def.look.cloth);
      }
      dots.appendChild(d);
      this.dots.set(r, d);
    }
  }
}
