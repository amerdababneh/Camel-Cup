import { RACE } from '../config';
import { lang, tr } from '../i18n/locale';
import { maxSpeedKmh, maxStamina, type CamelDef } from '../race/field';
import type { Controls } from '../settings';
import { arabicDigits } from '../util/format';
import { controlsChoice, drawControls } from './controlsChoice';
import { $, camelName, escapeHtml, icon, segmented, show } from './dom';
import { bindNameField, nameInput } from './nameField';

export interface MenuHandlers {
  select(i: number): void;
  distance?(d: number): void;
  /** The big button: off to the race or, in a room, this camel for the host. */
  start(): void;
  settings(): void;
  /** The arrow in the corner: home, or back to the room's lobby. */
  back(): void;
}

/** The selection for the host of a room who plays too: phones may have taken some of the camels, and the name to ride under and the controls are set here. */
export interface RoomSelection {
  /** Who else rides each camel, by place in the field; null when the host can have it. */
  riders: (string | null)[];
  rename(name: string): void;
  /** The controls in use; null without a touch screen, where there is nothing to choose. */
  controls: Controls | null;
  steer(controls: Controls): void;
}

/** English shows what the name means; Arabic readers already have it. */
const meaning = (d: CamelDef) => (lang() === 'ar' ? d.name : `“${d.meaning}”`);

/** The kinds of camel, from most stamina to most speed, and how to run each. All are as good as the next (see race/field). */
const KINDS = [
  { name: 'Stayer', advice: 'Plenty of stamina: start your sprint about halfway.' },
  { name: 'All-rounder', advice: 'Well balanced: sprint the last 40%.' },
  { name: 'Sprinter', advice: 'Fast but tires quickly: pace, then sprint the last third.' },
];
const kind = (d: CamelDef) => KINDS[Math.min(KINDS.length - 1, Math.floor(d.mix * KINDS.length))];

