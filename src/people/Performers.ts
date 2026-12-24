import { Euler, Group, MathUtils, Matrix4, Quaternion, type Sphere, Vector3, type Bone, type Mesh, type MeshStandardMaterial, type Object3D } from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { axisInParent, findNode, findSkinnedMesh } from '../assets/skinning';
import { finish, pictureMaterial } from '../util/painted';
import type { PersonAsset } from './PeopleAsset';

export type PerformerRole = 'line' | 'solo';

export interface PerformerSpot {
  x: number;
  z: number;
  /** Facing; 0 looks along +Z. */
  yaw: number;
  /** Line dancers: which line (the two lines answer each other). Soloists: whose toss comes first. */
  row: number;
  role?: PerformerRole;
}

const TAU = Math.PI * 2;
const AX = new Vector3(1, 0, 0);
const AY = new Vector3(0, 1, 0);
const AZ = new Vector3(0, 0, 1);

/** Directions in the dancer's own frame: it faces +Z, its left is +X. */
const dir = (x: number, y: number, z: number) => new Vector3(x, y, z).normalize();
interface ArmDirs {
  up: Vector3;
  fore: Vector3;
}
// line dancers: the rifle (right) arm
const CARRY: ArmDirs = { up: dir(-0.16, -0.92, 0.36), fore: dir(-0.04, 0.12, 1) }; // fist at the belly, rifle upright
const BOB: ArmDirs = { up: dir(-0.18, -0.85, 0.48), fore: dir(-0.05, 0.62, 0.78) }; // lifted on the beat
const RAISE: ArmDirs = { up: dir(-0.32, 0.92, 0.2), fore: dir(-0.2, 0.97, 0.12) }; // thrust overhead
// line dancers: the free (left) arm
const HANG: ArmDirs = { up: dir(0.18, -1, 0.03), fore: dir(0.07, -1, 0.22) };
const OPEN: ArmDirs = { up: dir(0.5, -0.8, 0.25), fore: dir(0.32, -0.45, 0.8) };
// soloists
const TWIRL: ArmDirs = { up: dir(-0.28, -0.55, 0.8), fore: dir(-0.04, 0.3, 0.95) }; // fist in front of the chest
const LOAD: ArmDirs = { up: dir(-0.3, -0.9, 0.3), fore: dir(-0.05, -0.25, 1) }; // dipped before the throw
const FLICK: ArmDirs = { up: dir(-0.25, -0.2, 0.95), fore: dir(-0.05, 0.85, 0.5) }; // follow-through
const SPREAD_R: ArmDirs = { up: dir(-0.85, -0.3, 0.3), fore: dir(-0.7, 0.05, 0.6) }; // arms open for the turn
const SPREAD_L: ArmDirs = { up: dir(0.85, -0.3, 0.3), fore: dir(0.7, 0.05, 0.6) };
const BALANCE_L: ArmDirs = { up: dir(0.8, -0.4, 0.3), fore: dir(0.62, -0.05, 0.6) };

/** Rifle attitudes in the dancer's frame. Identity: muzzle up, trigger side toward the body's centre line, flat side to the front. */
const Q_CARRY = new Quaternion().setFromEuler(new Euler(0.14, 0, 0.07));
const Q_RAISE = new Quaternion().setFromEuler(new Euler(0.22, 0, 0.15));

/** A soloist's toss cycle, as fractions of it: twirl, crouch from LOAD, let go at THROW, catch at CATCH. */
const LOAD_AT = 0.57;
const THROW = 0.66;
const CATCH = 0.86;

