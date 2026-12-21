import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  LatheGeometry,
  Matrix4,
  MeshStandardMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector2,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mtx } from '../util/parts';

/**
 * A full-size SUV and an extended-cab pickup. Bodies are lofted from rounded cross-sections, so panels are
 * smooth and catch the sky in their clear-coat; wheel arches are cut into the body; details (glass,
 * lights, chrome, plastics) carry per-vertex roughness / metalness / glow so one material draws them all.
 * Local space: +Z forward, +Y up, origin on the ground between the axles.
 */

export type VariantName = 'suv' | 'pickup';

export interface CarVariant {
  name: VariantName;
  /** Painted panels: takes the per-car colour. */
  paint: BufferGeometry;
  /** Everything else: colour + aRM (roughness, metalness, glow) per vertex. */
  detail: BufferGeometry;
  wheelR: number;
  /** (x, z) of each wheel centre. */
  wheels: [number, number][];
  /** z of the rear axle, for dust. */
  rear: number;
  /** Where supporters stand (pickups): x, y (bed floor), z. */
  riders: [number, number, number][];
  /** Flag pole top, if the variant flies a flag. */
  flag: [number, number, number] | null;
}

// ------------------------------------------------------------------ lofting

interface Sec {
  z: number;
  y0: number;
  y1: number;
  /** Half width at the bottom corners / at the top corners (tumblehome). */
  w: number;
  wt: number;
  rb: number;
  rt: number;
}

/** Rounded trapezoid, clockwise seen from the front (+Z): top centre → right → bottom → left. */
function ring(s: Sec): [number, number][] {
  const h = Math.max(0.002, s.y1 - s.y0);
  const rt = Math.max(0.001, Math.min(s.rt, h * 0.5, s.wt * 0.9));
  const rb = Math.max(0.001, Math.min(s.rb, h * 0.5, s.w * 0.9));
  const N = 4;
  const right: [number, number][] = [[0, s.y1]];
  for (let i = 0; i <= N; i++) {
    const a = (Math.PI / 2) * (1 - i / N);
    right.push([s.wt - rt + rt * Math.cos(a), s.y1 - rt + rt * Math.sin(a)]);
  }
  for (let i = 0; i <= N; i++) {
    const a = (-Math.PI / 2) * (i / N);
    right.push([s.w - rb + rb * Math.cos(a), s.y0 + rb + rb * Math.sin(a)]);
  }
  right.push([0, s.y0]);
  const left = right.slice(1, -1).reverse().map(([x, y]) => [-x, y] as [number, number]);
  return [...right, ...left];
}

/** Skin through the sections (sorted by z), with flat caps at both ends. */
function loft(secs: Sec[], capBack = true, capFront = true): BufferGeometry {
  const ss = [...secs].sort((a, b) => a.z - b.z);
  const rings = ss.map(ring);
  const M = rings[0].length;
  const pos: number[] = [];
  const idx: number[] = [];
  rings.forEach((r, i) => r.forEach(([x, y]) => pos.push(x, y, ss[i].z)));
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < M; j++) {
      const a0 = i * M + j;
      const a1 = i * M + ((j + 1) % M);
      const b0 = (i + 1) * M + j;
      const b1 = (i + 1) * M + ((j + 1) % M);
      idx.push(a0, b0, a1, a1, b0, b1);
    }
  }
  const cap = (i: number, front: boolean) => {
    const base = pos.length / 3;
    const r = rings[i];
    const cy = r.reduce((s, p) => s + p[1], 0) / M;
    pos.push(0, cy, ss[i].z);
    r.forEach(([x, y]) => pos.push(x, y, ss[i].z));
    for (let j = 0; j < M; j++) {
      const p0 = base + 1 + j;
      const p1 = base + 1 + ((j + 1) % M);
      if (front) idx.push(base, p1, p0);
      else idx.push(base, p0, p1);
    }
  };
  if (capBack) cap(0, false);
  if (capFront) cap(rings.length - 1, true);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

interface BodySpec {
  zF: number;
  zR: number;
  W: number;
  wheelY: number;
  axles: [number, number];
  archR: number;
  sill: number;
  bumperF: number;
  bumperR: number;
  /** Top of the body along z (hood, belt line, bed floor...). */
  top: (z: number) => number;
  /** Plan-view corner rounding: [inset at the face, length] front and rear. */
  nose: [number, number];
  tail: [number, number];
  /** Extra z samples (steps in the top line). */
  breaks?: number[];
}

