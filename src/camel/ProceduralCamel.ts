import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Material,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import { Parts, between, mtx, smoothstep } from '../util/parts';
import { neckNumberTexture } from '../world/textures';
import type { CamelLook, CamelView } from './types';

interface Leg {
  hip: Group;
  knee: Group;
  front: boolean;
  gallopOff: number;
  paceOff: number;
  hipBase: number;
  kneeBase: number;
  lastP: number;
}

const TAU = Math.PI * 2;
const HALF_PI = Math.PI / 2;

let shared: ReturnType<typeof makeShared> | null = null;
function makeShared() {
  return {
    ball: new SphereGeometry(1, 18, 14),
    smallBall: new SphereGeometry(1, 10, 8),
    torus: new TorusGeometry(1, 0.11, 6, 26),
    box: new BoxGeometry(1, 1, 1),
    cyl: new CylinderGeometry(1, 1, 1, 8),
    barrel: new CapsuleGeometry(0.4, 0.75, 8, 20).rotateX(HALF_PI),
    // draped over the back: from just below the left flank, over the top, to below the right flank
    cloth: new CylinderGeometry(1, 1, 1, 28, 1, true, HALF_PI - 0.38, Math.PI + 0.76).rotateX(HALF_PI),
    ear: new ConeGeometry(0.035, 0.11, 8),
    padMat: new MeshStandardMaterial({ color: '#4a3a2e', roughness: 0.9 }),
    eyeMat: new MeshStandardMaterial({ color: '#0d0907', roughness: 0.12 }),
    darkMat: new MeshStandardMaterial({ color: '#2a1d15', roughness: 0.8 }),
  };
}

/**
 * Fallback camel built from primitives (used only if camel.glb fails to load), with a procedural
 * pace (slow) → gallop (fast). Local space: +Z = nose, +Y = up, origin on the ground under the barrel.
 */
export class ProceduralCamel implements CamelView {
  readonly nose = 2.2;
  readonly markerHeight = 3.15;
  /** No tracked hooves: the contact shadow is the soft oval under the body only. */
  readonly feet: Vector3[] = [];
  readonly root = new Group();
  private readonly body = new Group();
  private readonly neck1 = new Group();
  private readonly neck2 = new Group();
  private readonly head = new Group();
  private readonly tail = new Group();
  private readonly legs: Leg[] = [];
  private readonly materials: Material[] = [];
  private readonly geometries: BufferGeometry[] = [];
  private readonly texture: CanvasTexture;
  private phase = Math.random();
  private readonly seed = Math.random() * 100;
  private time = 0;
  private urgeT = 0;
  private readonly a1 = 0.45; // lower neck, up from horizontal
  private readonly a2 = 0.42; // upper neck, relative
  private readonly headBase = 0.45 + 0.42 + 0.24; // head points slightly down