/** A bone with the model's axes expressed in its parent's frame, for small turns away from rest. */
interface Joint {
  bone: Bone;
  x: Vector3;
  y: Vector3;
  z: Vector3;
}
interface Arm {
  clav: Joint | null;
  up: Bone;
  fore: Bone;
  hand: Bone;
}
interface Leg {
  up: Bone;
  shin: Bone;
  foot: Bone;
  toe: Object3D;
  /** Rest ankle (rig space), thigh and shin lengths, rest foot direction, which way the knee bends. */
  ankle: Vector3;
  lt: number;
  ls: number;
  footDir: Vector3;
  bend: Vector3;
  /** Where a soloist plants this foot, relative to the rest ankle. */
  stance: Vector3;
}
interface Dancer {
  role: PerformerRole;
  row: number;
  rig: Group;
  base: Vector3;
  yaw: Quaternion;
  /** Bones put back to rest every frame before posing, and their rest rotations. */
  bones: Bone[];
  rest: Quaternion[];
  /** Nodes from the rig down to the shoulders and hips, parents first: refreshed once a frame before the limbs are aimed. */
  chain: Object3D[];
  hips: Joint | null;
  spine: Joint | null;
  chest: Joint | null;
  neck: Joint | null;
  head: Joint | null;
  rArm: Arm;
  lArm: Arm;
  legs: [Leg, Leg];
  rifle: Object3D | null;
  /** From the grip to the rifle's balance point, in the rifle's frame (m). */
  balance: Vector3;
  /** Individual touches so no two dancers move alike. */
  phase: number;
  amp: number;
  lean: number;
  look: number;
  seed: number;
  /** Soloists: toss cycles so far, twirl angle, and where and how the rifle left the hand. */
  clock: number;
  theta: number;
  thetaAtRelease: number;
  released: boolean;
  release: Vector3;
}

const _q = new Quaternion();
const _q2 = new Quaternion();
const _v = new Vector3();
const _e = new Vector3();
const _t = new Vector3();
const _p = new Vector3();
const _f = new Vector3();
const _up = new Vector3();
const _fore = new Vector3();
const _hip = new Vector3();
const _d = new Vector3();
const _n = new Vector3();
const _thigh = new Vector3();
const _knee = new Vector3();
const _shin = new Vector3();
const _aim = new Vector3();
const _a = new Vector3();
const _b = new Vector3();
const _dq = new Quaternion();
const _pq = new Quaternion();
const _pqi = new Quaternion();
const _m = new Matrix4();
const _inv = new Matrix4();

