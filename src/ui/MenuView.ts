import { RACE } from '../config';
import { lang, tr } from '../i18n/locale';
import { maxSpeedKmh, maxStamina, type CamelDef } from '../race/field';
import { arabicDigits } from '../util/format';
import { $, camelName, icon, segmented, show, styleLabel } from './dom';

export interface MenuHandlers {
  select(i: number): void;
  distance(d: number): void;
  start(): void;
  settings(): void;
  home(): void;
}

const pct = (v: number) => Math.round(Math.min(1, Math.max(0.06, v)) * 100);

/** English shows what the name means; Arabic readers already have it. */
const meaning = (d: CamelDef) => (lang() === 'ar' ? d.name : `“${d.meaning}”`);

/** How to run this camel, from its balance of speed and stamina. */
function advice(d: CamelDef): string {
  const lean = d.ratings.speed - d.ratings.stamina;
  if (lean > 0.25) return 'Fast but tires quickly: pace, then sprint the last third.';
  if (lean < -0.25) return 'Plenty of stamina: start your sprint about halfway.';
  return 'Well balanced: sprint the last 40%.';
}

/** Overall rating out of 5 (half steps): the camel's class (speed and stamina are a trade-off, not a ranking), then the jump off the line. */
export function overall(d: CamelDef): number {
  const r = d.ratings;
  const v = 0.75 * r.class + 0.25 * r.accel;
  return Math.max(1, Math.min(5, Math.round((1.5 + v * 3.5) * 2) / 2));
}

const stars = (v: number) =>
  Array.from({ length: 5 }, (_, k) => `<i class="star ${v >= k + 1 ? 'on' : v >= k + 0.5 ? 'half' : ''}"></i>`).join('');

/**
 * Camel selection before the race: the camels stand in the desert and the camera glides between
 * them; this overlay is the slider around it: arrows (and swipe / ← →), the selected camel's
 * max speed, max stamina and rating, a dot per camel, the distance and the start button.
 */
export class MenuView {
  static readonly template = /* html */ `
<div id="menu" class="menu hidden">
  <div class="lineup-wait" role="status">
    <svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-camel"/></svg>
    <span>Saddling the camels</span>
  </div>
  <header class="menu-top">
    <div class="menu-top-left">
      <button class="round-btn" id="btn-home" aria-label="Home">${icon('i-chev-l')}</button>
    </div>
    <div class="menu-top-right">
      <div class="dist-pill"><span class="dp-label">Distance</span><div class="seg" id="dist"></div></div>
      <button class="round-btn" id="btn-settings" aria-label="Settings">${icon('i-gear')}</button>
    </div>
  </header>

  <div class="select-head">
    <h1>Choose your camel</h1>
    <p class="sh-count" id="sel-count"></p>
  </div>

  <button class="slide-btn prev" id="sel-prev" aria-label="Previous camel">${icon('i-chev-l')}</button>
  <button class="slide-btn next" id="sel-next" aria-label="Next camel">${icon('i-chev-r')}</button>

  <div class="menu-bottom">
    <div class="sel-card" id="feature"></div>
    <div class="sel-foot">
      <div class="sel-dots" id="cards"></div>
      <button class="btn primary race-btn" id="btn-start">${icon('i-flag')}<span id="race-action">Race!</span><bdi id="race-percent"></bdi><i class="race-track" aria-hidden="true"></i></button>
    </div>
  </div>
</div>`;

  private last: { field: CamelDef[]; selected: number; distance: number; on: MenuHandlers } | null = null;
  private swipeBound = false;
  private percent = 0;
  private startQueued = false;

  get queued() { return this.startQueued; }

  setQueued(value: boolean) {
    if (value === this.startQueued) return;
    this.startQueued = value;
    this.paintStart();
  }

  setProgress(fraction: number) {
    const percent = Math.min(100, Math.floor(fraction * 100));
    if (percent <= this.percent) return;
    this.percent = percent;
    if (percent === 100) this.startQueued = false;
    if (!$('menu').classList.contains('hidden')) this.paintStart();
  }

  private paintStart() {
    const button = $('btn-start');
    const loading = this.percent < 100;
    const pct = lang() === 'ar' ? arabicDigits(this.percent) + '٪' : this.percent + '%';
    button.classList.toggle('is-loading', loading);
    button.style.setProperty('--progress', this.percent + '%');
    button.querySelector('use')!.setAttribute('href', this.queued ? '#i-x' : '#i-flag');
    $('race-action').textContent = tr(this.queued ? 'Cancel' : 'Race!');
    $('race-percent').textContent = loading ? pct : '';
    button.title = loading ? tr(this.queued ? 'Cancel automatic start' : 'Start when ready') : '';
  }

