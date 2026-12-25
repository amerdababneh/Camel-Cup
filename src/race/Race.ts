import { Group, Scene, Vector3 } from 'three';
import type { Dust } from '../fx/Dust';
import type { CamelLook, CamelView } from '../camel/types';
import { RACE, TRACK, latToX } from '../config';
import { clamp } from '../util/parts';
import { NO_INPUT, type PlayerInput, type RunMode } from '../input/PlayerInput';
import { cruiseEffort, sprintShare, type CamelDef } from './field';
import { BOOST, onBoost, pickBoost } from './boost';

export type { PlayerInput } from '../input/PlayerInput';

/** Sideways speed of a drift, m/s. */
export const DRIFT = 1.3;
const MIN_LAT = 1.0;
const MAX_LAT = TRACK.width - 1.0;

export class Runner {
  dist = 0; // metres from the start line, measured at the nose
  lateral = 0; // metres from the left rail
  targetLateral = 0;
  lateralVel = 0;
  speed = 0; // m/s
  /** Stamina left, 0..1 of this camel's capacity (`def.stamina`). */
  energy = 1;
  effort = 0;
  /** Pace or sprint; null while its rider does nothing. */
  mode: RunMode | null = null;
  /** Out of stamina: sprint is locked until it recovers. */
  spent = false;
  /** Has had its stamina logo this race. */
  boosted = false;
  laneCooldown = 0;
  /** The riding assist is moving the player's camel out from behind a slower one. */
  assisting = false;
  startDelay = 0;
  /** The computer's ride in this race (RACE.computer): metres from home when it sprints, and how fast it goes. */
  kickAt = 400;
  ease = 0;
  tempo = 0;
  paceNoise = 0;
  noiseT = 0;
  finished = false;
  finishTime = 0;
  place = 0;
  /** The camel the cameras and HUD follow (the local player's, or a rider's in multiplayer). */
  isPlayer = false;
  /**
   * Ridden by a person (keys, buttons or a phone) through `input`; otherwise the computer rides it.
   * A phone that drops mid-race hands its camel to the computer at once, and takes it back on return.
   */
  human = false;
  /** The rider's input for this frame (set by the game before `Race.update`). */
  input: PlayerInput = NO_INPUT;
  /** Seconds since the rider last asked for Sprint or Pace. */
  idle = 0;
  yaw = 0;
  dustAcc = 0;
  /** World position of the camel's origin (under the barrel). */
  readonly pos = new Vector3();

  constructor(readonly def: CamelDef, readonly model: CamelView) {}
}

/** Effort at Pace: just under this camel's own cruising speed (a stayer cruises nearer its top speed than a sprinter does). */
export const paceEffort = (d: CamelDef) => cruiseEffort(d) - RACE.paceBelowCruise;

/** The share of its stamina a camel spends for each metre at a steady Pace. */
export const paceUse = (d: CamelDef, distance: number) => {
  const f = paceEffort(d);
  return ((RACE.drain * (f - 0.75) ** 2 - RACE.paceRecovery * 1200) / distance / d.stamina) / (f * d.topSpeed);
};

/** First to last: those home in the order they finished, then by distance run. */
export const rank = <T extends Pick<Runner, 'finished' | 'place' | 'dist'>>(runners: T[]): T[] =>
  [...runners].sort((a, b) => {
    if (a.finished && b.finished) return a.place - b.place;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.dist - a.dist;
  });

export class Race {
  distance: number = RACE.defaultDistance;
  runners: Runner[] = [];
  player!: Runner;
  time = 0;
  started = false;
  /** The practice run: only ridden camels move, and stamina never runs out. */
  practice = false;
  /** This race's stamina logo: the host's pick, on a phone too. */
  boost = pickBoost();
  finishOrder: Runner[] = [];
  onFootfall?: (r: Runner, count: number) => void;
  /** A runner starts sprinting (the owner's car sounds its horn). */
  onSprint?: (r: Runner) => void;
  /** A camel ran out of stamina. */
  onSpent?: (r: Runner) => void;
  /** A camel ran over a stamina logo. */
  onBoost?: (r: Runner) => void;
  onFinish?: (r: Runner) => void;
  private drainK = 0.3;

