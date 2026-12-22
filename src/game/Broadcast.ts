import type { CameraRig, TvMode } from '../camera/CameraRig';
import { SPAN } from '../camera/groupShot';
import { rank, type Race, type Runner } from '../race/Race';

/** One shot of the broadcast: a camera, and the camels it is about. */
export interface Shot {
  mode: TvMode;
  on: Runner[];
}

/** How long each camera stays on, seconds. */
const STAY: Record<TvMode, readonly [number, number]> = {
  riders: [6, 8.5], abreast: [4.5, 6.5], front: [4.5, 6], crane: [4, 5.5], ride: [4, 5.5], rail: [7, 7], line: [9, 9],
};
/** The opening shot, from the off until the field has settled (seconds). */
const OPENING = 8.5;
/** Quicker cutting than this is hard to follow (seconds). */
const SHORTEST = 2.8;
/** Cameras beside and ahead of the camels only come in once these are clear of the start arch (metres run). */
const CLEAR = 30;
/** Metres to go when the long lens looks up the run-in, and when the camera that stays for the finish takes over. */
const RUN_IN = 150;
const FINISH = 75;
/** After the last camel of the finish shot is home, look on for this long (seconds). */
const LINGER = 1.4;
/** Farther away than this a camel is in the picture but too small to count as shown (metres). */
const SMALL = 40;
/** A camel standing still this long is no television: its rider has put the phone down (seconds). */
const IDLE = 6;

/** Camels close together, `first` in front. */
const near = (all: Runner[], first: Runner, metres: number) => all.filter((r) => r.dist <= first.dist && first.dist - r.dist < metres);

/**
 * The multiplayer host's screen as live television: an automatic director that cuts between the cameras. Nobody
 * has to be in every picture: close duels, the front of the race and whoever hasn't been seen for a while decide
 * what comes next. The finish is always covered: the winner first, then every rider home.
 */
export class Broadcast {
  shot: Shot = { mode: 'riders', on: [] };
  private t = 0;
  private stay = 0;
  /** The cameras before this one, latest first. */
  private readonly before: TvMode[] = [];
  /** Seconds since each rider was last properly in the picture, and since each last moved. */
  private readonly unseen = new Map<Runner, number>();
  private readonly still = new Map<Runner, number>();
  private leader: Runner | null = null;
  private leadT = 0;
  /** The camera that stays for the finish line is on. */
  private finishing = false;

  constructor(private readonly rig: CameraRig) {}

  /** The off: fly from the start line's sweep to the riders, without a cut. */
  open(riders: Runner[]) {
    this.before.length = 0;
    this.unseen.clear();
    this.still.clear();
    this.leader = null;
    this.finishing = false;
    this.shot = { mode: 'riders', on: riders };
    this.t = 0;
    this.stay = OPENING;
    this.rig.glideTo('riders');
  }

  update(dt: number, race: Race, riders: Runner[]) {
    this.t += dt;
    for (const r of riders) {
      this.unseen.set(r, this.shows(r) ? 0 : (this.unseen.get(r) ?? 0) + dt);
      this.still.set(r, r.speed > 2 ? 0 : (this.still.get(r) ?? 0) + dt);
    }
    const next = this.next(dt, race, riders);
    if (!next) return;
    this.before.unshift(this.shot.mode);
    this.before.length = Math.min(3, this.before.length);
    this.shot = next;
    this.t = 0;
    const [min, max] = STAY[next.mode];
    this.stay = min + Math.random() * (max - min);
    this.rig.cutTo(next.mode);
  }

  /** The shot to cut to now, or null to stay on this one. */
  private next(dt: number, race: Race, riders: Runner[]): Shot | null {
    const st = race.standings();
    const toGo = race.distance - st[0].dist;
    if (st[0].finished) return this.afterWinner(race, riders);
    if (toGo < RUN_IN) return this.runIn(st, toGo);
    const { mode, on } = this.shot;
    this.leadT = st[0] === this.leader ? this.leadT + dt : 0;
    this.leader = st[0];
    // a new leader nobody can see
    if (this.leadT > 0.6 && this.leadT < 2 && st[1].dist > CLEAR && this.t > SHORTEST && !this.shows(st[0])) return { mode: 'front', on: st.slice(0, 2) };
    const ranBy = mode === 'rail' && on.every((r) => r.pos.z > this.rig.camera.position.z + 9);
    return ranBy || this.t > this.stay ? this.choose(st, riders) : null;
  }

