import type { PlayerInput } from '../input/PlayerInput';
import { unpackCamel, type CamelNow, type RaceMsg, type RacePhase } from '../net/protocol';
import { DRIFT, type Race } from '../race/Race';
import { clamp } from '../util/parts';

/** Without news from the host the camels run on at the speed they had for this long (seconds), then slow to a stop. */
const RUN_ON = 1.5;
/** A camel farther than this from where the host has it goes straight there: the phone was away (metres). */
const JUMP = 6;
/** How quickly a camel closes in on where the host has it, per second. */
const EASE = 6;

/**
 * The race on a rider's phone. The host runs it and says 20 times a second where every camel is; in between, each
 * camel here runs on at its last known speed and eases onto the host's line, so uneven delivery never shows. The
 * rider's own camel also answers its steering at once instead of waiting for the host.
 */
export class RaceFollower {
  private msg: RaceMsg | null = null;
  private camels: CamelNow[] = [];
  /** This phone's clock minus the host's, by the quickest delivery so far (ms). */
  private offset = Infinity;
  /** The next update puts the camels straight in place, without the horns and banners of what was missed. */
  private fresh = true;

  /** A new race. */
  reset() {
    this.msg = null;
    this.fresh = true;
  }

  receive(m: RaceMsg, now = performance.now()) {
    const delay = now - m.at;
    // the quickest delivery is the measure of a late one; it may creep up in case the network got slower,
    // and starts over when the host's page (and so its clock) was reloaded
    this.offset = delay - this.offset > 1000 ? delay : Math.min(delay, this.offset + 0.1);
    this.msg = m;
    this.camels = m.camels.map(unpackCamel);
  }

  get phase(): RacePhase | null {
    return this.msg?.phase ?? null;
  }

  /** Seconds into the phase. */
  get phaseT(): number {
    return this.msg ? this.msg.phaseT + this.age() : 0;
  }

  /** The race clock when the host sent its last message, seconds. */
  get raceT(): number {
    return this.msg?.time ?? 0;
  }

  /** How fast the host's clock is running: 0 while the race is paused there. */
  get rate(): number {
    return this.msg?.rate ?? 1;
  }

  /** Race time passed on the host since it sent the last message, seconds. */
  private age(now = performance.now()): number {
    const m = this.msg;
    return m ? clamp((now - this.offset - m.at) / 1000, 0, RUN_ON) * m.rate : 0;
  }

  /** Move the race on by `dt` seconds, in step with the host. */
  update(race: Race, dt: number, input: PlayerInput) {
    const m = this.msg;
    if (!m) return race.show(dt);
    const { fresh } = this;
    const age = this.age();
    const lost = age >= RUN_ON;
    const k = fresh ? 1 : 1 - Math.exp(-EASE * dt);
    race.started = m.phase === 'running';
    race.time = race.started ? m.time + age : 0;
    race.runners.forEach((r, i) => {
      const c = this.camels[i];
      if (!c) return;
      if (lost) r.speed *= Math.exp(-1.5 * dt);
      else r.speed += (c.speed - r.speed) * k;
      const run = r.dist + r.speed * dt;
      const off = lost ? 0 : c.dist + c.speed * age - run;
      r.dist = Math.abs(off) > JUMP || fresh ? run + off : Math.max(r.dist, run + off * k);

      const lateral = r.lateral;
      const drift = r === race.player && c.human && !c.finished && r.speed > 1 ? input.steer : 0;
      if (drift && !race.sideBlocked(r, drift)) r.lateral += drift * DRIFT * dt;
      r.lateral += (c.lateral - r.lateral) * k;
      r.lateralVel = dt > 0 && !fresh ? (r.lateral - lateral) / dt : 0;

      if (c.boosted && !r.boosted && !fresh) race.onBoost?.(r);
      r.boosted = c.boosted;
      r.energy += (c.energy - r.energy) * k;
      r.effort = c.effort;
      r.human = c.human;
      r.place = c.place;
      const kick = c.mode === 'sprint' && r.mode !== 'sprint';
      const spent = c.spent && !r.spent;
      const finished = c.finished && !r.finished;
      r.mode = c.mode;
      r.spent = c.spent;
      if (finished) {
        r.finished = true;
        r.finishTime = c.finishTime;
        race.finishOrder.push(r);
        race.finishOrder.sort((a, b) => a.finishTime - b.finishTime);
      }
      if (fresh) return;
      if (kick) {
        r.model.urge();
        race.onSprint?.(r);
      }
      if (spent) race.onSpent?.(r);
      if (finished) race.onFinish?.(r);
    });
    this.fresh = false;
    race.show(dt);
  }
}
