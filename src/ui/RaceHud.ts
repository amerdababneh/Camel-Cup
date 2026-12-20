import { ordinalSuffix } from '../util/format';
import type { Runner } from '../race/Race';
import { $, icon, show } from './dom';

/**
 * In-race overlay, kept to the essentials: position top left, stamina and the course strip top centre,
 * metres to go and pause top right. The camera's name flashes up only when it changes. The Pace / Sprint buttons live in TouchControls (touch screens only).
 */
export class RaceHud {
  static readonly template = /* html */ `
<div id="hud" class="hud hidden">
  <div class="hud-tl">
    <div class="pos-card"><b id="pl-pos">–</b><sup id="pl-ord"></sup><span id="pl-of"></span></div>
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

  private readonly dots = new Map<Runner, HTMLElement>();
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

  setup(runners: Runner[], distance: number) {
    this.distance = distance;
    this.buildDots(runners);
    $('pl-of').textContent = `/${runners.length}`;
  }

  /** Nothing in the race overlay is built from translated data any more. */
  refresh() {}

  /** Move each camel's dot along the course strip. */
  updateStandings(standings: Runner[]) {
    for (const r of standings) {
      const dot = this.dots.get(r);
      if (!dot) continue;
      const f = Math.min(1, Math.max(0, r.dist / this.distance));
      dot.style.left = `${f * 100}%`;
      if (r.isPlayer) $('co-fill').style.width = `${f * 100}%`;
    }
  }

  updatePlayer(p: Runner, place: number, remaining: number) {
    $('pl-pos').textContent = String(place);
    $('pl-ord').textContent = ordinalSuffix(place);
    const e = Math.max(0, p.energy);
    $('pl-energy').style.width = `${e * 100}%`;
    const pill = $('stamina-pill');
    pill.classList.toggle('low', e < 0.25);
    pill.classList.toggle('spent', p.spent);
    pill.classList.toggle('sprint', p.mode === 'sprint' && !p.spent && !p.finished);
    $('pl-togo').textContent = String(Math.max(0, Math.ceil(remaining)));
  }

  private buildDots(runners: Runner[]) {
    const dots = $('pr-dots');
    dots.innerHTML = '';
    this.dots.clear();
    for (const r of runners) {
      const d = document.createElement('span');
      if (r.isPlayer) {
        d.className = 'co-me';
        d.innerHTML = icon('i-camel');
      } else {
        d.className = 'co-dot';
        d.style.setProperty('--c', r.def.look.cloth);
      }
      dots.appendChild(d);
      this.dots.set(r, d);
    }
  }
}