  /** The front of the race comes home: the long lens first, then the camera that stays for the line. */
  private runIn(st: Runner[], toGo: number): Shot | null {
    const front = near(st, st[0], SPAN).slice(0, 5);
    if (toGo < FINISH) {
      if (this.finishing) return null;
      this.finishing = true;
      return { mode: 'riders', on: front };
    }
    return this.shot.mode !== 'line' && this.t > SHORTEST && toGo > FINISH + 32 ? { mode: 'line', on: front } : null;
  }

  /** The winner is home: every rider still out on the course is shown coming in, then the winner and the riders pulling up. */
  private afterWinner(race: Race, riders: Runner[]): Shot | null {
    const { mode, on } = this.shot;
    if (this.t < SHORTEST) return null;
    if (this.finishing && on.some((r) => (r.finished ? race.time - r.finishTime < LINGER : this.riding(r)))) return null;
    this.finishing = false;
    const out = rank(riders.filter((r) => !r.finished && this.riding(r)));
    if (!out.length) {
      const home = race.finishOrder.filter((r) => r.place === 1 || riders.includes(r));
      const at = mode === 'front' ? home.indexOf(on[0]) : -1;
      return at < 0 || (home.length > 1 && this.t > this.stay) ? { mode: 'front', on: [home[(at + 1) % home.length]] } : null;
    }
    if (race.distance - out[0].dist < FINISH) {
      this.finishing = true;
      return { mode: 'riders', on: near(out, out[0], SPAN) };
    }
    return this.t > this.stay || on.every((r) => r.finished) ? this.choose(out, riders) : null;
  }

  /** The best shot there is right now: scored by what happens in it, who has been missed, and what was on before. */
  private choose(st: Runner[], riders: Runner[]): Shot | null {
    let best: Shot | null = null;
    let top = -Infinity;
    const offer = (score: number, mode: TvMode, on: Runner[]) => {
      if (mode === this.shot.mode || (mode !== 'riders' && on.some((r) => r.dist < CLEAR))) return;
      const missed = Math.max(...on.map((r) => this.unseen.get(r) ?? 0));
      const k = this.before.indexOf(mode);
      const value = score + missed / 5 - (k < 0 ? 0 : 1.5 - k * 0.4) + Math.random();
      if (value <= top) return;
      top = value;
      best = { mode, on };
    };
    const ridden = st.filter((r) => riders.includes(r) && this.riding(r));
    const cast = ridden.length ? ridden : st.slice(0, 3);
    const front = near(st, st[0], 12).slice(0, 4);
    const known = front.some((r) => cast.includes(r)) ? 0.8 : 0;
    offer(1.8 + known, 'front', front);
    offer(1.6 + known, 'abreast', front);
    for (const r of cast) {
      const group = near(cast, r, SPAN);
      const more = group.length - 1;
      offer(more ? 2.4 + more * 0.3 : 1.4, 'riders', group);
      offer(more ? 1.6 + more * 0.2 : 1, 'crane', group);
      offer(2.2, 'rail', near(cast, r, 8));
      const gap = (o: Runner) => Math.abs(o.dist - r.dist);
      const rival = st.filter((o) => o !== r && gap(o) < 4).sort((a, b) => gap(a) - gap(b))[0];
      if (rival) {
        const heat = 1 - gap(rival) / 4 + (cast.includes(rival) ? 1 : 0);
        offer(2.1 + heat, 'abreast', [r, rival]);
        offer(1.9 + heat, 'front', [r, rival]);
      } else offer(1.8, 'front', [r]);
      if (this.shoulderFree(r, st)) offer(st.some((o) => o.dist > r.dist + 2 && o.dist < r.dist + 25) ? 2.2 : 1.2, 'ride', [r]);
    }
    return best;
  }

  private riding(r: Runner): boolean {
    return (this.still.get(r) ?? 0) < IDLE;
  }

  /** No other camel runs where the camera over this rider's shoulder would be. */
  private shoulderFree(r: Runner, all: Runner[]): boolean {
    return !all.some((o) => o !== r && o.dist < r.dist - 1 && o.dist > r.dist - 11 && Math.abs(o.lateral - r.lateral + 1.7) < 2.8);
  }

  /** The rider is in the picture, and near enough to be recognised. */
  private shows(r: Runner): boolean {
    return !this.rig.toScreen(r.pos, 1.6).off && this.rig.camera.position.distanceTo(r.pos) < SMALL;
  }
}