/** Lower body sections: arches cut around the wheels, rounded corners in plan. */
function lowerBody(s: BodySpec): Sec[] {
  const zs: number[] = [];
  for (let z = s.zR; z <= s.zF + 1e-6; z += 0.22) zs.push(z);
  for (const ax of s.axles) for (let k = -10; k <= 10; k++) zs.push(ax + (k / 10) * s.archR * 1.02);
  for (let k = 0; k <= 6; k++) {
    const t = Math.sin((k / 6) * (Math.PI / 2));
    zs.push(s.zF - s.nose[1] * (1 - t), s.zR + s.tail[1] * (1 - t));
  }
  for (const b of s.breaks ?? []) zs.push(b);
  zs.push(s.zF, s.zR);
  const sorted = [...new Set(zs.map((z) => Math.round(Math.min(s.zF, Math.max(s.zR, z)) * 1000) / 1000))].sort((a, b) => a - b);
  const archF = s.axles[0] + s.archR;
  const archB = s.axles[1] - s.archR;
  return sorted.map((z) => {
    let y0 = s.sill;
    if (z > archF) y0 = lerp(s.sill, s.bumperF, clamp01((z - archF) / (s.zF - archF)));
    if (z < archB) y0 = lerp(s.sill, s.bumperR, clamp01((archB - z) / (archB - s.zR)));
    for (const ax of s.axles) {
      const dz = z - ax;
      if (Math.abs(dz) < s.archR) y0 = Math.max(y0, s.wheelY + Math.sqrt(s.archR * s.archR - dz * dz));
    }
    let w = s.W;
    const tf = clamp01((z - (s.zF - s.nose[1])) / s.nose[1]);
    const tb = clamp01((s.zR + s.tail[1] - z) / s.tail[1]);
    w -= s.nose[0] * (1 - Math.sqrt(1 - tf * tf));
    w -= s.tail[0] * (1 - Math.sqrt(1 - tb * tb));
    const y1 = s.top(z);
    return { z, y0, y1, w, wt: w - 0.03, rb: 0.07, rt: 0.13 };
  });
}

/** Cabin sections from a side profile [z, top] over the belt line, with tumblehome. */
function greenhouse(profile: [number, number][], belt: number, wB: number, wT: number, grow = 0): Sec[] {
  return profile.map(([z, y1]) => {
    const t = clamp01((y1 - belt) / 0.7);
    return { z, y0: belt, y1: y1 + grow, w: wB + grow, wt: lerp(wB, wT, t) + grow, rb: 0.01, rt: 0.09 };
  });
}

// ------------------------------------------------------------------ detail parts

const BOX = new BoxGeometry(1, 1, 1);
const ROUNDED = new RoundedBoxGeometry(1, 1, 1, 1, 0.16);
const BALL = new SphereGeometry(1, 12, 8);


type RM = [number, number, number];
const GLASS: [string, RM] = ['#0c1014', [0.03, 0, 0]];
const CHROME: [string, RM] = ['#d7dbe0', [0.12, 1, 0]];
const SATIN: [string, RM] = ['#a9aeb4', [0.35, 0.85, 0]];
const PLASTIC: [string, RM] = ['#26272a', [0.62, 0, 0]];
const GLOSS_BLACK: [string, RM] = ['#0d0d0f', [0.12, 0.2, 0]];
const RUBBER: [string, RM] = ['#18181a', [0.88, 0, 0]];
const LENS: [string, RM] = ['#e9eef2', [0.04, 0.7, 0.08]];
const DRL: [string, RM] = ['#fffaf0', [0.2, 0, 2.6]];
const TAIL: [string, RM] = ['#b3121b', [0.08, 0.2, 0.5]];
const AMBER: [string, RM] = ['#e8891c', [0.1, 0.2, 0.25]];
const PLATE: [string, RM] = ['#f2f2ee', [0.4, 0, 0]];
const WELL: [string, RM] = ['#101011', [0.95, 0, 0]];
const LINER: [string, RM] = ['#1f1d1c', [0.85, 0, 0]];

/** One detail piece: transformed, reduced to position/normal, coloured, with roughness/metalness/glow. */
function piece(geo: BufferGeometry, m: Matrix4, [color, rm]: [string, RM]): BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
  g.clearGroups();
  g.applyMatrix4(m);
  const n = g.attributes.position.count;
  const c = new Color(color);
  const col = new Float32Array(n * 3);
  const arm = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    col.set([c.r, c.g, c.b], i * 3);
    arm.set(rm, i * 3);
  }
  g.setAttribute('color', new BufferAttribute(col, 3));
  g.setAttribute('aRM', new BufferAttribute(arm, 3));
  return g;
}