  constructor(look: CamelLook) {
    const S = (shared ??= makeShared());
    const coatColor = new Color(look.coat);
    const coat = this.own(
      new MeshPhysicalMaterial({
        color: coatColor,
        roughness: 0.8,
        sheen: 0.4,
        sheenRoughness: 0.6,
        sheenColor: coatColor.clone().lerp(new Color('#fff1dc'), 0.35),
      }),
    );
    this.texture = neckNumberTexture(look.number);
    const neckMat = this.own(coat.clone());
    neckMat.map = this.texture;
    const cloth = this.own(new MeshStandardMaterial({ color: look.cloth, roughness: 0.7, side: DoubleSide }));
    const accent = this.own(new MeshStandardMaterial({ color: look.accent, roughness: 0.55 }));
    const tuft = this.own(new MeshStandardMaterial({ color: coatColor.clone().multiplyScalar(0.5), roughness: 0.9 }));

    this.root.rotation.order = 'YXZ';
    this.root.scale.setScalar(0.95 + Math.random() * 0.1);
    this.root.add(this.body);

    // ---- torso, hump, saddle cloth ----
    const hump = 0.38 + Math.random() * 0.08;
    this.keep(
      new Parts()
        .add(S.barrel, coat, mtx(0, 1.72, -0.02, 0, 0, 0, 0.8, 1, 1))
        .add(S.ball, coat, mtx(0, 1.64, 0.56, 0, 0, 0, 0.31, 0.4, 0.34)) // chest
        .add(S.ball, coat, mtx(0, 1.37, 0.44, 0, 0, 0, 0.19, 0.16, 0.26)) // chest pad
        .add(S.ball, coat, mtx(0, 2.1, -0.08, 0.1, 0, 0, 0.31, hump, 0.5)) // hump
        .add(S.ball, coat, mtx(0, 1.74, -0.52, 0, 0, 0, 0.31, 0.36, 0.4)) // rump
        .add(S.ball, coat, mtx(0, 1.66, -0.72, 0, 0, 0, 0.26, 0.3, 0.2)) // buttocks
        .add(S.cloth, cloth, mtx(0, 1.72, -0.2, 0, 0, 0, 0.35, 0.44, 0.46))
        .add(S.cloth, accent, mtx(0, 1.72, 0.03, 0, 0, 0, 0.358, 0.448, 0.05))
        .add(S.cloth, accent, mtx(0, 1.72, -0.43, 0, 0, 0, 0.358, 0.448, 0.05))
        .build(this.body),
    );

    // ---- neck: two segments, number painted on the lower one ----
    const nk = 0.95 + Math.random() * 0.1;
    const L1 = 0.7 * nk;
    const L2 = 0.62 * nk;
    this.neck1.position.set(0, 1.82, 0.7);
    this.body.add(this.neck1);
    this.keep(
      new Parts()
        .add(S.ball, coat, mtx(0, 0, 0, 0, 0, 0, 0.17, 0.235, 0.235))
        .add(S.torus, accent, mtx(0, 0, 0.18, 0, 0, 0, 0.165, 0.228, 0.3)) // collar
        .build(this.neck1),
    );
    const seg1Geo = new CylinderGeometry(0.16, 0.235, L1, 22, 1, true).rotateX(HALF_PI).translate(0, 0, L1 / 2).scale(0.72, 1, 1);
    const seg1 = new Mesh(seg1Geo, neckMat);
    seg1.castShadow = seg1.receiveShadow = true;
    this.neck1.add(seg1);
    this.geometries.push(seg1Geo);

    this.neck2.position.set(0, 0, L1);
    this.neck1.add(this.neck2);
    this.keep(
      new Parts()
        .add(S.ball, coat, mtx(0, 0, 0, 0, 0, 0, 0.118, 0.16, 0.16))
        .add(new CylinderGeometry(0.115, 0.16, L2, 16, 1, true).rotateX(HALF_PI).translate(0, 0, L2 / 2), coat, mtx(0, 0, 0, 0, 0, 0, 0.72, 1, 1))
        .build(this.neck2),
    );

    // ---- head with halter ----
    this.head.position.set(0, 0, L2);
    this.neck2.add(this.head);
    const h = new Parts()
      .add(S.ball, coat, mtx(0, 0, 0, 0, 0, 0, 0.095, 0.12, 0.12))
      .add(S.ball, coat, mtx(0, 0.05, 0.08, 0, 0, 0, 0.115, 0.13, 0.16)) // skull
      .add(S.ball, coat, mtx(0, -0.035, 0.18, 0, 0, 0, 0.1, 0.1, 0.16)) // cheeks
      .add(new CylinderGeometry(0.07, 0.095, 0.34, 14).rotateX(HALF_PI), coat, mtx(0, 0, 0.36, 0, 0, 0, 0.85, 1, 1)) // snout
      .add(S.ball, coat, mtx(0, -0.005, 0.53, 0, 0, 0, 0.075, 0.08, 0.09)) // muzzle
      .add(S.ball, coat, mtx(0, -0.055, 0.52, 0, 0, 0, 0.066, 0.045, 0.075)) // upper lip
      .add(S.ball, coat, mtx(0, -0.09, 0.45, 0, 0, 0, 0.05, 0.035, 0.075)) // lower lip
      .add(S.torus, accent, mtx(0, 0, 0.37, 0, 0, 0, 0.075, 0.088, 0.25)) // noseband
      .add(S.torus, accent, mtx(0, 0.03, 0.06, 0.35, 0, 0, 0.12, 0.145, 0.2)) // headstall
      .add(S.ball, accent, mtx(0, 0.18, 0.05, 0, 0, 0, 0.045)) // pom-pom
      .add(S.ball, accent, mtx(0, -0.12, 0.37, 0, 0, 0, 0.03, 0.05, 0.03)); // tassel
    for (const sx of [-1, 1]) {
      h.add(S.ear, coat, mtx(0.085 * sx, 0.165, 0, -0.35, 0, -0.55 * sx))
        .add(S.smallBall, S.eyeMat, mtx(0.1 * sx, 0.075, 0.135, 0, 0, 0, 0.026))
        .add(S.ball, coat, mtx(0.088 * sx, 0.11, 0.125, 0, 0, 0, 0.04, 0.022, 0.05)) // brow
        .add(S.smallBall, S.darkMat, mtx(0.038 * sx, 0.02, 0.612, 0, 0, 0, 0.012, 0.008, 0.02)) // nostril
        .add(S.box, accent, between(new Vector3(0.088 * sx, -0.03, 0.07), new Vector3(0.078 * sx, -0.005, 0.37), 0.012, 0.03));
    }
    this.keep(h.build(this.head));

    // ---- tail ----
    this.tail.position.set(0, 1.95, -0.88);
    this.body.add(this.tail);
    this.keep(
      new Parts()
        .add(new CylinderGeometry(0.03, 0.05, 0.5, 8).translate(0, -0.25, 0), coat, mtx(0, 0, 0))
        .add(S.ball, tuft, mtx(0, -0.52, 0, 0, 0, 0, 0.05, 0.12, 0.05))
        .build(this.tail),
    );

    // ---- legs: long and thin, padded feet ----
    const addLeg = (front: boolean, sx: number, gallopOff: number, paceOff: number) => {
      const hip = new Group();
      const knee = new Group();
      const up = new Parts();
      if (front) {
        hip.position.set(0.2 * sx, 1.6, 0.5);
        up.add(S.ball, coat, mtx(0, -0.06, 0, 0, 0, 0, 0.12, 0.2, 0.15)).add(
          new CylinderGeometry(0.062, 0.12, 0.78, 10).translate(0, -0.39, 0),
          coat,
          mtx(0, 0, 0, 0, 0, 0, 0.85, 1, 1.1),
        );
        knee.position.y = -0.78;
      } else {
        hip.position.set(0.19 * sx, 1.64, -0.56);
        up.add(S.ball, coat, mtx(0, -0.18, 0.02, 0, 0, 0, 0.13, 0.28, 0.19)).add(
          new CylinderGeometry(0.062, 0.16, 0.86, 10).translate(0, -0.43, 0),
          coat,
          mtx(0, 0, 0, 0, 0, 0, 0.8, 1, 1.2),
        );
        knee.position.y = -0.86;
      }
      this.keep(up.build(hip));
      this.keep(
        new Parts()
          .add(S.ball, coat, mtx(0, 0, 0, 0, 0, 0, 0.066, 0.075, 0.072)) // knee / hock
          .add(new CylinderGeometry(0.043, 0.052, 0.66, 8).translate(0, -0.33, 0), coat, mtx(0, 0, 0))
          .add(S.ball, coat, mtx(0, -0.66, 0.005, 0, 0, 0, 0.05, 0.055, 0.056)) // fetlock
          .add(S.cyl, coat, between(new Vector3(0, -0.66, 0), new Vector3(0, -0.75, 0.06), 0.045))
          .add(S.ball, S.padMat, mtx(0, -0.77, 0.05, 0, 0, 0, 0.1, 0.04, 0.13))
          .build(knee),
      );
      hip.add(knee);
      this.body.add(hip);
      this.legs.push({ hip, knee, front, gallopOff, paceOff, hipBase: front ? 0 : 0.3, kneeBase: front ? 0 : -0.3, lastP: 0 });
    };
    // gallop: transverse, hind then fore; pace: both legs on one side together
    addLeg(false, 1, 0.0, 0.0);
    addLeg(false, -1, 0.1, 0.5);
    addLeg(true, 1, 0.46, 0.06);
    addLeg(true, -1, 0.57, 0.56);
  }

