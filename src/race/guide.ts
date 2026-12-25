import { RACE } from '../config';
import { paceUse, type Runner } from './Race';

type Ridden = Pick<Runner, 'def' | 'dist' | 'energy' | 'mode' | 'spent' | 'finished'>;

/** A sprint goes further than its first seconds promise: the last quarter of the stamina drains more slowly, as the camel slows. */
const LAST_QUARTER = 1.1;

/** The metres this camel can sprint on what is left of its stamina (the stamina rule of Race). */
const sprintReach = (r: Ridden, distance: number) => ((r.energy * r.def.stamina * distance) / (RACE.drain * 0.25 ** 2 * RACE.sprintCost)) * r.def.topSpeed * LAST_QUARTER;

/** Where to sprint from, at Pace until then, so that the stamina lasts exactly to the line: metres from the start. */
export function sprintFrom(r: Ridden, distance: number): number {
  const spare = distance - r.dist - sprintReach(r, distance);
  if (spare <= 0) return r.dist;
  const perMetre = sprintReach({ ...r, energy: 1 }, distance) * paceUse(r.def, distance); // the sprint lost for each metre at Pace
  return Math.min(distance, r.dist + spare / Math.max(0.1, 1 - perMetre));
}

export type Hint = 'save' | 'early' | 'now';

/** Tells a rider how to spread the stamina over the race: pace first, ease off when the sprint comes too early, and when to go. */
export class StaminaGuide {
  private held = 0;
  private quiet = 0;
  private last = 0;
  private saved = false;
  private called = false;

  /** The hint to show from this frame on, or null. `from`: see `sprintFrom`. */
  check(r: Ridden, distance: number, from: number, dt: number): Hint | null {
    if (r.dist < this.last - 20) this.reset(); // a new race
    this.last = r.dist;
    this.quiet = Math.max(0, this.quiet - dt);
    this.held = r.mode === 'sprint' && !r.spent && !r.finished ? this.held + dt : 0;
    if (r.finished) return null;
    if (!this.called && r.dist > distance * 0.25 && from <= r.dist && !r.spent) {
      this.called = true;
      return 'now';
    }
    if (!this.saved && r.dist > 15) {
      this.saved = true;
      this.quiet = 3;
      return 'save';
    }
    // a touch of sprint is no harm, and on the run-in it is no longer early
    if (this.held < 1.5 || this.quiet > 0 || distance - r.dist < distance * 0.2 || from - r.dist < distance * 0.1) return null;
    this.quiet = 12;
    return 'early';
  }

  private reset() {
    this.held = this.quiet = 0;
    this.saved = this.called = false;
  }
}