const smooth = (e0: number, e1: number, x: number) => {
  const t = MathUtils.clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
const mod = (x: number, m: number) => ((x % m) + m) % m;

function joint(bone: Bone | null, rig: Object3D): Joint | null {
  return bone ? { bone, x: axisInParent(bone, rig, AX), y: axisInParent(bone, rig, AY), z: axisInParent(bone, rig, AZ) } : null;
}

/** Turns a joint further: pitch about the model's X (+ leans forward), yaw about Y (+ to its left), roll about Z (+ tips its top to its right). */
function turn(j: Joint | null, pitch: number, yaw: number, roll: number) {
  if (!j) return;
  const q = j.bone.quaternion;
  if (pitch) q.premultiply(_q.setFromAxisAngle(j.x, pitch));
  if (yaw) q.premultiply(_q.setFromAxisAngle(j.y, yaw));
  if (roll) q.premultiply(_q.setFromAxisAngle(j.z, roll));
}

/** Brings the world matrices of `nodes` up to date, in order (parents first; the first one's parent must be current). */
function refresh(nodes: Object3D[]) {
  for (const o of nodes) {
    o.updateMatrix();
    o.matrixWorld.multiplyMatrices(o.parent!.matrixWorld, o.matrix);
  }
}

/** The nodes on the way from `rig` down to each of `ends`, parents first. */
function chainTo(rig: Object3D, ends: Object3D[]): Object3D[] {
  const out: Object3D[] = [];
  for (const end of ends) {
    const path: Object3D[] = [];
    for (let o: Object3D | null = end; o; o = o === rig ? null : o.parent) path.unshift(o);
    for (const o of path) if (!out.includes(o)) out.push(o);
  }
  return out;
}

/**
 * Turns `bone` (shortest way) so the segment to `child` points along `want` (world space). Unlike the shared
 * aimBone it never walks up the hierarchy: the parent's world matrix must be current, and the bone's and the
 * child's are left current, so a limb is aimed joint by joint from the body outward.
 */
function aim(bone: Object3D, child: Object3D, want: Vector3) {
  const parent = bone.parent!;
  bone.updateMatrix();
  bone.matrixWorld.multiplyMatrices(parent.matrixWorld, bone.matrix);
  child.updateMatrix();
  child.matrixWorld.multiplyMatrices(bone.matrixWorld, child.matrix);
  _a.setFromMatrixPosition(bone.matrixWorld);
  _b.setFromMatrixPosition(child.matrixWorld).sub(_a).normalize();
  _dq.setFromUnitVectors(_b, _a.copy(want).normalize());
  _pq.setFromRotationMatrix(_m.extractRotation(parent.matrixWorld));
  bone.quaternion.premultiply(_pqi.copy(_pq).invert().multiply(_dq).multiply(_pq));
  bone.updateMatrix();
  bone.matrixWorld.multiplyMatrices(parent.matrixWorld, bone.matrix);
  child.matrixWorld.multiplyMatrices(bone.matrixWorld, child.matrix);
}

/** Points the upper arm and the forearm along directions in the dancer's frame. */
function aimArm(arm: Arm, rq: Quaternion, up: Vector3, fore: Vector3) {
  aim(arm.up, arm.fore, _aim.copy(up).applyQuaternion(rq));
  aim(arm.fore, arm.hand, _aim.copy(fore).applyQuaternion(rq));
}

/** World position of the middle of the closed fist (the arm must have just been aimed). */
function fist(arm: Arm, out: Vector3): Vector3 {
  out.setFromMatrixPosition(arm.hand.matrixWorld);
  _e.setFromMatrixPosition(arm.fore.matrixWorld);
  return out.add(_e.subVectors(out, _e).normalize().multiplyScalar(0.065));
}

/**
 * Two-bone leg IK: hip to `ankle` (rig space), the knee bending along `leg.bend`, the foot kept at its rest
 * attitude. `toRig` is the inverse of the rig's world matrix; the hip's world matrix must be current.
 */
function solveLeg(toRig: Matrix4, rq: Quaternion, leg: Leg, ankle: Vector3) {
  const hip = _hip.setFromMatrixPosition(leg.up.matrixWorld).applyMatrix4(toRig);
  const d = _d.subVectors(ankle, hip);
  const reach = leg.lt + leg.ls;
  const dist = MathUtils.clamp(d.length(), reach * 0.5, reach * 0.9995);
  d.normalize();
  const cosA = MathUtils.clamp((leg.lt * leg.lt + dist * dist - leg.ls * leg.ls) / (2 * leg.lt * dist), -1, 1);
  const n = _n.copy(leg.bend).addScaledVector(d, -leg.bend.dot(d)).normalize();
  const thigh = _thigh.copy(d).multiplyScalar(cosA).addScaledVector(n, Math.sqrt(1 - cosA * cosA));
  const knee = _knee.copy(hip).addScaledVector(thigh, leg.lt);
  const shin = _shin.subVectors(ankle, knee).normalize();
  aim(leg.up, leg.shin, _aim.copy(thigh).applyQuaternion(rq));
  aim(leg.shin, leg.foot, _aim.copy(shin).applyQuaternion(rq));
  aim(leg.foot, leg.toe, _aim.copy(leg.footDir).applyQuaternion(rq));
}

/** Closes a hand (0 open … 1 fist): every finger joint bends about the knuckle line, toward the palm. */
function curl(rig: Object3D, side: 'Left' | 'Right', amount: number) {
  const node = (name: string) => findNode(rig, new RegExp(`${side}Hand${name}$`));
  const m1 = node('Middle1');
  const m2 = node('Middle2');
  const i1 = node('Index1');
  const p1 = node('Pinky1');
  if (!m1 || !m2 || !i1 || !p1) return;
  rig.updateMatrixWorld(true);
  const pos = (o: Object3D) => o.getWorldPosition(new Vector3());
  const along = pos(m2).sub(pos(m1)).normalize();
  const palm = new Vector3().crossVectors(along, pos(i1).sub(pos(p1))).multiplyScalar(side === 'Left' ? 1 : -1);
  palm.addScaledVector(along, -palm.dot(along)).normalize();
  const axis = new Vector3().crossVectors(along, palm).normalize();
  const angles = [1.15, 1.35, 0.95];
  for (const finger of ['Index', 'Middle', 'Ring', 'Pinky']) {
    for (let k = 1; k <= 3; k++) {
      const b = node(finger + k);
      if (!b?.parent) continue;
      const inParent = axis.clone().applyQuaternion(b.parent.getWorldQuaternion(new Quaternion()).invert());
      b.quaternion.premultiply(new Quaternion().setFromAxisAngle(inParent, angles[k - 1] * amount));
      b.updateMatrixWorld(true);
    }
  }
}

interface RifleModel {
  obj: Object3D;
  /** Grip to balance point in the rifle's frame (m). */
  balance: Vector3;
}

/**
 * Rifle scaled to `length`, its origin at the grip (the wrist of the stock), muzzle along +Y and the trigger
 * side along +X, so its flat side faces +Z. The model lies at an angle in its file, so the axes come from its
 * vertices: the long axis (muzzle at the slimmer end), then the side the stock drops to.
 */
function prepareRifle(gltf: GLTF, length = 1.15): RifleModel {
  const model = gltf.scene.clone();
  model.updateMatrixWorld(true);
  const pts: Vector3[] = [];
  model.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    const { map } = m.material as MeshStandardMaterial;
    if (map) {
      m.material = pictureMaterial(map);
      finish(m.geometry, [0.55, 0.2, 0]);
    }
    const pos = m.geometry.attributes.position;
    const step = Math.max(1, Math.floor(pos.count / 4000));
    for (let i = 0; i < pos.count; i += step) pts.push(new Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld));
  });
  const c = pts.reduce((acc, p) => acc.add(p), new Vector3()).divideScalar(Math.max(1, pts.length));
  let xx = 0, xy = 0, xz = 0, yy = 0, yz = 0, zz = 0;
  for (const p of pts) {
    const dx = p.x - c.x, dy = p.y - c.y, dz = p.z - c.z;
    xx += dx * dx; xy += dx * dy; xz += dx * dz; yy += dy * dy; yz += dy * dz; zz += dz * dz;
  }
  const cov = (v: Vector3, out: Vector3) => out.set(xx * v.x + xy * v.y + xz * v.z, xy * v.x + yy * v.y + yz * v.z, xz * v.x + yz * v.y + zz * v.z);
  const tmp = new Vector3();
  // principal axis by power iteration, then the second one with the first taken out
  const along = new Vector3(1, 1, 1);
  for (let k = 0; k < 50; k++) along.copy(cov(along, tmp)).normalize();
  const side = new Vector3(1, -1, 0.5);
  for (let k = 0; k < 50; k++) {
    side.addScaledVector(along, -side.dot(along));
    cov(side, tmp);
    side.copy(tmp).addScaledVector(along, -tmp.dot(along)).normalize();
  }
  const d = new Vector3();
  let lo = Infinity, hi = -Infinity;
  for (const p of pts) {
    const t = d.subVectors(p, c).dot(along);
    lo = Math.min(lo, t);
    hi = Math.max(hi, t);
  }
  const len = Math.max(1e-6, hi - lo);
  // the slimmer end is the muzzle
  let spreadLo = 0, spreadHi = 0;
  for (const p of pts) {
    const t = d.subVectors(p, c).dot(along);
    const perp = d.addScaledVector(along, -t).length();
    if (t < lo + len * 0.25) spreadLo = Math.max(spreadLo, perp);
    else if (t > hi - len * 0.25) spreadHi = Math.max(spreadHi, perp);
  }
  if (spreadHi > spreadLo) {
    along.negate();
    [lo, hi] = [-hi, -lo];
  }
  // the stock drops toward the trigger side
  let butt = 0, nb = 0, barrel = 0, nm = 0;
  for (const p of pts) {
    d.subVectors(p, c);
    const t = d.dot(along), s = d.dot(side);
    if (t < lo + len * 0.25) {
      butt += s;
      nb++;
    } else if (t > hi - len * 0.25) {
      barrel += s;
      nm++;
    }
  }
  butt /= Math.max(1, nb);
  barrel /= Math.max(1, nm);
  if (butt < barrel) {
    side.negate();
    barrel = -barrel;
  }
  const flat = new Vector3().crossVectors(side, along);
  // grip at the wrist of the stock, a little toward the trigger side of the barrel's line
  const gripT = lo + len * 0.28;
  const gripS = barrel + len * 0.025;
  model.position.sub(c.clone().addScaledVector(along, gripT).addScaledVector(side, gripS));
  const inner = new Group();
  inner.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(side, along, flat)).invert();
  inner.add(model);
  const holder = new Group();
  const scale = length / len;
  holder.scale.setScalar(scale);
  holder.add(inner);
  return { obj: holder, balance: new Vector3(-gripS * scale, -gripT * scale, 0) };
}