  /** The camels on the course. */
  private readonly stage = new Group();
  /** Off while the line-up is on screen: nobody sees the camels at the start line, so they are neither posed nor drawn. */
  set visible(v: boolean) {
    this.stage.visible = v;
  }

  constructor(
    scene: Scene,
    private readonly dust: Dust,
    /** Builds a camel visual: the rigged GLB camel, or the procedural fallback. */
    private readonly makeCamel: (look: CamelLook) => CamelView,
  ) {
    scene.add(this.stage);
  }

  /** z of the start line. The finish line is at z = 0. */
  get startZ(): number {
    return -this.distance;
  }

  setDistance(d: number) {
    this.distance = d;
    // stamina drain scales with race length so pacing matters at every distance
    this.drainK = RACE.drain / d;
    this.reset();
  }

  /** New camels at the start. The old ones are off the course at once; call the returned function to free them. */
  setField(defs: CamelDef[], playerIndex: number): () => void {
    const old = this.runners.map((r) => r.model);
    for (const m of old) m.root.removeFromParent();
    this.runners = defs.map((d) => new Runner(d, this.makeCamel(d.look)));
    for (const r of this.runners) this.stage.add(r.model.root);
    this.setPlayer(playerIndex);
    this.reset();
    return () => old.forEach((m) => m.dispose());
  }

  setPlayer(index: number) {
    this.player = this.runners[index];
    for (const r of this.runners) r.isPlayer = r === this.player;
  }

  reset() {
    this.time = 0;
    this.started = false;
    this.finishOrder = [];
    this.boost = pickBoost();
    this.dust.clear();
    this.runners.forEach((r, i) => {
      r.dist = -0.4;
      r.lateral = r.targetLateral = RACE.firstLane + i * RACE.laneWidth;
      r.speed = 0;
      r.energy = 1;
      r.effort = 0;
      r.mode = null;
      r.spent = false;
      r.boosted = false;
      r.finished = false;
      r.finishTime = 0;
      r.place = 0;
      r.laneCooldown = 3;
      r.assisting = false;
      r.yaw = 0;
      r.lateralVel = 0;
      // how well the computer rides is luck, whatever the camel
      const { ease, tempo, timing } = RACE.computer;
      const luck = () => Math.random() * 2 - 1;
      r.ease = ease * Math.random();
      r.tempo = tempo * luck();
      r.kickAt = this.distance * sprintShare(r.def) * (1 + timing * luck());
    });
    for (const r of this.runners) this.placeVisual(r, 0);
  }

  start() {
    this.started = true;
    this.time = 0;
    for (const r of this.runners) r.startDelay = r.human ? 0.15 : 0.05 + Math.random() * 0.4;
  }

  /**
   * The practice run: the player's camel alone in the middle of the track (the rest wait out of sight,
   * well behind the line), only ridden camels move, and stamina never runs out. Off puts the field back.
   */
  setPractice(on: boolean) {
    this.practice = on;
    for (const r of this.runners) r.model.root.visible = !on || r.isPlayer;
    if (!on) return;
    for (const r of this.runners) {
      if (r.isPlayer) r.lateral = r.targetLateral = TRACK.width / 2;
      else r.dist = -80;
      this.placeVisual(r, 0);
    }
  }

  /** Single player: the focus camel is the ridden one and takes `input`; every other camel is the computer's. */
  setSolo(input: PlayerInput) {
    for (const r of this.runners) {
      r.human = r.isPlayer;
      r.input = r.isPlayer ? input : NO_INPUT;
    }
  }

