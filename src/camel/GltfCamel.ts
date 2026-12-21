import {
  Bone,
  Color,
  DoubleSide,
  Group,
  Material,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  SkinnedMesh,
  Vector3,
  Vector4,
  type Texture,
} from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { smoothstep } from '../util/parts';
import type { BoneInfo, CamelAsset, ChainKey, LegKey } from './CamelAsset';
import { blanketTexture, buildHalter, buildJockey, type Jockey } from './tack';
import type { CamelLook, CamelView } from './types';

const TAU = Math.PI * 2;

/**
 * Gait tuning. Angles in radians about the camel's lateral axis: positive swings the lower end of
 * a limb backward (for the neck: forward/down). Exposed so the dev viewer can tweak it live.
 */
export const GAIT = {
  /** pace → gallop blend by speed (m/s) */
  gallopFrom: 3,
  gallopTo: 8.5,
  /** stride frequency = base + perMs · speed (strides per second) */
  freqBase: 0.5,
  freqPerMs: 0.105,
  stancePace: 0.6,
  stanceGallop: 0.38,
  frontSwing: [0.2, 0.42],
  hindSwing: [0.2, 0.4],
  elbow: [0.15, 0.35],
  carpus: [0.7, 1.5],
  frontFetlock: [0.35, 0.8],
  stifle: [0.25, 0.55],
  hock: [0.45, 0.95],
  hindFetlock: [0.35, 0.7],
  bob: [0.03, 0.09],
  pitch: [0.01, 0.05],
  roll: [0.045, 0.012],
  neckReach: 0.42, // lower neck tips forward at a gallop
  neckPump: 0.1,
  headLevel: 0.75, // how much the head counter-rotates to stay level
  tailLift: 0.55,
};

interface LegRig {
  key: LegKey;
  front: boolean;
  bones: (Bone | null)[];
  info: (BoneInfo | null)[];
  gallopOff: number;
  paceOff: number;
  lastP: number;
}

const _q = new Quaternion();
const lerp = (r: number[], t: number) => r[0] + (r[1] - r[0]) * t;

/** One runner's copy of the rigged camel GLB, animated procedurally (the export has no clips). */
const _v = new Vector3();
/** The hooves sit this far into the soft sand rather than on top of it. */
const SINK = 0.02;

export class GltfCamel implements CamelView {
  readonly root = new Group();
  readonly nose: number;
  readonly markerHeight: number;
  private readonly model: Object3D;
  private readonly materials: Material[] = [];
  private readonly textures: Texture[] = [];
  private readonly legs: LegRig[] = [];
  private readonly chain: Record<'spine' | 'neck' | 'tail', { bone: Bone | null; info: BoneInfo | null }[]>;
  private readonly jockey: Jockey;
  private phase = Math.random();
  private readonly seed = Math.random() * 100;
  private time = 0;
  private urgeT = 0;
  private whipA = 0;
  private whipV = 0;
  private speedS = 0;