/** The person every dancer is a copy of, the right hand closed around a rifle. */
function pattern(person: PersonAsset): Group {
  const rig = cloneSkinned(person.template) as Group;
  curl(rig, 'Right', 1);
  curl(rig, 'Left', 0.35);
  return rig;
}

function makeDancer(person: Group, rifle: RifleModel | null, s: PerformerSpot, bounds: Sphere | null): Dancer | null {
  const rig = cloneSkinned(person) as Group;
  const mesh = findSkinnedMesh(rig);
  if (!mesh) return null;
  rig.updateMatrixWorld(true);
  const nodes: Object3D[] = [];
  rig.traverse((o) => nodes.push(o));
  const bone = (re: RegExp) => (nodes.find((o) => re.test(o.name)) as Bone | undefined) ?? null;
  const arm = (side: 'Left' | 'Right'): Arm | null => {
    const up = bone(new RegExp(`${side}Arm$`));
    const fore = bone(new RegExp(`${side}ForeArm$`));
    const hand = bone(new RegExp(`${side}Hand$`));
    return up && fore && hand ? { clav: joint(bone(new RegExp(`${side}Shoulder$`)), rig), up, fore, hand } : null;
  };
  const solo = s.role === 'solo';
  const leg = (side: 'Left' | 'Right', sign: number): Leg | null => {
    const up = bone(new RegExp(`${side}UpLeg$`));
    const shin = bone(new RegExp(`${side}Leg$`));
    const foot = bone(new RegExp(`${side}Foot$`));
    const toe = bone(new RegExp(`${side}ToeBase$`));
    if (!up || !shin || !foot || !toe) return null;
    // the rig is not placed yet, so world positions are rig-space ones
    const pos = (o: Object3D) => o.getWorldPosition(new Vector3());
    const hip = pos(up), knee = pos(shin), ankle = pos(foot);
    return {
      up,
      shin,
      foot,
      toe,
      ankle,
      lt: hip.distanceTo(knee),
      ls: knee.distanceTo(ankle),
      footDir: pos(toe).sub(ankle).normalize(),
      bend: dir(0.12 * sign, 0, 1),
      stance: solo ? new Vector3(0.05 * sign, 0, sign > 0 ? 0.09 : -0.05) : new Vector3(),
    };
  };
  const rArm = arm('Right');
  const lArm = arm('Left');
  const lLeg = leg('Left', 1);
  const rLeg = leg('Right', -1);
  if (!rArm || !lArm || !lLeg || !rLeg) return null;

  const hips = joint(bone(/Hips$/), rig);
  const spine = joint(bone(/Spine$/), rig);
  const chest = joint(bone(/Spine2$/), rig);
  const neck = joint(bone(/Neck$/), rig);
  const head = joint(bone(/Head$/), rig);
  const bones = [hips, spine, chest, neck, head, rArm.clav, lArm.clav].flatMap((j) => (j ? [j.bone] : []));
  bones.push(rArm.up, rArm.fore, lArm.up, lArm.fore, lLeg.up, lLeg.shin, lLeg.foot, rLeg.up, rLeg.shin, rLeg.foot);
  const chain = chainTo(rig, [rArm.up.parent ?? rArm.up, lArm.up.parent ?? lArm.up, lLeg.up, rLeg.up]);

  // bounds of the rest pose, grown to cover raised arms, so off-screen dancers are skipped
  if (bounds) mesh.boundingSphere = bounds; // the same for them all
  else {
    mesh.computeBoundingSphere();
    mesh.boundingSphere!.radius += 1.3;
  }
  mesh.frustumCulled = true;
  rig.traverse((o) => {
    if ((o as Mesh).isMesh) o.castShadow = o.receiveShadow = true;
  });

  const yaw = new Quaternion().setFromAxisAngle(AY, s.yaw);
  const base = new Vector3(s.x, 0, s.z);
  rig.position.copy(base);
  rig.quaternion.copy(yaw);
  return {
    role: s.role ?? 'line',
    row: s.row,
    rig,
    base,
    yaw,
    bones,
    rest: bones.map((b) => b.quaternion.clone()),
    chain,
    hips,
    spine,
    chest,
    neck,
    head,
    rArm,
    lArm,
    legs: [lLeg, rLeg],
    rifle: rifle ? rifle.obj.clone() : null,
    balance: rifle ? rifle.balance.clone() : new Vector3(),
    phase: (Math.random() - 0.5) * 0.08,
    amp: 0.85 + Math.random() * 0.3,
    lean: 0.02 + Math.random() * 0.05,
    look: (Math.random() - 0.5) * 0.3,
    seed: Math.random() * 100,
    clock: s.row * 0.5 + 0.08,
    theta: Math.random() * TAU,
    thetaAtRelease: 0,
    released: false,
    release: new Vector3(),
  };
}