/** Painted panel: position/normal only. */
function panel(geo: BufferGeometry, m = new Matrix4()): BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
  g.clearGroups();
  return g.applyMatrix4(m);
}

/** Inside-out copy (wheel wells are seen from inside). */
function flip(geo: BufferGeometry): BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i += 3) {
    for (const a of Object.values(g.attributes)) {
      const s = a.itemSize;
      for (let k = 0; k < s; k++) {
        const t = a.array[(i + 1) * s + k];
        (a.array as Float32Array)[(i + 1) * s + k] = a.array[(i + 2) * s + k];
        (a.array as Float32Array)[(i + 2) * s + k] = t;
      }
    }
  }
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  return g;
}

function mergeAll(list: BufferGeometry[]): BufferGeometry {
  const out = mergeGeometries(list, false);
  if (!out) throw new Error('car geometry merge failed');
  list.forEach((g) => g.dispose());
  return out;
}

// ------------------------------------------------------------------ variants

export function buildVariant(name: VariantName): CarVariant {
  const P: BufferGeometry[] = [];
  const D: BufferGeometry[] = [];
  const add = (geo: BufferGeometry, m: Matrix4, look: [string, RM]) => D.push(piece(geo, m, look));
  const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number, look: [string, RM], rx = 0, ry = 0, rz = 0) =>
    add(BOX, mtx(x, y, z, rx, ry, rz, sx, sy, sz), look);
  const both = (fn: (s: number) => void) => [1, -1].forEach(fn);

  const pickup = name === 'pickup';
  const W = pickup ? 0.94 : 1.005;
  const wheelR = pickup ? 0.385 : 0.415;
  const zF = pickup ? 2.55 : 2.53;
  const zR = pickup ? -2.72 : -2.57;
  const axles: [number, number] = pickup ? [1.62, -1.58] : [1.56, -1.51];
  const belt = pickup ? 1.18 : 1.27;
  const cabBack = -0.78;
  const bedFloor = 0.91;
  const track = W - 0.135;
  const archR = wheelR + 0.065;

  const hoodBase = 1.04;
  const top = (z: number): number => {
    if (z > hoodBase) {
      // hood falling gently to a rounded nose
      const t = (z - hoodBase) / (zF - hoodBase);
      const hood = lerp(belt - 0.016, belt - 0.095, t * t);
      const round = Math.max(0, z - (zF - 0.12)) / 0.12;
      return hood - 0.06 * round * round;
    }
    if (pickup && z < cabBack) return z > cabBack - 0.02 ? belt : bedFloor;
    const round = Math.max(0, zR + 0.1 - z) / 0.1;
    return belt - 0.05 * round * round;
  };
  P.push(
    panel(
      loft(
        lowerBody({
          zF,
          zR,
          W,
          wheelY: wheelR,
          axles,
          archR,
          sill: pickup ? 0.42 : 0.39,
          bumperF: pickup ? 0.4 : 0.36,
          bumperR: pickup ? 0.49 : 0.45,
          top,
          nose: [0.13, 0.32],
          tail: [0.08, 0.2],
          breaks: pickup ? [cabBack + 0.001, cabBack - 0.021] : [],
        }),
      ),
    ),
  );

  // ---- greenhouse: glass skin, painted roof skin over it, pillars
  const gh: [number, number][] = pickup
    ? [[1.04, belt], [0.7, 1.45], [0.36, 1.71], [0.21, 1.78], [0.04, 1.8], [-0.6, 1.8], [-0.71, 1.75], [-0.77, belt]]
    : [[1.04, belt], [0.68, 1.55], [0.35, 1.78], [0.17, 1.88], [-0.12, 1.91], [-2.15, 1.91], [-2.32, 1.86], [-2.41, 1.67], [-2.51, belt]];
  const wB = W - 0.065;
  const wT = wB - 0.125;
  D.push(piece(loft(greenhouse(gh, belt - 0.06, wB, wT)), new Matrix4(), GLASS)); // sunk into the shoulder: no gap
  const roofY = Math.max(...gh.map((p) => p[1]));
  const roofPts = gh.filter(([, y]) => y > roofY - 0.08);
  const rz0 = Math.min(...roofPts.map((p) => p[0])) - 0.05;
  const rz1 = Math.max(...roofPts.map((p) => p[0])) + 0.05;
  const roofSecs: Sec[] = [];
  for (let k = 0; k <= 6; k++) {
    const z = lerp(rz0, rz1, k / 6);
    const edge = Math.min(z - rz0, rz1 - z);
    const sag = 0.03 * (1 - clamp01(edge / 0.25));
    roofSecs.push({ z, y0: roofY - 0.06 - sag, y1: roofY + 0.018 - sag, w: wT + 0.03, wt: wT - 0.01, rb: 0.01, rt: 0.05 });
  }
  P.push(panel(loft(roofSecs)));
  // pillar helper: a strip on the glass surface between two points of the side profile
  const pillar = (z0: number, y0: number, z1: number, y1: number, width: number, look: [string, RM] | null) =>
    both((s) => {
      // Keep both ends flush with the belt and roof even on the sloped windscreen.
      const strip = BOX.clone();
      const pos = strip.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const t = pos.getY(i) + 0.5;
        const x = s * lerp(wB + 0.006, wT + 0.014, t) + pos.getX(i) * 0.044;
        pos.setXYZ(i, x, lerp(y0 - 0.024, y1 - 0.018, t), lerp(z0, z1, t) + pos.getZ(i) * width);
      }
      strip.computeVertexNormals();
      if (look) add(strip, new Matrix4(), look);
      else P.push(panel(strip));
    });
  const ws = gh[0];
  const wsTop = gh.find(([, y]) => y >= roofY - 0.05)!;
  pillar(ws[0] - 0.02, belt, wsTop[0] + 0.015, roofY - 0.02, 0.115, null); // A
  if (pickup) {
    pillar(-0.15, belt, -0.11, roofY - 0.02, 0.095, null);
    pillar(cabBack + 0.065, belt, cabBack + 0.13, roofY - 0.025, 0.14, null);
  } else {
    pillar(-0.18, belt, -0.24, roofY - 0.02, 0.105, GLOSS_BLACK);
    pillar(-1.39, belt, -1.35, roofY - 0.02, 0.1, GLOSS_BLACK);
    pillar(-2.36, belt, -2.2, roofY - 0.025, 0.28, null);
  }
  // chrome window sill line, door shut lines, handles
  const glassBack = gh[gh.length - 1][0];
  both((s) => {
    box(s * (wB + 0.012), belt + 0.01, (ws[0] + glassBack) / 2, 0.012, 0.022, ws[0] - glassBack - 0.1, CHROME);
    const doors = pickup ? [0.98, -0.15, cabBack] : [0.98, -0.18, -1.39];
    for (const z of doors) {
      const bottom = !pickup && z < -1 ? 0.87 : 0.48;
      box(s * (W - 0.014), (belt + bottom) / 2, z, 0.012, belt - bottom - 0.07, 0.009, PLASTIC, 0, 0, s * 0.05);
    }
    for (const z of pickup ? [0.01] : [-0.02, -1.21]) {
      box(s * (W - 0.021), belt - 0.13, z, 0.052, 0.036, 0.17, pickup ? PLASTIC : CHROME);
    }
    if (!pickup) {
      // Three horizontal louvres in the front wings.
      for (let k = 0; k < 3; k++) box(s * (W - 0.023), belt - 0.14 - k * 0.028, 1.22, 0.038, 0.017, 0.22 - k * 0.028, GLOSS_BLACK);
    }
    // mirrors
    add(ROUNDED, mtx(s * (W + 0.1), belt + 0.08, ws[0] - 0.18, 0, s * 0.12, 0, 0.2, 0.15, 0.11), GLOSS_BLACK);
    if (!pickup) P.push(panel(ROUNDED, mtx(s * (W + 0.12), belt + 0.09, ws[0] - 0.13, 0, 0, 0, 0.225, 0.132, 0.105)));
  });

  // ---- wheel wells, underbody
  for (const ax of axles) {
    const well = flip(new CylinderGeometry(archR - 0.01, archR - 0.01, 2 * W - 0.06, 14, 1, true, 0, Math.PI).rotateZ(Math.PI / 2));
    add(well, mtx(0, wheelR, ax), WELL);
  }
  box(0, wheelR + 0.05, (axles[0] + axles[1]) / 2, 2 * track - 0.35, 0.3, axles[0] - axles[1], WELL);

  // ---- front: grille, lamps, bumper
  const fy = belt - 0.3;
  const faceZ = zF + 0.004;
  const grille = pickup ? 0.96 : 1.065;
  box(0, fy, faceZ, grille, 0.32, 0.036, GLOSS_BLACK);
  for (let k = -2; k <= 2; k++) box(0, fy + k * 0.049, faceZ + 0.02, grille - 0.05, 0.012, 0.016, PLASTIC);
  box(0, fy + 0.157, faceZ + 0.025, grille + 0.075, 0.035, 0.04, CHROME);
  box(0, fy - 0.155, faceZ + 0.025, grille - 0.1, 0.03, 0.04, CHROME);
  both((s) => {
    // Paired swept chrome bars and wraparound headlamps.
    for (const x of [grille / 2 - 0.025, grille / 2 - 0.165]) {
      box(s * x, fy, faceZ + 0.034, 0.074, 0.318, 0.045, CHROME, 0, 0, -s * 0.33);
    }
    const x = grille / 2 + 0.193;
    box(s * x, fy + 0.028, faceZ - 0.035, 0.39, 0.232, 0.09, SATIN, 0, s * 0.23);
    for (const dx of [-0.083, 0.057]) {
      add(BALL, mtx(s * (x + dx), fy + 0.023, faceZ + 0.009 - dx * 0.23, 0, 0, 0, 0.069, 0.071, 0.039), LENS);
    }
    box(s * x, fy - 0.077, faceZ + 0.014, 0.32, 0.018, 0.023, DRL, 0, s * 0.23);
    box(s * (x + 0.168), fy + 0.046, faceZ - 0.046, 0.046, 0.127, 0.079, AMBER, 0, s * 0.3);
    add(BALL, mtx(s * 0.685, 0.55, faceZ + 0.072, 0, 0, 0, 0.077, 0.077, 0.029), PLASTIC);
    add(BALL, mtx(s * 0.685, 0.55, faceZ + 0.091, 0, 0, 0, 0.049, 0.049, 0.022), LENS);
  });
  const bumper = mtx(0, 0.55, faceZ + 0.008, 0, 0, 0, 2 * W - 0.16, 0.225, 0.14);
  if (pickup) add(ROUNDED, bumper, SATIN);
  else P.push(panel(ROUNDED, bumper));
  box(0, 0.46, faceZ + 0.08, 1.02, 0.14, 0.032, PLASTIC);
  box(0, 0.594, faceZ + 0.09, 0.43, 0.132, 0.017, PLATE);

  // ---- rear: lamps, bumper, plate
  const backZ = zR - 0.004;
  both((s) => {
    if (pickup) {
      box(s * (W - 0.1), 1.0, backZ, 0.12, 0.3, 0.05, TAIL);
      box(s * (W - 0.1), 0.82, backZ, 0.12, 0.06, 0.05, LENS);
    } else {
      box(s * (W - 0.14), 1.06, backZ + 0.01, 0.26, 0.18, 0.05, TAIL);
      box(s * (W - 0.14), 0.95, backZ + 0.01, 0.2, 0.04, 0.05, LENS);
    }
  });
  box(0, 0.55, backZ - 0.03, 2 * W - 0.1, 0.18, 0.1, pickup ? SATIN : PLASTIC);
  box(0, 0.78, backZ - 0.008, 0.45, 0.13, 0.02, PLATE);
  if (!pickup) {
    box(0, 1.05, backZ - 0.02, 1.43, 0.055, 0.04, CHROME);
    P.push(panel(ROUNDED, mtx(0, roofY - 0.045, -2.33, 0, 0, 0, 1.64, 0.075, 0.3)));
    box(0, roofY - 0.061, -2.485, 0.49, 0.022, 0.018, TAIL);
  }

  // Running boards and body-coloured wheel arch lips.
  both((s) => {
    box(s * (W - 0.02), 0.366, (axles[0] + axles[1]) / 2, 0.19, 0.047, axles[0] - axles[1] - 2 * archR, SATIN);
    for (const ax of axles) {
      const lip = new TorusGeometry(archR + 0.027, 0.035, 6, 20, Math.PI).rotateY(Math.PI / 2);
      P.push(panel(lip, mtx(s * (W - 0.015), wheelR, ax)));
    }
  });

  // Open bed with a ribbed liner and flush tailgate.
  const riders: [number, number, number][] = [];
  const flag: [number, number, number] | null = null; // no flags on the cars
  if (pickup) {
    const bedLen = cabBack - zR;
    const bz = (cabBack + zR) / 2;
    both((s) => {
      P.push(panel(BOX, mtx(s * (W - 0.035), (bedFloor - 0.14 + belt + 0.02) / 2, bz, 0, 0, 0, 0.07, belt + 0.16 - bedFloor, bedLen)));
      box(s * (W - 0.035), belt + 0.03, bz, 0.09, 0.025, bedLen, PLASTIC);
    });
    P.push(panel(BOX, mtx(0, (bedFloor + belt) / 2, zR + 0.035, 0, 0, 0, 2 * W - 0.07, belt - bedFloor, 0.07))); // tailgate
    P.push(panel(BOX, mtx(0, (bedFloor + belt) / 2, cabBack - 0.03, 0, 0, 0, 2 * W - 0.07, belt - bedFloor, 0.06)));
    box(0, bedFloor + 0.01, bz, 2 * W - 0.14, 0.02, bedLen - 0.14, LINER);
    box(0, belt - 0.08, zR - 0.01, 0.2, 0.05, 0.02, CHROME); // tailgate handle
    for (let k = -5; k <= 5; k++) box(k * 0.15, bedFloor + 0.023, bz, 0.056, 0.014, bedLen - 0.2, LINER);
    riders.push([0.42, bedFloor, cabBack - 0.55], [-0.4, bedFloor, cabBack - 0.95], [0.25, bedFloor, zR + 0.45]);
  }

  return {
    name,
    paint: mergeAll(P),
    detail: mergeAll(D),
    wheelR,
    wheels: [[track, axles[0]], [-track, axles[0]], [track, axles[1]], [-track, axles[1]]],
    rear: axles[1],
    riders,
    flag,
  };
}