/**
 * Camel selection before the race: the camels stand in the desert and the camera glides between
 * them; this overlay is the slider around it: arrows (and swipe / ← →), the selected camel's
 * max speed and max stamina, a dot per camel, the distance and the start button.
 * In a room, for a host who plays too, the name and the controls take the place of the distance, and the button takes the camel.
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
      <button class="round-btn" id="btn-home" aria-label="Back">${icon('i-chev-l')}</button>
    </div>
    <div class="menu-top-right">
      <div class="dist-pill"><span class="dp-label">Distance</span><div class="seg" id="dist"></div></div>
      <div class="room-ride">
        <label class="name-pill"><span class="dp-label">Player name</span>${nameInput('sel-name')}</label>
        ${controlsChoice('sel-controls')}
      </div>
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

  private last: { field: CamelDef[]; selected: number; distance: number; on: MenuHandlers; room: RoomSelection | null } | null = null;
  private swipeBound = false;
  private percent = 0;
  private startQueued = false;

  get queued() { return this.startQueued; }

  get isOpen() { return !$('menu').classList.contains('hidden'); }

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
    if (this.isOpen) this.paintStart();
  }

  /** In a room: a phone took a camel, gave one back, or changed its name. */
  setRiders(riders: (string | null)[]) {
    if (!this.last?.room || !this.isOpen) return;
    this.last.room.riders = riders;
    this.paint();
  }

  /** In a room: the controls, picked here or in Settings. */
  setControls(controls: Controls | null) {
    const room = this.last?.room;
    if (!room) return;
    if (room.controls) room.controls = controls;
    $('menu').classList.toggle('steers', !!room.controls);
    if (room.controls) drawControls('sel-controls', room.controls, room.steer);
  }

  /** Enter: the same as the big button. */
  enter() {
    $('btn-start').click();
  }

  /** In a room: the name of whoever else rides the camel on show. */
  private get rider(): string | null {
    const { last } = this;
    return last?.room?.riders[last.selected] ?? null;
  }

  private paintStart() {
    const button = $<HTMLButtonElement>('btn-start');
    const room = this.last?.room;
    const loading = !room && this.percent < 100;
    const pct = lang() === 'ar' ? arabicDigits(this.percent) + '٪' : this.percent + '%';
    button.classList.toggle('is-loading', loading);
    button.style.setProperty('--progress', this.percent + '%');
    button.querySelector('use')!.setAttribute('href', room ? '#i-camel' : this.queued ? '#i-x' : '#i-flag');
    button.disabled = !!this.rider;
    $('race-action').textContent = tr(this.rider ? 'Taken' : room ? 'Select' : this.queued ? 'Cancel' : 'Race!');
    $('race-percent').textContent = loading ? pct : '';
    button.title = loading ? tr(this.queued ? 'Cancel automatic start' : 'Start when ready') : '';
  }

  show(field: CamelDef[], selected: number, distance: number, on: MenuHandlers, room: RoomSelection | null = null) {
    // remember the choices as they change, so a language switch can redraw the same state
    this.last = { field, selected, distance, on, room };
    $('menu').classList.toggle('room', !!room);
    if (room) {
      bindNameField($<HTMLInputElement>('sel-name'), room.rename);
      this.setControls(room.controls);
    }
    $<HTMLInputElement>('sel-name').placeholder = tr('Enter your name');
    segmented($('dist'), RACE.distances, distance, (d) => (lang() === 'ar' ? `${arabicDigits(d)} م` : `${d} m`), (d) => {
      if (this.last) this.last.distance = d;
      on.distance?.(d);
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
    $('btn-start').onclick = on.start;
    // A button reached with Tab takes Enter for itself, so the game's shortcut stays out of it.
    // One that was clicked lets go of the keyboard: Enter goes on to start the race.
    const menu = $('menu');
    menu.onkeydown = (e) => {
      if (e.code !== 'Enter' || !(e.target instanceof HTMLButtonElement)) return;
      e.stopPropagation();
      if (e.repeat) e.preventDefault();
    };
    menu.onclick = (e) => e.detail && (e.target as Element).closest('button')?.blur();
    $<HTMLButtonElement>('btn-settings').onclick = on.settings;
    $<HTMLButtonElement>('btn-home').onclick = on.back;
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
    if (!this.last || !this.isOpen) return;
    const n = this.last.field.length;
    this.go((this.last.selected + dir + n) % n, dir);
  }

  /** Redraw in the current language if open. */
  refresh() {
    if (!this.last || !this.isOpen) return;
    const { field, selected, distance, on, room } = this.last;
    this.show(field, selected, distance, on, room);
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
      if ((e.target as HTMLElement).closest('button, .seg, .sel-card, .room-ride')) return;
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
    const { field, selected, room } = this.last;
    const d = field[selected];
    $('cards').querySelectorAll('.sel-dot').forEach((b, k) => {
      b.classList.toggle('on', k === selected);
      b.classList.toggle('taken', !!room?.riders[k]);
    });
    this.paintStart();
    $('sel-count').textContent = lang() === 'ar' ? `${arabicDigits(selected + 1)} / ${arabicDigits(field.length)}` : `${selected + 1} / ${field.length}`;
    // what one bar gives the other takes: together they are as long for every camel
    const bar = (cls: string, ico: string, label: string, value: number, unit: string, share: number) =>
      `<div class="f-stat ${cls}">${icon(ico)}<div class="f-stat-body"><span class="f-label">${tr(label)}</span><span class="f-value"><b>${lang() === 'ar' ? arabicDigits(value) : value}</b> ${tr(unit)}</span><i class="stat-bar"><i style="width:${Math.round(25 + 75 * share)}%"></i></i></div></div>`;
    const card = $('feature');
    card.style.setProperty('--c', d.look.cloth);
    card.style.setProperty('--a', d.look.accent);
    card.innerHTML = `
      <div class="f-head">
        <span class="f-num">${d.post}</span>
        <div class="f-title"><div class="f-name">${camelName(d)}</div><div class="f-meaning">${meaning(d)} · ${tr(kind(d).name)}</div></div>
      </div>
      <div class="f-stats">
        ${bar('spd', 'i-gauge', 'Max speed', maxSpeedKmh(d), 'km/h', d.mix)}
        ${bar('stm', 'i-bolt', 'Max stamina', maxStamina(d), '', 1 - d.mix)}
      </div>
      <p class="f-advice">${this.rider ? tr('{0} rides this camel.', escapeHtml(this.rider)) : tr(kind(d).advice)}</p>`;
    if (dir) {
      card.classList.remove('slide-l', 'slide-r');
      void card.offsetWidth; // restart the animation
      card.classList.add(dir > 0 ? 'slide-l' : 'slide-r');
    }
  }
}