/**
 * Razfa troupe in front of the majlis: men in thobes with rifles. Two lines carry their rifles upright,
 * bouncing them on the beat with a knee dip and a weight shift from foot to foot, and thrust them
 * overhead in turn. Two soloists in front twirl theirs, toss them high, spin round underneath and catch
 * them. Skinned clones of the person model, posed procedurally every frame (leg IK keeps the feet planted).
 */
export class Performers {
  readonly group = new Group();
  private readonly dancers: Dancer[] = [];
  private readonly centre = new Vector3();
  private beat = 0;
  private time = 0;
  private last = -1;
  private frame = 0;

  /** `until`: metres at which the troupe stops being drawn. */
  constructor(person: PersonAsset, rifleGltf: GLTF | null, spots: PerformerSpot[], private readonly until = 260) {
    const rifle = rifleGltf ? prepareRifle(rifleGltf) : null;
    const dressed = pattern(person);
    let bounds: Sphere | null = null;
    for (const s of spots) {
      const d = makeDancer(dressed, rifle, s, bounds);
      if (!d) continue;
      bounds = findSkinnedMesh(d.rig)!.boundingSphere;
      this.group.add(d.rig);
      if (d.rifle) this.group.add(d.rifle);
      this.dancers.push(d);
      this.centre.add(d.base);
    }
    if (this.dancers.length) this.centre.divideScalar(this.dancers.length);
    this.update(0, 0.2);
  }