  /** Advance the race. Ridden camels read their own `input` (see `setSolo`, or the multiplayer host). */
  update(dt: number) {
    if (this.started) {
      this.time += dt;
      for (const r of this.runners) {
        if (r.human) this.controlPlayer(r, r.input, dt);
        else if (this.practice) r.effort = 0; // the field waits at the line
        else this.controlAI(r, dt);
      }
      for (const r of this.runners) this.integrate(r, dt);
      if (this.practice) for (const r of this.runners) r.energy = Math.max(r.energy, 0.4);
      this.resolveContacts();
      for (const r of this.runners) this.checkFinish(r);
    }
    this.show(dt);
  }

  /** Put every camel where its runner is, on the move: gait and dust. */
  show(dt: number) {
    for (const r of this.runners) this.placeVisual(r, dt);
  }

  standings(): Runner[] {
    return rank(this.runners);
  }

  allFinished(): boolean {
    return this.runners.every((r) => r.finished);
  }

  // ---------------------------------------------------------------- control

  /** Effort once past the line: canter down, then stop before the end of the run-out. */
  private pullUp(r: Runner) {
    r.effort = r.dist > this.distance + 260 ? 0 : 0.35;
    r.targetLateral = r.lateral;
  }

  private controlPlayer(r: Runner, input: PlayerInput, dt: number) {
    if (r.finished) return this.pullUp(r);
    r.idle = input.mode ? 0 : r.idle + dt;
    // changing from one key, button or finger move to another leaves a moment without either: the camel paces through it
    const mode = input.mode ?? (r.mode && r.idle < RACE.letGo ? 'pace' : null);
    if (!mode) {
      r.mode = null;
      r.effort = 0;
      r.assisting = false;
      r.targetLateral = r.lateral;
      return;
    }
    this.setMode(r, mode === 'sprint' && r.spent ? 'pace' : mode);
    // a sprint ridden at less than full drive (a slow swipe rhythm on the phone) sits between pace and top speed
    const pace = paceEffort(r.def);
    const drive = clamp(input.drive ?? 1, 0, 1);
    r.effort = r.mode === 'sprint' ? pace + (RACE.sprintEffort - pace) * (0.3 + 0.7 * drive) : pace;
    r.laneCooldown -= dt;
    if (input.steer !== 0) {
      r.targetLateral = clamp(r.lateral + input.steer * 0.7, MIN_LAT, MAX_LAT);
      r.assisting = false;
      r.laneCooldown = 1.5; // the rider steered: leave the line alone for a moment
      return;
    }
    if (r.assisting && Math.abs(r.targetLateral - r.lateral) > 0.05) return; // still easing into the gap
    r.assisting = false;
    r.targetLateral = r.lateral; // let go of the steering: hold this line
    if (r.laneCooldown > 0) return;
    // riding assist: boxed in behind a slower camel, ease out into a clear lane like the AI riders do
    const ahead = this.nearestAhead(r, r.lateral, 7);
    if (ahead && ahead.runner.speed < r.def.topSpeed * r.effort - 0.2) r.assisting = this.findGap(r);
  }

  /** Move one lane left or right, whichever is clear (random preference). */
  private findGap(r: Runner): boolean {
    const lw = RACE.laneWidth;
    const sides = Math.random() < 0.5 ? [lw, -lw] : [-lw, lw];
    for (const s of sides) {
      const lat = r.lateral + s;
      if (lat >= MIN_LAT && lat <= MAX_LAT && this.laneClear(r, lat)) {
        r.targetLateral = lat;
        r.laneCooldown = 1.2;
        return true;
      }
    }
    r.laneCooldown = 0.4;
    return false;
  }

  private setMode(r: Runner, mode: RunMode) {
    if (mode === r.mode || (mode === 'sprint' && r.spent)) return;
    r.mode = mode;
    if (mode === 'sprint') {
      r.model.urge();
      this.onSprint?.(r);
    }
  }

