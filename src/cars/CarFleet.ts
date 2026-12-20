import {
  Color,
  DoubleSide,
  Euler,
  Group,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  Vector3,
} from 'three';
import type { Dust } from '../fx/Dust';
import { CARS, CLOTH_COLORS, COURSE, LEFT_ROAD, RACE, RIGHT_ROAD, TRACK, VENUE } from '../config';
import { Crowd, type CrowdSpot } from '../people/Crowd';
import type { PersonAsset } from '../people/PeopleAsset';
import type { Runner } from '../race/Race';
import { clamp } from '../util/parts';
import { buildVariant, buildWheel, detailMaterial, paintMaterial, type CarVariant, type VariantName } from './CarModels';

interface Road {
  lanes: number[]; // lane centre X
  minX: number;
  maxX: number;
}

export interface Car {
  variant: CarVariant;
  slot: number; // index within the variant's instanced meshes
  wheelSlot: number; // first of four wheel instances
  color: Color;
  road: Road | null; // null = parked
  lane: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  speed: number;
  accel: number;
  laneTimer: number;
  follow: Runner | null;
  offset: number; // metres ahead (+) / behind (-) of the camel it follows
  startDelay: number;
  weave: number;
  spin: number;
  dustAcc: number;
  isPlayer: boolean;
  /** Flag instance, or -1. */
  flagSlot: number;
  /** First rider spot in the riders crowd, or -1, and how many ride in this car. */
  riderSlot: number;
  riderCount: number;
}

export interface FleetContext {
  started: boolean;
  time: number;
  startZ: number;
  /** 0 → 1 as the leader approaches the line; >1 once someone has finished. */
  excitement: number;
}

const PAINTS: [string, number][] = [
  ['#f5f5f3', 0.46], ['#ece8df', 0.14], ['#c2c5c9', 0.1], ['#d2c0a2', 0.08], ['#17181a', 0.08], ['#5a5e63', 0.06], ['#6d1f23', 0.04], ['#23324a', 0.04],
];
function pickPaint(): Color {
  let r = Math.random();
  for (const [c, w] of PAINTS) {
    if ((r -= w) <= 0) return new Color(c);
  }
  return new Color(PAINTS[0][0]);
}
function pickVariant(parked: boolean): VariantName {
  const r = Math.random();
  if (r < (parked ? 0.14 : 0.06)) return 'sedan';
  if (r < (parked ? 0.4 : 0.26)) return 'suv';
  if (r < (parked ? 0.62 : 0.44)) return 'patrol';
  return r < (parked ? 0.92 : 0.7) ? 'pickup' : 'crew';
}

// ------------------------------------------------------------------ fleet

const _m = new Matrix4();
const _w = new Matrix4();
const _l = new Matrix4();
const _q = new Quaternion();
const _e = new Euler(0, 0, 0, 'YXZ');
const _p = new Vector3();
const _s = new Vector3(1, 1, 1);
const _r = new Matrix4();
const _f = new Matrix4();
const FLIP = new Matrix4().makeRotationY(Math.PI);

/**
 * Owners' cars: driving alongside the race on both roads, plus cars parked at the finish.
 * Everything is instanced: one draw call per variant for paint and for detail, one for all wheels.
 */
/** Cars further than this from the camera are not drawn (metres). */
const CULL_DIST = 230;
const ZERO = new Matrix4().makeScale(0, 0, 0);

export class CarFleet {
  readonly group = new Group();
  readonly cars: Car[] = []; // driving
  readonly parked: Car[] = [];
  playerCar!: Car;
  onHonk?: (car: Car) => void;
  private readonly roads: { left: Road; right: Road };
  private readonly meshes = new Map<VariantName, { paint: InstancedMesh; detail: InstancedMesh }>();
  private readonly wheelMesh: InstancedMesh;
  private readonly flags: InstancedMesh;
  private readonly flagTime = { value: 0 };
  /** Supporters standing in the crew pickups' beds. */
  private readonly riders: Crowd | null = null;
  private readonly riderLocal: Matrix4[] = [];
  private time = 0;

