import type { RideMode } from '../net/protocol';

/** Tuning for the two-finger run (GDD: swipe to run, tap to pace, faster swipes = faster run). */
export const RHYTHM = {
  /** Gap between strokes for a full-speed sprint (or quicker), seconds. */
  fast: 0.28,
  /** Gap at which the rhythm no longer adds any speed. */
  slow: 0.8,
  /** No stroke for this long: stop requesting motion. */
  stop: 0.9,
  /** A missed beat (the same finger twice) keeps this much of the drive. */
  miss: 0.82,
  /** While the rhythm lags behind its own pace, the drive fades by this much per second. */
  fade: 0.6,
  /** How quickly the measured rhythm follows each new stroke (0..1). */
  follow: 0.45,
} as const;

export type Side = 'left' | 'right';

/**
 * Turns strokes into a riding state. Pure (time is passed in, in seconds) so it can be tested and
 * reused by other running games. Strokes must alternate sides, like two legs; the same side twice
 * is a missed beat and costs a little drive, never a stop.
 */
export class RunRhythm {
  mode: RideMode | null = null;
  /** 0..1, how hard the sprint is ridden. */
  drive = 0;
  private lastAt = -1;
  private lastSide: Side | null = null;
  /** smoothed gap between strokes, seconds */
  private gap = 0;

  /** A swipe-down stroke by the finger on `side`. Returns false for a missed beat. */
  stroke(side: Side, now: number): boolean {
    if (this.mode !== 'sprint') this.reset();
    if (side === this.lastSide && this.lastAt >= 0 && now - this.lastAt < RHYTHM.stop) {
      this.drive *= RHYTHM.miss;
      this.lastAt = now; // still running, just off the beat
      return false;
    }
    const since = this.lastAt >= 0 ? now - this.lastAt : Infinity;
    if (since < RHYTHM.stop) {
      this.gap = this.gap > 0 ? this.gap + (since - this.gap) * RHYTHM.follow : since;
      this.drive = rate(this.gap);
    } else {
      // the first stroke of a run: start at a middling drive until the rhythm is known
      this.gap = 0;
      this.drive = Math.max(this.drive, 0.45);
    }
    this.mode = 'sprint';
    this.lastAt = now;
    this.lastSide = side;
    return true;
  }

  /** A left/right pair starts pace; out of a run the first tap does. The same side twice is a missed beat, never a stop. */
  tap(side: Side, now: number): boolean {
    const running = this.mode === 'sprint';
    if (running || now - this.lastAt >= RHYTHM.stop) this.reset();
    if (running) this.mode = 'pace';
    if (this.lastSide === side) {
      if (this.mode) this.lastAt = now;
      return false;
    }
    if (this.lastSide) this.mode = 'pace';
    this.lastAt = now;
    this.lastSide = side;
    return true;
  }

  reset() {
    this.mode = null;
    this.drive = 0;
    this.lastAt = -1;
    this.lastSide = null;
    this.gap = 0;
  }

  /** Call every frame: an expired rhythm releases motion, a lagging rhythm loses a little drive. */
  update(now: number, dt: number) {
    if (this.lastAt < 0) return;
    const since = now - this.lastAt;
    if (since >= RHYTHM.stop) {
      this.reset();
      return;
    }
    if (this.mode !== 'sprint') return;
    const expected = this.gap > 0 ? this.gap : RHYTHM.slow;
    if (since > expected * 1.5) this.drive = Math.max(0, this.drive - RHYTHM.fade * dt);
  }
}

/** Drive from the gap between strokes: 1 at `fast` or quicker, 0 at `slow` or slower. */
export function rate(gap: number): number {
  return Math.min(1, Math.max(0, (RHYTHM.slow - gap) / (RHYTHM.slow - RHYTHM.fast)));
}