  private controlAI(r: Runner, dt: number) {
    if (r.finished) return this.pullUp(r);
    r.noiseT -= dt;
    if (r.noiseT <= 0) {
      r.paceNoise = (Math.random() - 0.5) * 0.024;
      r.noiseT = 2 + Math.random() * 3;
    }
    // the same two speeds and the same stamina as a person has: pace, then sprint for home
    this.setMode(r, this.distance - r.dist < r.kickAt && !r.spent ? 'sprint' : 'pace');
    r.effort = (r.mode === 'sprint' ? RACE.sprintEffort : paceEffort(r.def) + r.tempo + r.paceNoise) - r.ease;

    // lane choice: get out from behind slower camels, otherwise drift back toward their own line
    r.laneCooldown -= dt;
    if (r.laneCooldown > 0) return;
    const ahead = this.nearestAhead(r, r.lateral, 8);
    if (ahead && ahead.runner.speed < r.def.topSpeed * r.effort - 0.15) {
      this.findGap(r);
    } else {
      r.laneCooldown = 1 + Math.random();
    }
  }

  // ---------------------------------------------------------------- physics

  private integrate(r: Runner, dt: number) {
    const d = r.def;
    const cap = r.energy > 0.25 ? 1 : 0.8 + 0.2 * (r.energy / 0.25);
    let target = d.topSpeed * Math.min(r.effort, cap);
    if (this.time < r.startDelay) target = 0;
    const ahead = this.nearestAhead(r, r.lateral, 6);
    if (ahead) {
      const room = ahead.gap - RACE.bodyLength;
      target = Math.min(target, ahead.runner.speed + Math.max(0, room) * 1.2);
    }
    const accel = RACE.accel * (1 - 0.5 * (r.speed / d.topSpeed));
    const delta = target - r.speed;
    const braking = r.finished ? 1.4 : 2.6;
    r.speed += delta > 0 ? Math.min(delta, accel * dt) : Math.max(delta, -braking * dt);
    r.speed = Math.max(0, r.speed);

    // stamina: running close to top speed is expensive; pace wins some back
    const over = Math.max(0, r.speed / d.topSpeed - 0.75);
    let use = (this.drainK * over * over) / d.stamina;
    if (r.mode === 'sprint') use *= RACE.sprintCost;
    else if (!r.finished) use -= (RACE.paceRecovery * this.drainK) / (RACE.drain / 1200) / d.stamina;
    const steady = 1 - paceUse(d, this.distance) * r.dist; // what steady pacing would have left by here
    if (r.mode === 'pace' && !r.finished && r.energy < steady - RACE.recovery.behind) use = Math.min(use, (-RACE.recovery.rate * 1200) / this.distance);
    r.energy = clamp(r.energy - dt * use, 0, 1);
    if (!r.spent && r.energy <= 0) {
      r.spent = true;
      this.onSpent?.(r);
    } else if (r.spent && r.energy >= RACE.spentRecover) r.spent = false;

    const dl = r.targetLateral - r.lateral;
    r.lateralVel = 0;
    if (Math.abs(dl) > 0.01 && r.speed > 1) {
      const dir = Math.sign(dl);
      if (!this.sideBlocked(r, dir)) {
        const step = dir * Math.min(Math.abs(dl), DRIFT * dt);
        r.lateral += step;
        r.lateralVel = step / dt;
      }
    }
    r.lateral = clamp(r.lateral, MIN_LAT, MAX_LAT);
    r.dist += r.speed * dt;

    if (!r.boosted && !this.practice && onBoost(this.boost, r.dist, r.lateral, this.distance)) {
      r.boosted = true;
      r.energy = Math.min(1, r.energy + BOOST.restore);
      if (r.energy >= RACE.spentRecover) r.spent = false;
      this.onBoost?.(r);
    }
  }