  constructor(people: PersonAsset[] = [], parkedCount: number = CARS.parked) {
    const lanes = (inner: number, dir: number, width: number, n: number) => Array.from({ length: n }, (_, i) => inner + dir * (((i + 0.5) / n) * width));
    const L = TRACK.leftRoad;
    const R = TRACK.rightRoad;
    this.roads = {
      left: { lanes: lanes(LEFT_ROAD.inner, 1, L.width, L.lanes), minX: LEFT_ROAD.inner + 1.3, maxX: LEFT_ROAD.outer - 1.3 },
      right: { lanes: lanes(RIGHT_ROAD.inner, -1, R.width, R.lanes), minX: RIGHT_ROAD.outer + 1.3, maxX: RIGHT_ROAD.inner - 1.3 },
    };

    // decide every car's variant first so the instanced meshes can be sized exactly
    const plan: { v: VariantName; road: Road | null }[] = [];
    plan.push({ v: (['suv', 'patrol', 'pickup'] as const)[(Math.random() * 3) | 0], road: this.roads.left }); // the player's own car
    for (let i = 1; i < CARS.left; i++) plan.push({ v: pickVariant(false), road: this.roads.left });
    for (let i = 0; i < CARS.right; i++) plan.push({ v: pickVariant(false), road: this.roads.right });
    for (let i = 0; i < parkedCount; i++) plan.push({ v: pickVariant(true), road: null });

    const counts = new Map<VariantName, number>();
    for (const p of plan) counts.set(p.v, (counts.get(p.v) ?? 0) + 1);
    const variants = new Map<VariantName, CarVariant>();
    const paintMat = paintMaterial();
    const detailMat = detailMaterial();
    for (const [name, n] of counts) {
      const v = buildVariant(name);
      variants.set(name, v);
      const paint = new InstancedMesh(v.paint, paintMat, n);
      const detail = new InstancedMesh(v.detail, detailMat, n);
      for (const im of [paint, detail]) {
        im.castShadow = im.receiveShadow = true;
        im.frustumCulled = false; // instances move every frame
        this.group.add(im);
      }
      this.meshes.set(name, { paint, detail });
    }
    this.wheelMesh = new InstancedMesh(buildWheel(), detailMat, plan.length * 4);
    this.wheelMesh.castShadow = true;
    this.wheelMesh.frustumCulled = false;
    this.group.add(this.wheelMesh);

    // flags (pickups fly the colours of the camel they follow) and supporters riding in the crew pickups
    const flagCount = plan.filter((p) => variants.get(p.v)!.flag).length;
    const flagMat = new MeshStandardMaterial({ roughness: 0.8, side: DoubleSide });
    flagMat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.flagTime;
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float fa = max(0.0, -position.z);
        float fph = instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 0.3;
        transformed.x += sin(uTime * 9.0 - fa * 7.0 + fph) * 0.12 * fa;
        transformed.y += cos(uTime * 6.0 - fa * 5.0 + fph) * 0.04 * fa;`,
      );
    };
    flagMat.customProgramCacheKey = () => 'car-flag';
    this.flags = new InstancedMesh(new PlaneGeometry(0.95, 0.6, 10, 2).translate(0.475, -0.3, 0).rotateY(Math.PI / 2), flagMat, Math.max(1, flagCount));
    this.flags.count = flagCount;
    this.flags.castShadow = true;
    this.flags.frustumCulled = false;
    this.group.add(this.flags);
    const riderSpots: CrowdSpot[] = [];

    const used = new Map<VariantName, number>();
    let flagSlot = 0;
    plan.forEach((p, i) => {
      const slot = used.get(p.v) ?? 0;
      used.set(p.v, slot + 1);
      const car: Car = {
        variant: variants.get(p.v)!,
        slot,
        wheelSlot: i * 4,
        color: pickPaint(),
        road: p.road,
        lane: 0,
        x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0,
        speed: 0, accel: 0, laneTimer: 0,
        follow: null, offset: 0, startDelay: 0,
        weave: Math.random() * 100,
        spin: Math.random() * 6,
        dustAcc: 0,
        isPlayer: i === 0,
        flagSlot: -1,
        riderSlot: -1,
        riderCount: 0,
      };
      const v = car.variant;
      if (v.flag) {
        car.flagSlot = flagSlot++;
        this.flags.setColorAt(car.flagSlot, new Color(CLOTH_COLORS[(Math.random() * CLOTH_COLORS.length) | 0][0]));
      }
      if (people.length && v.riders.length && p.road) {
        car.riderSlot = riderSpots.length;
        const n = 2 + ((Math.random() * 2) | 0);
        car.riderCount = n;
        for (let k = 0; k < n; k++) {
          const [x, y, z] = v.riders[k];
          const yaw = (x > 0 ? 1 : -1) * (Math.PI / 2) * (0.5 + Math.random() * 0.5); // face the course side
          riderSpots.push({ x, y, z, yaw, model: Math.random() < 0.8 ? 0 : 1 });
          this.riderLocal.push(new Matrix4().compose(_p.set(x, y, z), _q.setFromEuler(_e.set(0, yaw, 0, 'YXZ')), _s.set(1, 1, 1)));
        }
      }
      this.meshes.get(p.v)!.paint.setColorAt(slot, car.color);
      (p.road ? this.cars : this.parked).push(car);
    });
    if (riderSpots.length) {
      this.riders = new Crowd(people, 'ride', riderSpots, { shadows: true, behaviours: ['cheer', 'wave', 'clap'] });
      this.group.add(this.riders.group);
    }
    this.playerCar = this.cars[0];
    this.placeParked();
  }

  /** Rows in the car park beyond the right-hand road, nose to the course; overflow beyond the left berm past the stands. */
  private placeParked() {
    const P = VENUE.park;
    const slots: [number, number, number][] = [];
    for (let row = 0; row < 4; row++) {
      const x = P.x0 - 6.2 - row * 7.4;
      if (x - 2.6 < P.x1) break;
      for (let z = P.z0 + 3; z < P.z1 - 2; z += 3.1) slots.push([x, z, Math.PI / 2]);
    }
    const oz = VENUE.area.z1 + 8;
    for (let row = 0; row < 2; row++) for (let z = oz; z < oz + 30; z += 3.1) slots.push([LEFT_ROAD.outer + 11 + row * 7.4, z, -Math.PI / 2]);
    // fill the front rows first, leaving random gaps
    const order = slots.map((s, i) => ({ i, k: (s[1] >= oz && s[0] > 0 ? 2 : 0) + Math.abs(s[0] - P.x0) / 30 + Math.random() * 0.9 })).sort((a, b) => a.k - b.k);
    this.parked.forEach((c, n) => {
      const [x, z, yaw] = slots[order[n % order.length].i];
      c.x = x + (Math.random() - 0.5) * 0.5;
      c.z = z + (Math.random() - 0.5) * 0.4;
      c.yaw = yaw + (Math.random() - 0.5) * 0.12;
      c.spin = Math.random() * 6;
    });
  }

  /** Assign each driving car to a camel and line the cars up behind the start. */
  setup(runners: Runner[], player: Runner, startZ: number) {
    const rows = new Map<Road, number>();
    for (const c of this.cars) {
      const road = c.road!;
      const n = road.lanes.length;
      const k = rows.get(road) ?? 0;
      rows.set(road, k + 1);
      c.lane = k % n; // the player's car is first on the left road: lane 0, next to the rail
      const row = Math.floor(k / n);
      c.x = road.lanes[c.lane] + (Math.random() - 0.5) * 0.8;
      c.z = startZ - 6 - row * 10 - Math.random() * 3;
      c.yaw = (Math.random() - 0.5) * 0.08;
      c.speed = c.accel = c.pitch = c.roll = 0;
      c.laneTimer = 2 + Math.random() * 2;
      c.offset = c.isPlayer ? -4 : -18 + Math.random() * 28; // mostly alongside, some ahead, some trailing
      c.startDelay = c.isPlayer ? 0.4 : 0.4 + Math.random() * 1.6;
    }
    // one owner's car per camel: the player's car follows the player; the rest take the other camels,
    // the left road's cars those nearest the left rail and the right road's the rest
    const others = runners.filter((r) => r !== player).sort((a, b) => a.lateral - b.lateral);
    const queue = [
      ...this.cars.filter((c) => !c.isPlayer && c.road === this.roads.left),
      ...this.cars.filter((c) => c.road === this.roads.right),
    ];
    this.playerCar.follow = player;
    queue.forEach((c, i) => (c.follow = others[i % Math.max(1, others.length)] ?? player));
    for (const c of this.cars) this.paintFlag(c);
  }

  /** The player picked another camel: the player's car swaps camels with the car that was following it. */
  setPlayer(player: Runner) {
    const prev = this.playerCar.follow;
    const other = this.cars.find((c) => c !== this.playerCar && c.follow === player);
    if (other && prev) {
      other.follow = prev;
      this.paintFlag(other);
    }
    this.playerCar.follow = player;
    this.paintFlag(this.playerCar);
  }

  /** Each car flies its camel's colours. */
  private paintFlag(c: Car) {
    if (c.flagSlot >= 0 && c.follow) this.flags.setColorAt(c.flagSlot, new Color(c.follow.def.look.cloth));
  }

  update(dt: number, ctx: FleetContext, dust: Dust, cam?: Vector3, look?: Vector3) {
    this.time += dt;
    this.flagTime.value = this.time;
    const t = this.time;
    for (const c of this.cars) this.drive(c, dt, ctx);
    this.separate();
    for (const c of this.cars) {
      // ride: bumps scale with speed, a little idle shake
      const sp = Math.min(1, c.speed / 10);
      c.y = 0.025 * Math.sin(t * 11 + c.weave * 7) * sp + 0.01 * Math.sin(t * 23 + c.weave) * sp + 0.004 * Math.sin(t * 40 + c.weave);
      c.pitch += (-0.012 * c.accel - c.pitch) * Math.min(1, dt * 4);
      c.roll = 0.012 * Math.sin(t * 6.5 + c.weave * 3) * sp;
      c.spin += (c.speed / c.variant.wheelR) * dt;
      if (c.speed > 2.5) this.kickDust(c, dt, dust);
      if (!c.isPlayer && ctx.started) {
        const rate = ctx.excitement > 1 ? 0.035 : ctx.excitement > 0.7 ? 0.018 : 0.002;
        if (Math.random() < rate * dt) this.onHonk?.(c);
      }
    }
    this.writeMatrices(cam);
    if (this.riders && cam && look) this.riders.update(this.time, ctx.started ? 0.55 + 0.45 * Math.min(1, ctx.excitement) : 0.25, look, cam, true);
  }

  private drive(c: Car, dt: number, ctx: FleetContext) {
    const road = c.road!;
    const f = c.follow!;
    let want = 0;
    if (ctx.started && ctx.time > c.startDelay) {
      const tz = ctx.startZ + f.dist - RACE.nose + c.offset;
      want = f.speed + clamp((tz - c.z) * 0.5, -5, 7);
    }
    const ahead = this.nearestAhead(c, 16);
    let v = want;
    if (ahead) v = Math.min(v, ahead.car.speed + (ahead.gap - 8) * 0.9);
    // don't drive off the end of the road
    v = Math.min(v, Math.max(0, (COURSE.zMax - 20 - c.z) * 0.4));
    v = clamp(v, 0, 24);

    // stuck behind someone? look for a gap in the next lane
    c.laneTimer -= dt;
    if (ahead && want - v > 1.5 && c.laneTimer <= 0 && !c.isPlayer) {
      const tries = Math.random() < 0.5 ? [1, -1] : [-1, 1];
      for (const d of tries) {
        const l = c.lane + d;
        if (l >= 0 && l < road.lanes.length && this.laneClear(c, road.lanes[l])) {
          c.lane = l;
          break;
        }
      }
      c.laneTimer = 1.5 + Math.random() * 2;
    }

    const dv = v - c.speed;
    const a = dv > 0 ? Math.min(dv, 4.5 * dt) : Math.max(dv, -8 * dt);
    c.accel = dt > 0 ? a / dt : 0;
    c.speed += a;
    c.z += c.speed * dt;

    const tx = clamp(road.lanes[c.lane] + Math.sin(this.time * 0.25 + c.weave) * 0.7, road.minX, road.maxX);
    const moving = Math.min(1, c.speed / 3);
    const vx = clamp((tx - c.x) * 1.2, -2.5, 2.5) * moving;
    c.x += vx * dt;
    const yawT = Math.atan2(vx, Math.max(c.speed, 2));
    c.yaw += (yawT - c.yaw) * Math.min(1, dt * 4);
  }

  private nearestAhead(c: Car, range: number): { car: Car; gap: number } | null {
    let best: Car | null = null;
    let gap = range;
    const lx = c.road!.lanes[c.lane];
    for (const o of this.cars) {
      if (o === c || o.road !== c.road) continue;
      const g = o.z - c.z;
      if (g <= 0 || g >= gap) continue;
      if (Math.abs(o.x - c.x) > 2.4 && Math.abs(o.x - lx) > 2.4) continue;
      best = o;
      gap = g;
    }
    return best ? { car: best, gap } : null;
  }

  private laneClear(c: Car, lx: number): boolean {
    for (const o of this.cars) {
      if (o === c || o.road !== c.road) continue;
      const g = o.z - c.z;
      if (g > -9 && g < 12 && Math.abs(o.x - lx) < 2.6) return false;
    }
    return true;
  }

  /** Hard constraint so cars never drive through each other. */
  private separate() {
    const cs = this.cars;
    for (let i = 0; i < cs.length; i++) {
      for (let j = i + 1; j < cs.length; j++) {
        const a = cs[i];
        const b = cs[j];
        if (a.road !== b.road || Math.abs(a.x - b.x) > 2.1) continue;
        const g = a.z - b.z;
        if (Math.abs(g) >= 5.2) continue;
        const [front, back] = g >= 0 ? [a, b] : [b, a];
        back.z = front.z - 5.2;
        back.speed = Math.min(back.speed, front.speed);
      }
    }
  }

  private kickDust(c: Car, dt: number, dust: Dust) {
    c.dustAcc += c.speed * 0.3 * dt; // asphalt: only a little sand blows off the wheels
    const fx = Math.sin(c.yaw);
    const fz = Math.cos(c.yaw);
    const back = c.variant.rear - 0.3;
    while (c.dustAcc >= 1) {
      c.dustAcc -= 1;
      const side = (Math.random() < 0.5 ? -1 : 1) * 0.85;
      const k = c.speed * (0.12 + Math.random() * 0.18);
      dust.emit(
        c.x + fx * back + fz * side,
        0.7,
        c.z + fz * back - fx * side,
        -fx * k + (Math.random() - 0.5) * 1.6,
        0.8 + Math.random() * 1.2,
        -fz * k + (Math.random() - 0.5) * 1.6,
        2.0 + Math.random() * 1.8,
        2.4 + Math.random() * 2.0,
      );
    }
  }

  /**
   * Writes the instance buffers. Cars further than CULL_DIST from the camera are left out
   * entirely (each variant's visible cars are packed into the first slots and `count` trimmed),
   * so the GPU never processes their ~5k triangles in the colour or the shadow pass.
   */
  private writeMatrices(cam?: Vector3) {
    const packed = new Map<VariantName, number>();
    let wheels = 0;
    for (const c of [...this.cars, ...this.parked]) {
      _q.setFromEuler(_e.set(c.pitch, c.yaw, c.roll, 'YXZ'));
      _m.compose(_p.set(c.x, c.y, c.z), _q, _s);
      const far = !!cam && Math.hypot(c.x - cam.x, c.z - cam.z) > CULL_DIST;
      if (far) {
        // flags and riders keep fixed slots: shrink them away instead
        if (c.flagSlot >= 0) this.flags.setMatrixAt(c.flagSlot, ZERO);
        if (this.riders && c.riderSlot >= 0) for (let k = 0; k < c.riderCount; k++) this.riders.setMatrix(c.riderSlot + k, ZERO);
        continue;
      }
      const mm = this.meshes.get(c.variant.name)!;
      const slot = packed.get(c.variant.name) ?? 0;
      packed.set(c.variant.name, slot + 1);
      mm.paint.setMatrixAt(slot, _m);
      mm.detail.setMatrixAt(slot, _m);
      mm.paint.setColorAt(slot, c.color);
      const r = c.variant.wheelR;
      c.variant.wheels.forEach(([wx, wz], k) => {
        // the alloy faces +X: turn the right-hand wheels round so every rim faces out
        _l.makeRotationX(wx < 0 ? -c.spin : c.spin);
        if (wx < 0) _l.premultiply(FLIP);
        _l.scale(_p.set(r, r, r)).setPosition(wx, r, wz);
        _w.multiplyMatrices(_m, _l);
        this.wheelMesh.setMatrixAt(wheels++, _w);
      });
      const fl = c.variant.flag;
      if (fl && c.flagSlot >= 0) {
        _f.makeTranslation(fl[0], fl[1], fl[2]);
        this.flags.setMatrixAt(c.flagSlot, _r.multiplyMatrices(_m, _f));
      }
      if (this.riders && c.riderSlot >= 0) {
        for (let k = 0; k < c.riderCount; k++) {
          const slot = c.riderSlot + k;
          this.riders.setMatrix(slot, _r.multiplyMatrices(_m, this.riderLocal[slot]));
        }
      }
    }
    this.flags.instanceMatrix.needsUpdate = true;
    if (this.flags.instanceColor) this.flags.instanceColor.needsUpdate = true;
    for (const [name, { paint, detail }] of this.meshes) {
      paint.count = detail.count = packed.get(name) ?? 0;
      paint.instanceMatrix.needsUpdate = true;
      detail.instanceMatrix.needsUpdate = true;
      if (paint.instanceColor) paint.instanceColor.needsUpdate = true;
    }
    this.wheelMesh.count = wheels;
    this.wheelMesh.instanceMatrix.needsUpdate = true;
  }

  /** Engine noise level for a listener: 0..1. */
  engineLevel(listener: Vector3): number {
    let near = 0;
    for (const c of this.cars) {
      const d = Math.hypot(c.x - listener.x, c.z - listener.z);
      near += Math.max(0, 1 - d / 70) * (0.25 + Math.min(1, c.speed / 14));
    }
    return Math.min(1, near / 5);
  }
}