  private own<T extends Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  private keep(meshes: Mesh[]) {
    for (const m of meshes) this.geometries.push(m.geometry);
  }

  /** Reaction to the owner's horn: head comes up for a moment. */
  urge() {
    this.urgeT = 1;
  }

  /** Advance animation. Returns how many feet struck the ground this frame (for sound). */
  update(dt: number, speed: number, _effort = 0): number {
    this.time += dt;
    this.urgeT = Math.max(0, this.urgeT - dt * 1.6);
    const g = smoothstep(2.5, 8, speed);
    const freq = speed < 0.05 ? 0 : 0.55 + speed * 0.12;
    this.phase = (this.phase + freq * dt) % 1;
    const ph = this.phase;
    const moving = smoothstep(0, 1.2, speed);
    let footfalls = 0;

    const stance = 0.62 + (0.36 - 0.62) * g;
    for (const leg of this.legs) {
      const off = leg.paceOff + (leg.gallopOff - leg.paceOff) * g;
      const p = (ph + off) % 1;
      if (freq > 0 && p < leg.lastP) footfalls++;
      leg.lastP = p;
      const A = (leg.front ? 0.22 + 0.36 * g : 0.2 + 0.32 * g) * moving;
      const foldAmp = (leg.front ? 0.45 + 1.2 * g : 0.35 + 0.85 * g) * moving;
      let swing: number;
      let fold = 0;
      if (p < stance) {
        swing = -A + (2 * A * p) / stance;
      } else {
        const t = (p - stance) / (1 - stance);
        const e = t * t * (3 - 2 * t);
        swing = A - 2 * A * e;
        fold = Math.sin(Math.PI * t);
      }
      leg.hip.rotation.x = leg.hipBase + swing;
      leg.knee.rotation.x = leg.kneeBase + fold * foldAmp * (leg.front ? 1 : -1);
    }

    const bob = -0.07 * g * Math.cos(TAU * (ph - 0.5)) + 0.02 * (1 - g) * Math.cos(2 * TAU * ph) * Math.min(1, speed);
    this.body.position.y = bob;
    this.body.rotation.x = 0.05 * g * Math.sin(TAU * ph);
    this.body.rotation.z = 0.05 * (1 - g) * moving * Math.sin(TAU * ph); // the pace rolls side to side

    const idle = 1 - smoothstep(0, 1, speed);
    const pump = Math.sin(TAU * ph + 0.9);
    this.neck1.rotation.x = -this.a1 - idle * 0.25 + 0.13 * g * pump - 0.2 * this.urgeT + idle * 0.04 * Math.sin(this.time * 0.6 + this.seed);
    this.neck2.rotation.x = -this.a2 - idle * 0.1 - 0.07 * g * pump;
    this.head.rotation.x = this.headBase + idle * 0.35 - 0.05 * g * pump + 0.12 * this.urgeT;
    this.neck1.rotation.y = idle * 0.18 * Math.sin(this.time * 0.35 + this.seed);
    this.head.rotation.y = idle * 0.12 * Math.sin(this.time * 0.5 + this.seed * 3);
    this.tail.rotation.x = 0.12 + 0.3 * g + 0.1 * Math.sin(TAU * ph + 0.5);
    this.tail.rotation.z = idle * 0.3 * Math.sin(this.time * 1.3 + this.seed);
    return footfalls;
  }

  dispose() {
    this.materials.forEach((m) => m.dispose());
    this.geometries.forEach((g) => g.dispose());
    this.texture.dispose();
    this.root.removeFromParent();
  }
}