  private resolveContacts() {
    const rs = this.runners;
    for (let i = 0; i < rs.length; i++) {
      for (let j = i + 1; j < rs.length; j++) {
        const a = rs[i];
        const b = rs[j];
        if (Math.abs(a.lateral - b.lateral) >= RACE.bodyWidth - 0.1) continue;
        const g = a.dist - b.dist;
        if (Math.abs(g) >= RACE.bodyLength) continue;
        const [front, back] = g >= 0 ? [a, b] : [b, a];
        back.dist = front.dist - RACE.bodyLength;
        back.speed = Math.min(back.speed, front.speed);
      }
    }
  }

  private checkFinish(r: Runner) {
    if (r.finished || r.dist < this.distance) return;
    r.finished = true;
    r.finishTime = this.time - (r.dist - this.distance) / Math.max(0.1, r.speed);
    this.finishOrder.push(r);
    this.finishOrder.sort((a, b) => a.finishTime - b.finishTime);
    this.finishOrder.forEach((x, i) => (x.place = i + 1));
    this.onFinish?.(r);
  }

  private nearestAhead(r: Runner, lat: number, range: number): { runner: Runner; gap: number } | null {
    let best: Runner | null = null;
    let gap = range;
    for (const o of this.runners) {
      if (o === r) continue;
      const g = o.dist - r.dist;
      if (g <= 0 || g >= gap) continue;
      if (Math.abs(o.lateral - lat) >= RACE.bodyWidth) continue;
      best = o;
      gap = g;
    }
    return best ? { runner: best, gap } : null;
  }

  private laneClear(r: Runner, lat: number, behind = 3.5, ahead = 5): boolean {
    for (const o of this.runners) {
      if (o === r) continue;
      const g = o.dist - r.dist;
      if (g > -behind && g < ahead && Math.abs(o.lateral - lat) < RACE.bodyWidth + 0.1) return false;
    }
    return true;
  }

  /** A camel alongside leaves no room to drift that way (−1 left, 1 right). */
  sideBlocked(r: Runner, dir: number): boolean {
    for (const o of this.runners) {
      if (o === r) continue;
      if (Math.abs(o.dist - r.dist) >= RACE.bodyLength + 0.2) continue;
      const dl = (o.lateral - r.lateral) * dir;
      if (dl > 0 && dl < RACE.bodyWidth + 0.05) return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- visuals

  private placeVisual(r: Runner, dt: number) {
    const x = latToX(r.lateral);
    const z = this.startZ + r.dist - r.model.nose;
    r.pos.set(x, 0, z);
    const root = r.model.root;
    root.position.set(x, 0.02, z);
    // moving toward the right rail means moving toward -X
    const yawTarget = r.speed > 0.5 ? Math.atan2(-r.lateralVel, r.speed) : 0;
    r.yaw += (yawTarget - r.yaw) * Math.min(1, dt * 5);
    root.rotation.y = r.yaw;

    const falls = r.model.update(dt, r.speed, this.started ? r.effort : 0);
    if (falls > 0) this.onFootfall?.(r, falls);

    if (r.speed > 3) {
      r.dustAcc += r.speed * 0.9 * dt;
      const fx = Math.sin(r.yaw);
      const fz = Math.cos(r.yaw);
      while (r.dustAcc >= 1) {
        r.dustAcc -= 1;
        const along = (Math.random() - 0.4) * 1.4;
        const side = (Math.random() - 0.5) * 0.6;
        const k = r.speed * (0.05 + Math.random() * 0.1);
        this.dust.emit(
          x + fx * along + fz * side,
          0.15,
          z + fz * along - fx * side,
          -fx * k + (Math.random() - 0.5) * 0.8,
          0.4 + Math.random() * 1.0,
          -fz * k + (Math.random() - 0.5) * 0.8,
          0.45 + Math.random() * 0.45,
          0.9 + Math.random() * 0.9,
        );
      }
    }
  }
}