  /**
   * `excite` (0…1) quickens and enlarges the dance as the race nears the line. With the camera position and
   * the point it looks at, the troupe rests while it is far away or out of the shot.
   */
  update(time: number, excite: number, cam?: Vector3, look?: Vector3) {
    const dt = this.last < 0 ? 0 : MathUtils.clamp(time - this.last, 0, 0.1);
    this.last = time;
    this.time = time;
    const ex = MathUtils.clamp(excite, 0, 1);
    this.beat += dt * (1.2 + 0.55 * ex); // ~72 → 105 beats a minute
    for (const d of this.dancers) {
      if (d.role !== 'solo') continue;
      d.clock += dt / (6.6 - 1.6 * ex); // a toss every 5–6.6 s
      d.theta += dt * TAU * (1.45 + 0.4 * ex);
    }
    if (cam) {
      const far = cam.distanceTo(this.centre);
      this.group.visible = far < this.until;
      if (far > 150) return;
      if (look && far > 12 && _v.subVectors(this.centre, cam).normalize().dot(_a.subVectors(look, cam).normalize()) < 0.2) return;
      if (far > 60 && this.frame++ % 2) return; // small on screen: half rate is plenty
    }
    for (const d of this.dancers) {
      if (d.role === 'solo') this.solo(d, ex);
      else this.line(d, ex);
    }
  }