  constructor(asset: CamelAsset, look: CamelLook) {
    this.root.rotation.order = 'YXZ';
    const s = 0.96 + Math.random() * 0.08;
    this.root.scale.setScalar(s);
    this.nose = asset.nose * s + 0.25; // the neck stretches forward at speed
    this.markerHeight = asset.jockey.top * s + 0.45;

    this.model = cloneSkinned(asset.template);
    this.root.add(this.model);
    const bones = new Map<string, Bone>();
    let mesh: SkinnedMesh | null = null;
    this.model.traverse((o) => {
      if ((o as Bone).isBone) bones.set(o.name, o as Bone);
      if ((o as SkinnedMesh).isSkinnedMesh) mesh = o as SkinnedMesh;
    });
    const get = (i: BoneInfo | null) => (i ? bones.get(i.name) ?? null : null);

    // ---- coat: own physical material, recoloured toward this runner's coat, with a soft fur sheen
    const skin = mesh! as SkinnedMesh;
    const src = skin.material as MeshStandardMaterial;
    const coatColor = new Color(look.coat);
    const coat = this.own(
      new MeshPhysicalMaterial({
        map: src.map,
        normalMap: src.normalMap,
        roughness: 0.86,
        metalness: 0,
        sheen: 0.5,
        sheenRoughness: 0.55,
        sheenColor: coatColor.clone().lerp(new Color('#fff2dc'), 0.6),
      }),
    );
    coatShader(coat, coatColor, asset.baseColor);
    skin.material = coat;

    // ---- saddle blanket, skinned to the same skeleton
    const tex = blanketTexture(look.number, look.cloth, look.accent, asset.seatU);
    this.textures.push(tex);
    // the blanket hugs the coat within a few millimetres: a depth bias keeps the coat from poking through it
    const cloth = this.own(
      new MeshStandardMaterial({ map: tex, roughness: 0.6, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
    );
    const blanket = new SkinnedMesh(asset.blanket, cloth);
    blanket.position.copy(skin.position);
    blanket.quaternion.copy(skin.quaternion);
    blanket.scale.copy(skin.scale);
    blanket.castShadow = blanket.receiveShadow = true;
    blanket.frustumCulled = false;
    blanket.renderOrder = 1; // after the coat, so the bias decides ties
    skin.parent!.add(blanket);
    blanket.bind(skin.skeleton, skin.bindMatrix);

    // ---- robot jockey on the saddle
    this.jockey = buildJockey(look.cloth, look.accent);
    this.jockey.materials.forEach((m) => this.own(m));
    const seat = bones.get(asset.jockey.bone);
    if (seat) {
      asset.jockey.local.decompose(this.jockey.group.position, this.jockey.group.quaternion, this.jockey.group.scale);
      seat.add(this.jockey.group);
    }

    // ---- halter on the head bone
    const head = bones.get(asset.halter.bone);
    if (head) {
      const h = asset.halter;
      const halter = buildHalter(look.accent, h.nose, h.noseR, h.crown, h.crownR);
      halter.materials.forEach((m) => this.own(m));
      h.boneInv.decompose(halter.group.position, halter.group.quaternion, halter.group.scale);
      head.add(halter.group);
    }

    // ---- rig
    const legDef: [LegKey, boolean, number, number][] = [
      // gallop: transverse, hind then fore; pace: both legs on one side together
      ['HL', false, 0.0, 0.0],
      ['HR', false, 0.1, 0.5],
      ['FL', true, 0.46, 0.04],
      ['FR', true, 0.57, 0.54],
    ];
    for (const [key, front, gallopOff, paceOff] of legDef) {
      const info = asset.chains[key];
      this.legs.push({ key, front, info, bones: info.map(get), gallopOff, paceOff, lastP: 0 });
    }
    const ch = (k: ChainKey) => asset.chains[k].map((info) => ({ info, bone: get(info) }));
    this.chain = { spine: ch('spine'), neck: ch('neck'), tail: ch('tail') };

    // each leg's hoof (the last bone of its chain) and its height at rest, when all four stand on the ground
    this.root.updateMatrixWorld(true);
    for (const leg of this.legs) {
      const hoof = [...leg.bones].reverse().find((b) => b) ?? null;
      this.hooves.push(hoof);
      this.hoofRest.push(hoof ? this.hoofY(hoof) : 0);
      if (hoof) this.feet.push(new Vector3());
    }
  }

  private readonly hooves: (Bone | null)[] = [];
  readonly feet: Vector3[] = [];
  private readonly hoofRest: number[] = [];
  private ground = 0;

  /** A bone's height above the camel's own feet (root space). */
  private hoofY(b: Bone) {
    _v.setFromMatrixPosition(b.matrixWorld);
    return this.root.worldToLocal(_v).y;
  }

  /**
   * Keep the lowest hoof on the sand: posing the legs and bobbing the body lift or sink the feet, so after
   * posing, the body moves by however far the lowest hoof is from its rest height.
   */
  private plant(moving: number) {
    this.model.updateMatrixWorld(true);
    let low = Infinity;
    let k = 0;
    for (let i = 0; i < this.hooves.length; i++) {
      const h = this.hooves[i];
      if (!h) continue;
      const f = this.feet[k++];
      this.root.worldToLocal(f.setFromMatrixPosition(h.matrixWorld));
      f.y -= this.hoofRest[i];
      low = Math.min(low, f.y);
    }
    if (!Number.isFinite(low)) return;
    // a stride pushes the toe a little below the hoof bone; a small allowance keeps it out of the sand
    this.ground = low - 0.025 * moving;
    this.model.position.y -= this.ground + SINK;
    for (const f of this.feet) f.y -= this.ground; // height of each hoof above the sand
  }

  private own<T extends Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  urge() {
    this.urgeT = 1;
    this.whipV = 26;
  }

  /** Rotate a bone from its rest pose: pitch about the camel's lateral axis, then yaw and roll. */
  private pose(bone: Bone | null, info: BoneInfo | null, pitch: number, yaw = 0, roll = 0) {
    if (!bone || !info) return;
    bone.quaternion.copy(info.rest);
    if (roll) bone.quaternion.premultiply(_q.setFromAxisAngle(info.az, roll));
    if (yaw) bone.quaternion.premultiply(_q.setFromAxisAngle(info.ay, yaw));
    if (pitch) bone.quaternion.premultiply(_q.setFromAxisAngle(info.ax, pitch));
  }

  update(dt: number, speed: number, effort: number): number {
    const G = GAIT;
    this.time += dt;
    this.urgeT = Math.max(0, this.urgeT - dt * 1.4);
    this.speedS += (speed - this.speedS) * Math.min(1, dt * 6);
    const sp = this.speedS;
    const g = smoothstep(G.gallopFrom, G.gallopTo, sp);
    const moving = smoothstep(0.05, 1.2, sp);
    const freq = sp < 0.05 ? 0 : G.freqBase + sp * G.freqPerMs;
    this.phase = (this.phase + freq * dt) % 1;
    const ph = this.phase;
    const stance = lerp([G.stancePace, G.stanceGallop], g);
    let footfalls = 0;

    for (const leg of this.legs) {
      const off = leg.paceOff + (leg.gallopOff - leg.paceOff) * g;
      const p = (ph + off) % 1;
      if (freq > 0 && p < leg.lastP) footfalls++;
      leg.lastP = p;
      let swing: number; // -1 (reaching forward) .. +1 (pushed back)
      let fold = 0; // 0..1 during the swing phase
      let push = 0; // toe-off at the end of the stance
      if (p < stance) {
        const t = p / stance;
        swing = -1 + 2 * t;
        push = smoothstep(0.6, 1, t);
      } else {
        const t = (p - stance) / (1 - stance);
        const e = t * t * (3 - 2 * t);
        swing = 1 - 2 * e;
        fold = Math.sin(Math.PI * Math.min(1, t * 1.15));
      }
      const [b0, b1, b2, b3] = leg.bones;
      const [i0, i1, i2, i3] = leg.info;
      if (leg.front) {
        this.pose(b0, i0, swing * lerp(G.frontSwing, g) * moving);
        this.pose(b1, i1, -fold * lerp(G.elbow, g) * moving);
        this.pose(b2, i2, fold * lerp(G.carpus, g) * moving);
        this.pose(b3, i3, (fold * lerp(G.frontFetlock, g) - push * 0.25) * moving);
      } else {
        this.pose(b0, i0, swing * lerp(G.hindSwing, g) * moving);
        this.pose(b1, i1, fold * lerp(G.stifle, g) * moving);
        this.pose(b2, i2, -fold * lerp(G.hock, g) * moving);
        this.pose(b3, i3, (fold * lerp(G.hindFetlock, g) - push * 0.2) * moving);
      }
    }

    // body: bob twice per stride at the pace, once (with a suspension phase) at the gallop
    const bob = -lerp(G.bob, g) * (g > 0.5 ? Math.cos(TAU * (ph - 0.5)) : Math.cos(2 * TAU * ph)) * moving;
    this.model.position.y = bob;
    this.model.rotation.x = lerp(G.pitch, g) * Math.sin(TAU * ph) * moving;
    this.model.rotation.z = lerp(G.roll, g) * Math.sin(TAU * ph) * moving * (1 - g * 0.7); // the pace rolls side to side

    // spine flexes a little with the gallop
    const sw = Math.sin(TAU * ph + 0.6) * g * moving;
    const [s0, s1, s2] = this.chain.spine;
    this.pose(s0.bone, s0.info, 0.025 * sw);
    this.pose(s1.bone, s1.info, -0.03 * sw);
    this.pose(s2.bone, s2.info, -0.02 * sw);
    this.plant(moving);

    // neck reaches forward at speed and pumps with the stride; head stays roughly level
    const idle = 1 - smoothstep(0, 1, sp);
    const pump = Math.sin(TAU * ph + 0.9) * moving;
    const reach = G.neckReach * g - 0.18 * this.urgeT * g;
    const look = idle * 0.22 * Math.sin(this.time * 0.33 + this.seed);
    const graze = idle * 0.06 * Math.sin(this.time * 0.5 + this.seed * 2);
    const [n0, n1, n2] = this.chain.neck;
    const a0 = reach + G.neckPump * pump * (0.4 + 0.6 * g) + graze;
    const a1 = reach * 0.35 - G.neckPump * 0.6 * pump * g;
    this.pose(n0.bone, n0.info, a0, look * 0.6);
    this.pose(n1.bone, n1.info, a1, look * 0.4);
    this.pose(n2.bone, n2.info, -(a0 + a1) * G.headLevel + 0.08 * g + 0.1 * this.urgeT, idle * 0.15 * Math.sin(this.time * 0.47 + this.seed * 3));

    // tail: lifts with speed, swishes at rest
    const [t0, t1, t2] = this.chain.tail;
    const lift = G.tailLift * g + 0.12 * Math.sin(TAU * ph + 0.5) * moving;
    const swish = 0.35 * idle * Math.sin(this.time * 1.4 + this.seed);
    this.pose(t0.bone, t0.info, lift, 0, swish);
    this.pose(t1.bone, t1.info, lift * 0.5, 0, swish * 0.8);
    this.pose(t2.bone, t2.info, lift * 0.3, 0, swish * 0.6);

    // robot jockey's whip: hangs idle, cranks when pushed, spins hard in a sprint
    const want = effort >= 1 && sp > 2 ? 9 : 0;
    this.whipV += (want - this.whipV) * Math.min(1, dt * 2.5);
    this.whipA += this.whipV * dt;
    const whip = this.jockey.whip;
    if (this.whipV > 1) whip.rotation.x = Math.sin(this.whipA) * 1.4 - 0.4;
    else whip.rotation.x += (-0.5 + 0.08 * Math.sin(this.time * 3 + this.seed) - whip.rotation.x) * Math.min(1, dt * 4);
    return footfalls;
  }

  dispose() {
    this.materials.forEach((m) => m.dispose());
    this.textures.forEach((t) => t.dispose());
    this.root.removeFromParent();
  }
}

/**
 * Recolours the camel texture toward a coat colour, keeping the texture's light and dark detail, and
 * adds simple markings that differ per camel: a darker or sun-bleached top line, paler or darker
 * legs, and soft mottled patches. Needs the asset's `aBody` attribute.
 */
function coatShader(m: MeshPhysicalMaterial, coat: Color, base: Color) {
  const lum = 0.2126 * base.r + 0.7152 * base.g + 0.0722 * base.b;
  const r = Math.random;
  const uniforms = {
    uCoat: { value: coat },
    uBaseLum: { value: Math.max(0.02, lum) },
    // the track's sand, dusted over the lower legs
    uDust: { value: new Color('#b9895c') },
    // top line, legs, mottling strength, noise offset
    uMarks: { value: new Vector4(-0.28 + r() * 0.4, -0.25 + r() * 0.55, 0.1 + r() * 0.3, r() * 40) },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aBody;\nattribute float aCover;\nvarying vec3 vBody;')
      // pull the coat in under the saddle blanket (before skinning, along the bind-pose normal)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBody = aBody;\ntransformed -= normal * aCover;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uCoat;
uniform float uBaseLum;
uniform vec4 uMarks;
uniform vec3 uDust;
varying vec3 vBody;
float coatHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float coatNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(coatHash(i), coatHash(i + vec3(1, 0, 0)), f.x), mix(coatHash(i + vec3(0, 1, 0)), coatHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(coatHash(i + vec3(0, 0, 1)), coatHash(i + vec3(1, 0, 1)), f.x), mix(coatHash(i + vec3(0, 1, 1)), coatHash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
{
  float l = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  vec3 c = uCoat * pow(l / uBaseLum, 0.85);
  c *= 1.0 + uMarks.x * smoothstep(0.62, 0.95, vBody.y);
  c *= 1.0 + uMarks.y * (1.0 - smoothstep(0.18, 0.42, vBody.y));
  float n = coatNoise(vBody * vec3(3.0, 5.0, 7.0) + uMarks.w) * 0.65 + coatNoise(vBody * vec3(7.0, 11.0, 15.0) + uMarks.w) * 0.35;
  c *= 1.0 + uMarks.z * (n - 0.5);
  diffuseColor.rgb = mix(diffuseColor.rgb, min(c, vec3(0.92)), 0.9);
  // sand dust: thick over the pads and fetlocks, thinning out up the cannon bones, patchy
  float dust = 1.0 - smoothstep(0.015, 0.19 + 0.08 * (n - 0.5), vBody.y);
  diffuseColor.rgb = mix(diffuseColor.rgb, uDust * (0.8 + 0.4 * l / uBaseLum), dust * 0.62);
}`,
      );
  };
}