  show(field: CamelDef[], selected: number, distance: number, on: MenuHandlers) {
    // remember the choices as they change, so a language switch can redraw the same state
    this.last = { field, selected, distance, on };
    segmented($('dist'), RACE.distances, distance, (d) => (lang() === 'ar' ? `${arabicDigits(d)} م` : `${d} m`), (d) => {
      if (this.last) this.last.distance = d;
      on.distance(d);
    });

    const dots = $('cards');
    dots.innerHTML = '';
    field.forEach((d, i) => {
      const b = document.createElement('button');
      b.className = 'sel-dot';
      b.style.setProperty('--c', d.look.cloth);
      b.setAttribute('aria-label', camelName(d));
      b.textContent = String(d.post);
      b.addEventListener('click', () => this.go(i));
      dots.appendChild(b);
    });
    $<HTMLButtonElement>('sel-prev').onclick = () => this.step(-1);
    $<HTMLButtonElement>('sel-next').onclick = () => this.step(1);
    const start = $<HTMLButtonElement>('btn-start');
    start.onclick = on.start;
    // Native Enter already clicks the button. Don't also trigger the game's shortcut.
    start.onkeydown = e => {
      if (e.code !== 'Enter') return;
      e.stopPropagation();
      if (e.repeat) e.preventDefault();
    };
    this.paintStart();
    $<HTMLButtonElement>('btn-settings').onclick = on.settings;
    $<HTMLButtonElement>('btn-home').onclick = on.home;
    this.bindSwipe();
    this.paint();
    show('menu', true);
  }

  hide() {
    show('menu', false);
    this.setQueued(false);
  }

  /** Next / previous camel (wraps round). */
  step(dir: number) {
    if (!this.last || $('menu').classList.contains('hidden')) return;
    const n = this.last.field.length;
    this.go((this.last.selected + dir + n) % n, dir);
  }

  /** Redraw in the current language if open. */
  refresh() {
    if (!this.last || $('menu').classList.contains('hidden')) return;
    const { field, selected, distance, on } = this.last;
    this.show(field, selected, distance, on);
  }

  private go(i: number, dir = 0) {
    if (!this.last || i === this.last.selected) return;
    this.last.selected = i;
    this.last.on.select(i);
    this.paint(dir || 1);
  }

  /** Swipe left/right anywhere on the empty part of the screen. */
  private bindSwipe() {
    if (this.swipeBound) return;
    this.swipeBound = true;
    const el = $('menu');
    let x0 = 0, y0 = 0, id = -1;
    el.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('button, .seg, .sel-card')) return;
      id = e.pointerId; x0 = e.clientX; y0 = e.clientY;
    });
    el.addEventListener('pointerup', (e) => {
      if (e.pointerId !== id) return;
      id = -1;
      const dx = e.clientX - x0, dy = e.clientY - y0;
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.3) this.step(dx < 0 ? 1 : -1);
    });
    el.addEventListener('pointercancel', () => (id = -1));
  }

  private paint(dir = 0) {
    if (!this.last) return;
    const { field, selected } = this.last;
    const d = field[selected];
    $('cards').querySelectorAll('.sel-dot').forEach((b, k) => b.classList.toggle('on', k === selected));
    $('sel-count').textContent = lang() === 'ar' ? `${arabicDigits(selected + 1)} / ${arabicDigits(field.length)}` : `${selected + 1} / ${field.length}`;
    const bar = (cls: string, ico: string, label: string, value: number, unit: string, rating: number) =>
      `<div class="f-stat ${cls}">${icon(ico)}<div class="f-stat-body"><span class="f-label">${tr(label)}</span><span class="f-value"><b>${lang() === 'ar' ? arabicDigits(value) : value}</b> ${tr(unit)}</span><i class="stat-bar"><i style="width:${pct(rating)}%"></i></i></div></div>`;
    const card = $('feature');
    const r = overall(d);
    card.style.setProperty('--c', d.look.cloth);
    card.style.setProperty('--a', d.look.accent);
    card.innerHTML = `
      <div class="f-head">
        <span class="f-num">${d.post}</span>
        <div class="f-title"><div class="f-name">${camelName(d)}</div><div class="f-meaning">${meaning(d)} · ${styleLabel(d)}</div></div>
        <div class="f-rating"><span class="f-label">${tr('Rating')}</span><span class="stars" aria-label="${r} / 5">${stars(r)}</span></div>
      </div>
      <div class="f-stats">
        ${bar('spd', 'i-gauge', 'Max speed', maxSpeedKmh(d), 'km/h', d.ratings.speed)}
        ${bar('stm', 'i-bolt', 'Max stamina', maxStamina(d), '', d.ratings.stamina)}
      </div>
      <p class="f-advice">${tr(advice(d))}</p>`;
    if (dir) {
      card.classList.remove('slide-l', 'slide-r');
      void card.offsetWidth; // restart the animation
      card.classList.add(dir > 0 ? 'slide-l' : 'slide-r');
    }
  }
}