  /** Back to rest, then place the body: shifted sideways and lowered (the feet stay put), turned about its own axis. */
  private begin(d: Dancer, lateral: number, dip: number, spin = 0) {
    for (let i = 0; i < d.bones.length; i++) d.bones[i].quaternion.copy(d.rest[i]);
    d.rig.quaternion.copy(d.yaw);
    if (spin) d.rig.quaternion.multiply(_q.setFromAxisAngle(AY, spin));
    d.rig.position.set(lateral, -dip, 0).applyQuaternion(d.yaw).add(d.base);
  }

  /** After the trunk is turned: world matrices down to the shoulders and hips, ready for the limbs. */
  private settle(d: Dancer) {
    refresh(d.chain);
    _inv.copy(d.rig.matrixWorld).invert();
  }

  /** Feet on the ground where they stood (or lifted a little), whatever the body did. */
  private legs(d: Dancer, lateral: number, dip: number, liftL: number, liftR: number) {
    for (let k = 0; k < 2; k++) {
      const leg = d.legs[k];
      _t.copy(leg.ankle).add(leg.stance);
      _t.x -= lateral;
      _t.y += dip + (k === 0 ? liftL : liftR);
      solveLeg(_inv, d.rig.quaternion, leg, _t);
    }
  }

  private line(d: Dancer, ex: number) {
    const b = this.beat + d.phase;
    const amp = d.amp * (0.75 + 0.45 * ex);
    const onBeat = 0.5 + 0.5 * Math.cos(TAU * b); // 1 on the beat
    const sway = Math.sin(Math.PI * b + 0.5); // weight from foot to foot over two beats
    const pb = mod(b + d.row * 4, 8); // the lines raise in turn, four beats apart
    const raise = smooth(0, 0.55, pb) * (1 - smooth(1.9, 2.5, pb));
    const bob = Math.pow(Math.max(0, Math.cos(TAU * (b - 0.2))), 3) * (1 - raise) * Math.min(1, amp);
    const nod = onBeat * onBeat * onBeat;
    const shake = raise * Math.sin(TAU * b * 2);
    const lateral = 0.022 * sway * amp;
    const dip = (0.012 + 0.02 * onBeat * onBeat) * amp;
    const rq = d.rig.quaternion;

    this.begin(d, lateral, dip);
    // the pelvis drops on the free side and the chest answers it; the head nods on the beat, looks up with the raise
    turn(d.hips, 0, 0.04 * sway, 0.035 * sway);
    turn(d.spine, d.lean + 0.03 * onBeat * amp, -0.02 * sway, -0.05 * sway);
    turn(d.chest, -0.07 * raise, 0.05 * raise, -0.015 * sway);
    turn(d.neck, 0.05 * nod * amp - 0.07 * raise, 0.5 * d.look, 0.02 * sway);
    turn(d.head, 0.07 * nod * amp - 0.05 * raise, 0.5 * d.look + 0.12 * Math.sin(this.time * 0.37 + d.seed), 0.015 * sway);
    turn(d.rArm.clav, 0, 0, -0.3 * raise);
    turn(d.lArm.clav, 0, 0, 0.06 * raise);
    this.settle(d);
    this.legs(d, lateral, dip, Math.max(0, -sway) * 0.025 * amp, Math.max(0, sway) * 0.025 * amp);

    // rifle arm: carried upright, bounced on the beat, thrust overhead in the line's turn
    _up.copy(CARRY.up).lerp(BOB.up, bob).lerp(RAISE.up, raise);
    _fore.copy(CARRY.fore).lerp(BOB.fore, bob).lerp(RAISE.fore, raise);
    aimArm(d.rArm, rq, _up, _fore);
    // free arm hangs, swinging a little against the sway, and opens out when the rifle goes up
    _up.copy(HANG.up).lerp(OPEN.up, raise * 0.8).applyAxisAngle(AX, -0.1 * sway);
    _fore.copy(HANG.fore).lerp(OPEN.fore, raise * 0.8).applyAxisAngle(AX, -0.14 * sway);
    aimArm(d.lArm, rq, _up, _fore);

    if (d.rifle) {
      fist(d.rArm, d.rifle.position);
      d.rifle.quaternion
        .slerpQuaternions(Q_CARRY, Q_RAISE, raise)
        .multiply(_q.setFromAxisAngle(AX, -0.16 * bob))
        .multiply(_q2.setFromAxisAngle(AZ, 0.07 * shake))
        .premultiply(rq);
    }
  }

