import { BackButton } from '../input/BackButton';
import { codeOf, isOk } from '../input/keys';
import { isTV } from '../util/device';
import { $ } from './dom';
import type { Hud } from './Hud';

/** A screen or a panel with buttons in it. */
interface Screen {
  id: string;
  /** Where the focus starts: the first of these that can be pressed, the best one first. */
  first: string[];
  /** What Back does here: the first of these buttons that can be pressed. */
  back?: string[] | (() => void);
}

const ASK: Screen = { id: 'ask', first: ['#ask-no'], back: ['#ask-no'] };
const SETTINGS: Screen = { id: 'settings', first: ['#set-grid :is(input, button)'], back: ['#set-close'] };

/** Everything that can be open on the race screen, what lies on top first. */
export const hostScreens = (hud: Hud): Screen[] => [
  { id: 'loader', first: ['#ld-back'], back: ['#ld-back'] },
  ASK,
  SETTINGS,
  { id: 'pause', first: ['.primary'], back: ['.primary'] },
  { id: 'results', first: ['#btn-again'], back: () => hud.results.back() },
  { id: 'menu', first: ['#btn-start'], back: ['#btn-home'] },
  { id: 'lobby', first: ['#lobby-start', '#lobby-dist .selected'], back: ['#lobby-back'] },
  { id: 'home-multi', first: ['#btn-role-host'], back: ['#btn-multi-back'] },
  { id: 'home', first: [isTV() ? '#btn-multi' : '#btn-play'] },
];

/** The same for the rider's page, where "Player" leads: made for phones, but not a dead end on a TV. */
export const RIDER_SCREENS: Screen[] = [
  ASK,
  SETTINGS,
  { id: 'results', first: ['#btn-res-home'], back: ['#btn-res-home'] },
  { id: 'pad', first: ['#pad-code', '.pad-camel.mine', '.pad-camel'], back: ['#pad-back', '#pad-settings'] },
];

/** Where the focus is or was: the control and its place on the screen, in case it is gone. */
interface Spot {
  el: HTMLElement;
  box: DOMRect;
  /** The player went there; else the screen chose it. */
  moved: boolean;
}

/** Across and down. */
type Way = readonly [number, number];
const WAYS: Record<string, Way> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** After this long without a press the player is waiting: the focus may move on to what they are waiting for (ms). */
const WAITING = 2500;

const isOpen = ({ id }: Screen) => !$(id).classList.contains('hidden');
const isText = (el: unknown) => el instanceof HTMLInputElement && el.type !== 'checkbox';
/** By the property, not the attribute: a TV of 2023 doesn't know `inert`, and keeps what the game sets all the same. */
const isInert = (el: HTMLElement | null): boolean => !!el && (el.inert || isInert(el.parentElement));
const canPress = (el: HTMLElement) => !(el as HTMLButtonElement).disabled && el.getClientRects().length > 0 && !isInert(el);
/** A switch takes up its whole line. */
const boxOf = (el: HTMLElement) => ((el instanceof HTMLInputElement && el.closest('label')) || el).getBoundingClientRect();

/** How far `to` is, going one way from `from`: the gap between the two, and three times what it lies off to the side. Infinity when it isn't that way. */
function distance(from: DOMRect, to: DOMRect, [x, y]: Way): number {
  const along = (b: DOMRect) => (x ? [b.left, b.right] : [b.top, b.bottom]);
  const across = (b: DOMRect) => (x ? [b.top, b.bottom] : [b.left, b.right]);
  const [f0, f1] = along(from), [t0, t1] = along(to);
  const [fa, fb] = across(from), [ta, tb] = across(to);
  const ahead = x + y > 0 ? (t0 + t1) / 2 - f1 : f0 - (t0 + t1) / 2; // its middle is past this one's edge
  if (ahead <= 0) return Infinity;
  const gap = Math.max(0, x + y > 0 ? t0 - f1 : f0 - t1);
  const aside = Math.max(0, ta - fb, fa - tb);
  return gap + aside * 3 + Math.abs(ta + tb - fa - fb) / 20; // of two just as far, the one more in line
}

