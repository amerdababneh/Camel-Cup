import { MathUtils, Vector3 } from 'three';
import type { Runner } from '../race/Race';
import { smoothstep } from '../util/parts';

/** How a moving shot of a group of camels is taken, always from the stands' side of the track. Angles in radians. */
export interface View {
  /** Between the view and the running direction: 0 is straight behind the camels, π head-on. */
  yaw: number;
  /** What that angle becomes by the finish line, for the view that stays there while the camels come in. */
  line?: number;
  /** How fast the camera swings round them, per second. */
  swing: number;
  /** How far it looks down. */
  pitch: number;
  /** Vertical field of view, degrees. */
  fov: number;
  /** Never closer to a camel than this (metres). */
  near: number;
}

export const VIEWS = {
  /** Close beside and behind the camels; at the finish nearly side-on, to see who is ahead. */
  riders: { yaw: 0.82, line: 1.4, swing: 0, pitch: 0.3, fov: 42, near: 13 },
  /** Side-on, through a longer lens. */
  abreast: { yaw: 1.42, swing: 0.03, pitch: 0.2, fov: 27, near: 17 },
  /** Ahead of the camels, looking back at them. */
  front: { yaw: 2.75, swing: -0.045, pitch: 0.17, fov: 25, near: 15 },
  /** High behind them, the course ahead. */
  crane: { yaw: 0.35, swing: 0.07, pitch: 0.5, fov: 44, near: 18 },
} satisfies Record<string, View>;

/** Camels up to this far behind the front one are all in the picture (metres); those falling farther back slip out of it, so the others stay close. */
export const SPAN = 15;
/** At the off the camera waits this far past the start arch for the camels to come by: from behind it, a pillar hides them. */
const PAST_START = 11;
/** How far round to the front of the camels it may swing for that. */
const FRONT = 2.5;
/** This much of the run-in stays in the picture at the finish, which keeps the arch's near pillar to one side. */
const RUN_IN = 16;
/** Nose and tail, hooves and name tag: the points of each camel that have to be in the picture, as [along, height]. */
const POINTS = [[2.4, 0], [2.4, 4.4], [-1.8, 0], [-1.8, 4.4]] as const;

/** At the finish the picture follows the camels over the line, then eases to a stop there while the rest come in. */
const hold = (z: number) => (z < 12 ? z - Math.max(0, z + 8) ** 2 / 40 : 2);

const fwd = new Vector3();
const right = new Vector3();
const up = new Vector3();
const p = new Vector3();

/**
 * A moving shot that stands as close to a group of camels as still fits them all, their riders' names included.
 * `t` is how long it has been on; `keep` stays in the picture however far behind it is. Writes the anchor (at the
 * front camel) and the camera's position and aim relative to it.
 */
export function groupShot(view: View, t: number, group: readonly Runner[], startZ: number, aspect: number, anchor: Vector3, pos: Vector3, look: Vector3, keep?: Runner) {
  const lead = group.reduce((a, b) => (b.pos.z > a.pos.z ? b : a));
  const along = view.line === undefined ? (z: number) => z : hold;
  const front = along(lead.pos.z);
  anchor.set(0, 0, front);
  // a narrow screen shows less of the track, rather than all of it from farther away
  const narrow = Math.min(1, aspect / (16 / 9));
  const span = SPAN * narrow;
  const runIn = -RUN_IN * narrow;
  // the edges of the picture as slopes from its centre, less a margin. The camels run towards the left edge:
  // they get more room there, where the standings are
  const slope = Math.tan(MathUtils.degToRad(view.fov / 2));
  const sideL = slope * aspect * 0.64;
  const sideR = slope * aspect * 0.9;
  const top = slope * 0.62;
  const bottom = slope * 0.88;
  const { pitch, near: nearest } = view;

  /** Stand as close as fits everyone, looking at `yaw` to the running direction. */
  const stand = (yaw: number) => {
    fwd.set(-Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    right.set(-Math.cos(yaw), 0, -Math.sin(yaw));
    up.crossVectors(right, fwd);
    // for each edge, the point that pushes hardest against it
    let l = Infinity;
    let r = -Infinity;
    let lo = Infinity;
    let hi = -Infinity;
    let near = Infinity;
    const fit = (x: number, z: number) => {
      for (const [ahead, height] of POINTS) {
        p.set(x, height, z + ahead);
        const depth = p.dot(fwd);
        const h = p.dot(right);
        const v = p.dot(up);
        l = Math.min(l, h + depth * sideL);
        r = Math.max(r, h - depth * sideR);
        lo = Math.min(lo, v + depth * bottom);
        hi = Math.max(hi, v - depth * top);
        near = Math.min(near, depth);
      }
    };
    for (const run of group) {
      const lag = front - along(run.pos.z);
      const gone = run === keep ? 0 : smoothstep(span, span * 3, lag); // left behind: the picture closes in on the others
      fit(MathUtils.lerp(run.pos.x, lead.pos.x, gone), -lag * (1 - gone));
    }
    if (view.line !== undefined && front > runIn) fit(lead.pos.x * (1 - smoothstep(runIn, 0, front)), runIn - front);
    const dist = Math.max((r - l) / (sideL + sideR), (hi - lo) / (top + bottom), nearest - near);
    look.copy(right).multiplyScalar((l + r + dist * (sideL - sideR)) / 2).addScaledVector(up, (lo + hi + dist * (bottom - top)) / 2);
    pos.copy(look).addScaledVector(fwd, -dist);
  };

  let yaw = view.yaw + view.swing * t;
  if (view.line !== undefined) yaw = MathUtils.lerp(yaw, view.line, smoothstep(-50, -5, lead.pos.z));
  stand(yaw);
  const min = startZ + PAST_START - front;
  if (pos.z < min) {
    // swing round to the front of the field, only as far as it takes to stand past the start arch
    let max: number = FRONT;
    for (let i = 0; i < 12; i++) {
      const mid = (yaw + max) / 2;
      stand(mid);
      if (pos.z < min) yaw = mid;
      else max = mid;
    }
  }
}
