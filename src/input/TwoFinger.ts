import { RunRhythm, type Side } from '../pad/RunRhythm';

/** How long one sideways swipe drifts the camel (ms). */
export const DRIFT_MS = 650;

/** What a finger just did: a stroke on the beat, a stroke off it, a tap, or a sideways swipe. */
export type Gesture = 'hit' | 'miss' | 'tap' | 'drift';

/**
 * The two-finger ride on a touch area: swipe down with the left and right finger in turn to run (faster
 * strokes, faster camel), tap to pace, swipe sideways to drift. Used by the phone controller and by the
 * race screen on touch devices.
 */
export class TwoFinger {
  readonly rhythm = new RunRhythm();
  /** Called for every gesture (to light the side that was touched, or to count steps in the practice run). */
  onGesture?: (g: Gesture, side: Side, dir: number) => void;
  private driftDir = 0;
  private driftUntil = 0;

  private readonly touches = new Map<number, { x: number; y: number; t: number; side: Side; done: boolean; dotX: number; dotY: number }>();
  private readonly dots: HTMLElement[] = [];
  private nextDot = 0;

  /** Recycle a small number of dots even on high refresh rate touch screens. */
  private mark(x: number, y: number) {
    const i = this.nextDot++ % 24;
    let dot = this.dots[i];
    if (!dot) {
      dot = this.dots[i] = document.createElement('i');
      dot.style.cssText = 'position:absolute;pointer-events:none;z-index:3;width:12px;height:12px;border-radius:50%;background:#fff6ce;box-shadow:0 0 0 2px #ffbd38,0 1px 7px #70440099;opacity:0';
      this.zone.append(dot);
    }
    const rect = this.zone.getBoundingClientRect();
    dot.style.left = x - rect.left - 6 + 'px';
    dot.style.top = y - rect.top - 6 + 'px';
    dot.getAnimations().forEach(a => a.cancel());
    dot.animate([{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(.3)' }], 360);
  }

  constructor(private readonly zone: HTMLElement) {
    const touches = this.touches;
    window.addEventListener('blur', () => this.reset());
    const sideOf = (x: number): Side => {
      const r = zone.getBoundingClientRect();
      return x < r.left + r.width / 2 ? 'left' : 'right';
    };
    zone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try {
        zone.setPointerCapture(e.pointerId); // keep the stroke even if the finger leaves the area
      } catch {
        /* pointer already gone */
      }
      this.mark(e.clientX, e.clientY);
      touches.set(e.pointerId, { dotX: e.clientX, dotY: e.clientY, x: e.clientX, y: e.clientY, t: performance.now(), side: sideOf(e.clientX), done: false });
    });
    zone.addEventListener('pointermove', (e) => {
      const p = touches.get(e.pointerId);
      if (!p) return;
      if (Math.hypot(e.clientX - p.dotX, e.clientY - p.dotY) >= 14) {
        p.dotX = e.clientX;
        p.dotY = e.clientY;
        this.mark(p.dotX, p.dotY);
      }
      if (p.done) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      if (dy > 26 && dy > Math.abs(dx) * 1.1) {
        p.done = true;
        const ok = this.rhythm.stroke(p.side, performance.now() / 1000);
        this.onGesture?.(ok ? 'hit' : 'miss', p.side, 0);
      } else if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.3) {
        p.done = true;
        this.driftDir = dx > 0 ? 1 : -1;
        this.driftUntil = performance.now() + DRIFT_MS;
        this.onGesture?.('drift', p.side, this.driftDir);
      }
    });
    const end = (e: PointerEvent) => {
      const p = touches.get(e.pointerId);
      touches.delete(e.pointerId);
      if (!p || p.done || e.type === 'pointercancel') return;
      const moved = Math.hypot(e.clientX - p.x, e.clientY - p.y);
      if (moved < 16 && performance.now() - p.t < 350) {
        const ok = this.rhythm.tap(p.side, performance.now() / 1000);
        this.onGesture?.(ok ? 'tap' : 'miss', p.side, 0);
      }
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
  }

  /** -1, 0 or 1 while a sideways swipe is drifting the camel. */
  get steer(): -1 | 0 | 1 {
    return performance.now() < this.driftUntil ? (this.driftDir as -1 | 1) : 0;
  }

  /** Call every frame: a stopped rhythm releases forward motion. */
  update(dt: number) {
    this.rhythm.update(performance.now() / 1000, dt);
  }

  /** Back to idle, no drift (a new race, or the controls switched). */
  reset() {
    this.touches.clear();
    this.rhythm.reset();
    this.driftUntil = 0;
  }

  get element() {
    return this.zone;
  }
}