  private solo(d: Dancer, ex: number) {
    const b = this.beat + d.phase;
    const u = mod(d.clock, 1);
    const amp = d.amp * (0.75 + 0.45 * ex);
    const onBeat = 0.5 + 0.5 * Math.cos(TAU * b);
    const load = smooth(LOAD_AT, THROW - 0.01, u) * (1 - smooth(THROW - 0.01, THROW + 0.02, u));
    const air = u >= THROW && u < CATCH;
    const p = air ? (u - THROW) / (CATCH - THROW) : 0;
    const spin = air ? TAU * smooth(0.12, 0.8, p) : 0;
    const open = air ? smooth(0.1, 0.28, p) * (1 - smooth(0.6, 0.8, p)) : 0;
    const flick = air ? Math.sin(Math.PI * Math.min(1, p / 0.22)) * (1 - open) : 0;
    const look = air ? smooth(0, 0.12, p) * (1 - open) * (1 - smooth(0.88, 1, p)) : 0;
    const dip = 0.04 + 0.022 * onBeat * onBeat * amp + 0.05 * load + (air ? 0.03 * Math.sin(Math.PI * p) : 0);
    const rq = d.rig.quaternion;

    this.begin(d, 0, dip, spin);
    turn(d.hips, 0, 0.05 * Math.sin(Math.PI * b), 0);
    turn(d.spine, 0.08 + 0.08 * load + 0.03 * onBeat * amp, 0, 0.03 * Math.sin(Math.PI * b));
    turn(d.chest, -0.05 * look, 0, 0);
    turn(d.neck, 0.04 * onBeat * amp - 0.25 * look, 0.3 * d.look * (1 - look), 0);
    turn(d.head, 0.05 * onBeat * amp - 0.25 * look, 0, 0);
    turn(d.rArm.clav, 0, 0, -0.15 * flick);
    this.settle(d);
    this.legs(d, 0, dip, 0, 0);

    // rifle arm drives the twirl with a small circle of the fist, dips to load, flicks up, opens for the turn
    const circle = air ? 0 : 0.1;
    _fore.copy(TWIRL.fore).add(_v.set(circle * Math.cos(d.theta), circle * Math.sin(d.theta), 0));
    _fore.lerp(LOAD.fore, load).lerp(FLICK.fore, flick).lerp(SPREAD_R.fore, open);
    _up.copy(TWIRL.up).lerp(LOAD.up, load).lerp(FLICK.up, flick).lerp(SPREAD_R.up, open);
    aimArm(d.rArm, rq, _up, _fore);
    _up.copy(BALANCE_L.up).lerp(SPREAD_L.up, open);
    _fore.copy(BALANCE_L.fore).lerp(SPREAD_L.fore, open);
    aimArm(d.lArm, rq, _up, _fore);

    const r = d.rifle;
    if (!r) return;
    const hand = fist(d.rArm, _f);
    if (!air) d.released = false;
    else if (!d.released) {
      d.released = true;
      d.release.copy(hand);
      d.thetaAtRelease = d.theta;
    }
    if (air) d.theta = d.thetaAtRelease + 2 * TAU * p; // two turns in the air, then the twirl carries on
    // spins in the plane facing the course, about its balance point: in the fist, or up and back down into it
    r.quaternion.setFromAxisAngle(AZ, d.theta).premultiply(d.yaw);
    if (air) {
      _p.copy(d.release);
      _p.y += 4 * (1.7 + 0.3 * ex) * p * (1 - p);
      _p.addScaledVector(_v.subVectors(hand, d.release), smooth(0.75, 1, p));
    } else _p.copy(hand);
    r.position.copy(_p).sub(_v.copy(d.balance).applyQuaternion(r.quaternion));
  }
}