/**
 * The screens around a ride with a TV's remote, or the arrow keys: the arrows move the focus to the nearest button that way
 * and OK presses it. It stays in the panel on top, goes back to where it was when that closes, and is never lost when a
 * button goes, is switched off or is drawn anew. On a TV it is always on, and Back works too (see BackButton); elsewhere
 * the first arrow turns it on, and until then the keys do what they always did. During a ride every key is the game's.
 */
export class Remote {
  private readonly tv = isTV();
  /** The control in focus is lit, and Enter presses it. */
  private on = false;
  /** The one on top; null during a ride. */
  private screen: Screen | null = null;
  private spot: Spot | null = null;
  /** Where the focus was on the screens underneath. */
  private readonly under = new Map<Screen, Spot>();
  /** Which of the screen's first choices could be pressed when last looked at. */
  private choice = -1;
  private pressedAt = 0;
  /** Keys pressed on these screens and still down: one held since the race doesn't count here. */
  private readonly held = new Set<string>();

  constructor(private readonly screens: Screen[]) {
    this.use(false);
    const watch = new MutationObserver(this.check);
    for (const { id } of screens) watch.observe($(id), { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'disabled', 'hidden', 'inert'] });
    addEventListener('keydown', this.onKey, true);
    addEventListener('keyup', (e) => this.held.delete(codeOf(e)), true);
    addEventListener('pointerdown', () => this.use(false), true);
    addEventListener('focusin', this.onFocus);
    addEventListener('focusout', () => setTimeout(this.check));
    if (this.tv) new BackButton(() => this.back());
  }

  private use(on: boolean) {
    this.on = on || this.tv;
    document.body.classList.toggle('remote', this.on);
  }

  /** Back closes the panel on top or goes back one screen; during a ride it opens the pause menu. The home screen is the first: it stays. */
  private back() {
    this.check();
    const { screen } = this;
    if (!screen) return $('btn-pause').click();
    if (typeof screen.back === 'function') return screen.back();
    screen.back?.map((s) => this.find(s)).find((el) => el)?.click();
  }

  // ------------------------------------------------------------ keys

  private readonly onKey = (e: KeyboardEvent) => {
    this.check();
    const { screen, held } = this;
    if (!screen || e.ctrlKey || e.altKey || e.metaKey) return;
    const code = codeOf(e);
    const way = WAYS[e.key] ?? WAYS[code];
    const typing = isText(e.target);
    const old = e.repeat && !held.has(code); // held down since before this screen
    held.add(code);
    if (way) {
      if (old || (way[0] && (typing || this.picksCamel))) return;
      this.move(way);
    } else if (!this.on || typing) return;
    else if (isOk(e)) {
      if (!e.repeat) this.current?.click();
    } else if (code === 'Space' && this.current) {
      if (!old) return e.stopPropagation(); // the browser presses the button; the game must not take it for its own key
    } else return;
    this.pressedAt = performance.now();
    e.preventDefault();
    e.stopPropagation();
  };

  /** On the camel selection ← and → change the camel (see Game.selectionKeys), but not up in the top bar. */
  private get picksCamel() {
    return this.screen?.id === 'menu' && (!this.current || this.current.id === 'btn-start');
  }

  private move(way: Way) {
    const { current, on } = this;
    if (!on) this.use(true);
    if (!current && !on) return this.settle(); // the first press only shows where the focus is
    const from = current ? boxOf(current) : this.spot?.box ?? $(this.screen!.id).querySelector(this.screen!.first[0])!.getBoundingClientRect();
    let [best, least] = [null as HTMLElement | null, Infinity];
    for (const el of this.controls) {
      const far = el === current ? Infinity : distance(from, boxOf(el), way);
      if (far < least) [best, least] = [el, far];
    }
    if (best) this.focus(best, true);
    else if (current && this.screen!.id === 'menu' && way[1] > 0) {
      // down to the camels while the one on show is taken: its button can't have the focus, but ← and → go on to the next
      const el = $('btn-start');
      this.spot = { el, box: boxOf(el), moved: true };
      current.blur();
    }
  }

  // ------------------------------------------------------------ focus

  /** What can be pressed on the screen on top. The selection's arrows and dots do what ← and → do. */
  private get controls(): HTMLElement[] {
    const { id } = this.screen!;
    const all = $(id).querySelectorAll<HTMLElement>(id === 'menu' ? '.menu-top :is(button, input), #btn-start' : 'button, input');
    return [...all].filter(canPress);
  }

  private find(selector: string) {
    return [...$(this.screen!.id).querySelectorAll<HTMLElement>(selector)].find(canPress);
  }

  /** The control in focus. */
  private get current(): HTMLElement | null {
    const el = document.activeElement as HTMLElement | null;
    return el && this.screen && $(this.screen.id).contains(el) && this.controls.includes(el) ? el : null;
  }

  private focus(el: HTMLElement, moved: boolean) {
    this.spot = { el, box: boxOf(el), moved };
    el.focus();
  }

  private readonly onFocus = (e: FocusEvent) => {
    this.check();
    const el = e.target as HTMLElement;
    if (this.current === el && this.spot?.el !== el) this.spot = { el, box: boxOf(el), moved: true }; // clicked, or reached with Tab
  };

  /** Something changed on the screens, or the focus went. */
  private readonly check = () => {
    const screen = this.screens.find(isOpen) ?? null;
    if (screen !== this.screen) this.enter(screen);
    else if (screen) this.keep(screen);
  };

  private enter(screen: Screen | null) {
    const { screens, under, screen: from, spot } = this;
    this.screen = screen;
    this.spot = null;
    this.held.clear();
    if (!screen) {
      under.clear();
      if (!this.tv) this.use(false); // the arrows are for riding again
      return;
    }
    const height = screens.indexOf(screen);
    if (from && spot && height < screens.indexOf(from)) under.set(from, spot);
    else this.spot = under.get(screen) ?? null; // the panel over it has closed
    for (const s of under.keys()) if (screens.indexOf(s) <= height) under.delete(s);
    this.choice = screen.first.findIndex((s) => this.find(s));
    if (this.on) this.settle();
  }

  private keep(screen: Screen) {
    const { choice } = this;
    this.choice = screen.first.findIndex((s) => this.find(s));
    if (!this.on) return;
    const waiting = !this.spot?.moved || performance.now() - this.pressedAt > WAITING;
    // a better place to be than there was: Start race, now that somebody has joined
    if (this.choice >= 0 && (choice < 0 || this.choice < choice) && waiting) this.focus(this.find(screen.first[this.choice])!, false);
    else if (!this.current) this.settle();
  }

  /** The focus where it was, or as near to that as can be; on a new screen, on its first choice. */
  private settle() {
    const { spot, screen, choice } = this;
    if (spot && spot.el.isConnected && this.controls.includes(spot.el)) return this.focus(spot.el, spot.moved);
    if (spot?.el.id === 'btn-start') return; // this camel is taken: the arrows go on to the next one
    if (spot?.moved) {
      const middle = (b: DOMRect) => [b.left + b.width / 2, b.top + b.height / 2];
      const [x, y] = middle(spot.box);
      const off = (el: HTMLElement) => Math.hypot(middle(boxOf(el))[0] - x, middle(boxOf(el))[1] - y);
      const [near] = this.controls.sort((a, b) => off(a) - off(b));
      if (near) return this.focus(near, true);
    }
    if (choice >= 0) this.focus(this.find(screen!.first[choice])!, false);
  }
}