/** Unit-radius wheel, axle along X, outer face toward +X: tyre with bulging sidewalls, six-spoke alloy. */
export function buildWheel(): BufferGeometry {
  const prof = [
    [0.6, -0.3], [0.76, -0.335], [0.9, -0.33], [0.975, -0.29], [1.0, -0.22], [1.0, 0.22], [0.975, 0.29], [0.9, 0.33], [0.76, 0.335], [0.6, 0.3],
  ].map(([r, a]) => new Vector2(r, a));
  const parts: BufferGeometry[] = [];
  const tyre = new LatheGeometry(prof, 22).rotateZ(-Math.PI / 2);
  parts.push(piece(tyre, new Matrix4(), RUBBER));
  const disc = (r: number, x: number, len: number, look: [string, RM], seg = 18) =>
    parts.push(piece(new CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2), mtx(x, 0, 0), look));
  disc(0.6, -0.28, 0.02, RUBBER, 12); // inner side closed
  disc(0.58, 0.12, 0.02, ['#1b1c1e', [0.7, 0.3, 0]]); // dark barrel behind the spokes
  disc(0.2, 0.25, 0.08, SATIN, 14); // hub
  disc(0.07, 0.295, 0.02, CHROME, 10); // centre cap
  parts.push(piece(new CylinderGeometry(0.6, 0.6, 0.1, 22, 1, true).rotateZ(Math.PI / 2), mtx(0.24, 0, 0), SATIN)); // rim lip
  const alloy: [string, RM] = ['#d7d9db', [0.28, 0.48, 0]];
  parts.push(piece(new TorusGeometry(0.56, 0.038, 5, 22).rotateY(Math.PI / 2), mtx(0.295, 0, 0), alloy));
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    parts.push(piece(BOX, mtx(0.255, 0.37 * Math.cos(a), 0.37 * Math.sin(a), a, 0, 0, 0.072, 0.42, 0.155), alloy));
  }
  return mergeAll(parts);
}

// ------------------------------------------------------------------ materials

/** Glossy paint, per-car colour, with desert dust on the lower panels (standard material: clear-coat cost a second specular lobe per pixel). */
export function paintMaterial(): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.28, metalness: 0.15 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying float vCarY;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCarY = position.y;');
    sh.fragmentShader = 'varying float vCarY;\n' + sh.fragmentShader
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float dirt = (1.0 - smoothstep(0.36, 0.82, vCarY)) * 0.25;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.6, 0.46, 0.34), dirt);`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.9, dirt);');
  };
  m.customProgramCacheKey = () => 'car-paint';
  return m;
}

/** Vertex-coloured details: roughness, metalness and glow come from the aRM attribute. */
export function detailMaterial(): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute vec3 aRM;\nvarying vec3 vRM;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRM = aRM;');
    sh.fragmentShader = 'varying vec3 vRM;\n' + sh.fragmentShader
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vRM.x;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vRM.y;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vRM.z;');
  };
  m.customProgramCacheKey = () => 'car-detail';
  return m;
}
