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
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { between, mtx } from '../util/parts';

/**
 * Procedural Gulf-desert vehicles: a full-size SUV, a big boxy 4x4 (tall, wide grille, chunky wheels, roof rack,
 * snorkel; generic, no badges), a double-cab pickup (and the same pickup with
 * supporters in the bed), and a saloon. Bodies are lofted from rounded cross-sections, so panels are
 * smooth and catch the sky in their clear-coat; wheel arches are cut into the body; details (glass,
 * lights, chrome, plastics) carry per-vertex roughness / metalness / glow so one material draws them all.
 * Local space: +Z forward, +Y up, origin on the ground between the axles.
 */

export type VariantName = 'suv' | 'patrol' | 'pickup' | 'crew' | 'sedan';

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
  /** Where supporters stand (crew pickups): x, y (bed floor), z. */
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
const BALL = new SphereGeometry(1, 12, 8);
const CYL = new CylinderGeometry(1, 1, 1, 12);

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

  const sedan = name === 'sedan';
  const pickup = name === 'pickup' || name === 'crew';
  const patrol = name === 'patrol';
  const suv = name === 'suv' || patrol; // the 4x4 is a bigger, boxier SUV

  // ---- dimensions
  const W = sedan ? 0.915 : pickup ? 0.955 : patrol ? 1.03 : 0.985;
  const wheelR = sedan ? 0.33 : patrol ? 0.47 : 0.4;
  const zF = sedan ? 2.43 : pickup ? 2.62 : patrol ? 2.62 : 2.47;
  const zR = sedan ? -2.43 : pickup ? -2.68 : patrol ? -2.58 : -2.46;
  const axles: [number, number] = sedan ? [1.42, -1.38] : pickup ? [1.62, -1.58] : patrol ? [1.56, -1.5] : [1.43, -1.42];
  const belt = sedan ? 0.95 : patrol ? 1.34 : 1.2;
  const cabBack = -1.02; // pickups
  const bedFloor = 0.86;
  const track = sedan ? 0.78 : pickup ? 0.8 : patrol ? 0.9 : 0.83;
  const archR = sedan ? 0.41 : patrol ? 0.58 : 0.5;

  // ---- lower body
  const hoodBase = sedan ? 0.86 : 0.98; // windscreen base z
  const top = (z: number): number => {
    if (z > hoodBase) {
      // hood falling gently to a rounded nose
      const t = (z - hoodBase) / (zF - hoodBase);
      const hood = sedan ? lerp(0.92, 0.8, t * t) : patrol ? lerp(belt - 0.02, belt - 0.1, t * t) : lerp(belt - 0.03, pickup ? 1.1 : 1.08, t * t);
      const round = Math.max(0, z - (zF - 0.12)) / 0.12;
      return hood - 0.06 * round * round;
    }
    if (pickup && z < cabBack) return z > cabBack - 0.02 ? belt : bedFloor;
    if (sedan && z < -1.75) return lerp(0.99, 0.94, clamp01((-1.75 - z) / (-1.75 - zR)));
    if (sedan) return lerp(0.95, 0.99, clamp01((hoodBase - z) / (hoodBase + 1.75)));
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
          sill: sedan ? 0.3 : pickup ? 0.5 : patrol ? 0.58 : 0.47,
          bumperF: sedan ? 0.27 : pickup ? 0.46 : patrol ? 0.52 : 0.42,
          bumperR: sedan ? 0.34 : pickup ? 0.55 : patrol ? 0.6 : 0.5,
          top,
          nose: sedan ? [0.2, 0.5] : patrol ? [0.07, 0.18] : [0.16, 0.34],
          tail: sedan ? [0.14, 0.35] : patrol ? [0.05, 0.14] : [0.08, 0.2],
          breaks: pickup ? [cabBack + 0.001, cabBack - 0.021] : [],
        }),
      ),
    ),
  );

  // ---- greenhouse: glass skin, painted roof skin over it, pillars
  const gh: [number, number][] = sedan
    ? [[0.86, 0.95], [0.6, 1.08], [0.3, 1.27], [0.05, 1.4], [-0.15, 1.44], [-0.8, 1.43], [-1.05, 1.38], [-1.35, 1.22], [-1.62, 1.05], [-1.78, 0.96]]
    : pickup
      ? [[0.98, 1.2], [0.72, 1.44], [0.42, 1.7], [0.2, 1.83], [0.05, 1.86], [-0.92, 1.86], [-0.99, 1.8], [-1.01, 1.2]]
      : patrol
        ? [[0.98, 1.34], [0.8, 1.56], [0.58, 1.82], [0.4, 2.0], [0.26, 2.06], [-2.26, 2.06], [-2.38, 2.02], [-2.46, 1.8], [-2.5, 1.34]]
        : [[0.98, 1.2], [0.72, 1.43], [0.42, 1.7], [0.18, 1.86], [0.02, 1.9], [-2.18, 1.9], [-2.3, 1.86], [-2.37, 1.64], [-2.41, 1.2]];
  const wB = sedan ? 0.83 : pickup ? 0.89 : patrol ? 0.965 : 0.915;
  const wT = sedan ? 0.66 : pickup ? 0.75 : patrol ? 0.86 : 0.77;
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
  const sideX = (y: number, grow: number) => lerp(wB, wT, clamp01((y - belt) / 0.7)) + grow;
  const pillar = (z0: number, y0: number, z1: number, y1: number, width: number, look: [string, RM] | null) =>
    both((s) => {
      const a = new Vector3(s * sideX(y0, 0.012), y0, z0);
      const b = new Vector3(s * sideX(y1, 0.012), y1, z1);
      const m = between(a, b, 0.03, width);
      if (look) add(BOX, m, look);
      else P.push(panel(BOX, m));
    });
  const ws = gh[0];
  const wsTop = gh.find(([, y]) => y >= roofY - 0.05)!;
  pillar(ws[0] - 0.02, belt, wsTop[0] + 0.02, roofY - 0.02, 0.09, null); // A
  if (sedan) {
    pillar(-0.32, belt, -0.32, roofY - 0.02, 0.09, GLOSS_BLACK);
    pillar(-1.6, belt + 0.06, -1.0, roofY - 0.05, 0.3, null); // wide C pillar
  } else if (pickup) {
    pillar(-0.42, belt, -0.42, roofY - 0.02, 0.1, GLOSS_BLACK);
    pillar(cabBack + 0.07, belt, cabBack + 0.07, roofY - 0.04, 0.14, null);
  } else {
    pillar(-0.42, belt, -0.42, roofY - 0.02, 0.1, GLOSS_BLACK);
    pillar(-1.42, belt, -1.42, roofY - 0.02, 0.09, GLOSS_BLACK);
    pillar(-2.2, belt, -2.2, roofY - 0.03, 0.34, null); // D pillar
  }
  // chrome window sill line, door shut lines, handles
  const glassBack = gh[gh.length - 1][0];
  both((s) => {
    box(s * (wB + 0.012), belt + 0.01, (ws[0] + glassBack) / 2, 0.012, 0.022, ws[0] - glassBack - 0.1, CHROME);
    const doors = sedan ? [0.85, -0.32, -1.3] : pickup ? [0.95, -0.42, cabBack + 0.02] : [0.95, -0.42, -1.45];
    for (const z of doors) box(s * (W + 0.002), (belt + (sedan ? 0.32 : 0.5)) / 2, z, 0.006, belt - (sedan ? 0.32 : 0.5) - 0.06, 0.008, GLOSS_BLACK);
    for (const z of [doors[0] - 0.55, doors[1] - 0.5]) box(s * (W + 0.008), belt - 0.12, z, 0.02, 0.035, 0.16, CHROME);
    // mirrors
    add(BOX, mtx(s * (W + 0.1), belt + 0.08, ws[0] - 0.18, 0, s * 0.12, 0, 0.2, 0.15, 0.11), GLOSS_BLACK);
    P.push(panel(BALL, mtx(s * (W + 0.12), belt + 0.09, ws[0] - 0.13, 0, 0, 0, 0.12, 0.085, 0.07)));
  });

  // ---- wheel wells, underbody
  for (const ax of axles) {
    const well = flip(new CylinderGeometry(archR - 0.01, archR - 0.01, 2 * W - 0.06, 14, 1, true, 0, Math.PI).rotateZ(Math.PI / 2));
    add(well, mtx(0, wheelR, ax), WELL);
  }
  box(0, wheelR + 0.05, (axles[0] + axles[1]) / 2, 2 * track - 0.35, 0.3, axles[0] - axles[1], WELL);

  // ---- front: grille, lamps, bumper
  const fy = sedan ? 0.62 : patrol ? 0.98 : 0.86;
  const faceZ = zF + 0.004;
  if (sedan) {
    box(0, 0.52, faceZ, 0.78, 0.2, 0.04, GLOSS_BLACK);
    box(0, 0.52, faceZ + 0.006, 0.84, 0.24, 0.02, CHROME);
    both((s) => {
      box(s * 0.6, fy + 0.07, faceZ - 0.06, 0.42, 0.11, 0.12, LENS, 0, s * 0.35);
      box(s * 0.6, fy, faceZ - 0.05, 0.34, 0.02, 0.1, DRL, 0, s * 0.35);
    });
    box(0, 0.33, faceZ, 1.5, 0.12, 0.06, PLASTIC);
    box(0, 0.44, faceZ + 0.01, 0.5, 0.11, 0.01, PLATE);
  } else if (patrol) {
    // tall, wide chrome grille with heavy bars, big square lamps, chunky bumper
    box(0, fy, faceZ, 1.34, 0.44, 0.04, CHROME);
    box(0, fy, faceZ + 0.006, 1.22, 0.36, 0.03, GLOSS_BLACK);
    for (const dy of [-0.12, -0.04, 0.04, 0.12]) box(0, fy + dy, faceZ + 0.022, 1.2, 0.035, 0.02, CHROME);
    box(0, fy, faceZ + 0.024, 0.04, 0.36, 0.02, CHROME);
    both((s) => {
      box(s * 0.82, fy + 0.05, faceZ - 0.02, 0.3, 0.24, 0.06, LENS);
      box(s * 0.82, fy - 0.1, faceZ - 0.005, 0.3, 0.03, 0.04, DRL);
      box(s * (W - 0.02), fy + 0.02, faceZ - 0.14, 0.05, 0.2, 0.22, AMBER);
      box(s * 0.72, 0.64, faceZ + 0.07, 0.18, 0.1, 0.03, LENS); // fog lamps
    });
    box(0, 0.64, faceZ + 0.05, 2 * W - 0.04, 0.28, 0.16, PLASTIC);
    box(0, 0.7, faceZ + 0.135, 0.52, 0.12, 0.01, PLATE);
    box(0, 0.44, faceZ - 0.1, 1.0, 0.07, 0.45, SATIN); // skid plate
  } else {
    box(0, fy, faceZ, 0.98, 0.34, 0.035, CHROME);
    box(0, fy, faceZ + 0.006, 0.88, 0.27, 0.03, GLOSS_BLACK);
    for (const dy of [-0.07, 0, 0.07]) box(0, fy + dy, faceZ + 0.02, 0.86, 0.022, 0.02, CHROME);
    both((s) => {
      box(s * 0.7, fy + 0.03, faceZ - 0.02, 0.36, 0.18, 0.06, LENS);
      box(s * 0.7, fy - 0.08, faceZ - 0.005, 0.34, 0.025, 0.04, DRL);
      box(s * 0.92, fy + 0.03, faceZ - 0.12, 0.05, 0.15, 0.2, AMBER);
      box(s * 0.68, 0.58, faceZ + 0.05, 0.16, 0.08, 0.03, LENS); // fog lamps
    });
    box(0, 0.56, faceZ + 0.04, 2 * W - 0.12, 0.22, 0.12, pickup ? SATIN : PLASTIC);
    box(0, 0.62, faceZ + 0.105, 0.52, 0.12, 0.01, PLATE);
    box(0, 0.4, faceZ - 0.1, 0.9, 0.06, 0.4, SATIN); // skid plate
  }

  // ---- rear: lamps, bumper, plate
  const backZ = zR - 0.004;
  both((s) => {
    if (sedan) {
      box(s * 0.62, 0.86, backZ + 0.02, 0.5, 0.1, 0.06, TAIL, 0, -s * 0.2);
    } else if (pickup) {
      box(s * (W - 0.1), 1.0, backZ, 0.12, 0.3, 0.05, TAIL);
      box(s * (W - 0.1), 0.82, backZ, 0.12, 0.06, 0.05, LENS);
    } else if (patrol) {
      box(s * (W - 0.1), 1.2, backZ + 0.01, 0.16, 0.36, 0.05, TAIL);
      box(s * (W - 0.1), 0.98, backZ + 0.01, 0.16, 0.06, 0.05, LENS);
    } else {
      box(s * (W - 0.14), 1.06, backZ + 0.01, 0.26, 0.18, 0.05, TAIL);
      box(s * (W - 0.14), 0.95, backZ + 0.01, 0.2, 0.04, 0.05, LENS);
    }
  });
  box(0, sedan ? 0.42 : patrol ? 0.66 : 0.6, backZ - 0.03, 2 * W - 0.1, sedan ? 0.14 : 0.22, 0.1, pickup ? SATIN : PLASTIC);
  box(0, sedan ? 0.62 : patrol ? 0.92 : 0.82, backZ - 0.008, 0.52, 0.12, 0.01, PLATE);

  // ---- sides: steps, flares, roof rails
  if (!sedan) {
    both((s) => box(s * (W - 0.02), 0.4, (axles[0] + axles[1]) / 2, 0.2, 0.05, axles[0] - axles[1] - 2 * archR - 0.05, SATIN));
  }
  if (pickup || patrol) {
    for (const ax of axles) {
      both((s) => {
        const flare = new TorusGeometry(archR + 0.04, 0.045, 5, 16, Math.PI).rotateY(Math.PI / 2);
        add(flare, mtx(s * (W + 0.005), wheelR, ax, 0, 0, 0, 1.6, 1, 1), PLASTIC);
      });
    }
  }
  if (patrol) {
    // roof rack: a frame on six feet with cross bars, and a snorkel up the right A-pillar
    const rz = (rz0 + rz1) / 2;
    const rl = rz1 - rz0 - 0.2;
    both((s) => {
      box(s * (wT - 0.04), roofY + 0.13, rz, 0.05, 0.05, rl, GLOSS_BLACK);
      for (const z of [rz - rl / 2 + 0.05, rz, rz + rl / 2 - 0.05]) box(s * (wT - 0.04), roofY + 0.06, z, 0.06, 0.1, 0.06, GLOSS_BLACK);
    });
    for (let k = 0; k <= 6; k++) box(0, roofY + 0.13, rz - rl / 2 + (k / 6) * rl, 2 * wT - 0.08, 0.035, 0.04, GLOSS_BLACK);
    box(0, roofY + 0.17, rz + rl / 2 - 0.02, 2 * wT - 0.08, 0.08, 0.04, GLOSS_BLACK); // wind deflector
    add(CYL, between(new Vector3(-(W + 0.05), 1.05, 1.25), new Vector3(-(W + 0.05), belt + 0.05, 1.08), 0.065, 0.065), PLASTIC);
    add(CYL, between(new Vector3(-(W + 0.04), belt + 0.05, 1.08), new Vector3(-(wT + 0.07), roofY + 0.02, 0.45), 0.06, 0.06), PLASTIC);
    box(-(wT + 0.07), roofY + 0.07, 0.4, 0.13, 0.11, 0.18, PLASTIC);
  } else if (suv) {
    both((s) => {
      box(s * 0.64, roofY + 0.075, -1.05, 0.045, 0.035, 2.0, SATIN);
      for (const z of [-0.1, -1.05, -2.0]) box(s * 0.64, roofY + 0.04, z, 0.05, 0.06, 0.08, PLASTIC);
    });
  }

  // ---- pickup bed, roll bar, light bar, snorkel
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
    // roll bar behind the cab
    const rbZ = cabBack - 0.22;
    const tube = (a: Vector3, b: Vector3) => add(CYL, between(a, b, 0.045, 0.045), name === 'crew' ? CHROME : GLOSS_BLACK);
    both((s) => {
      tube(new Vector3(s * 0.8, belt, rbZ), new Vector3(s * 0.74, roofY + 0.06, rbZ));
      tube(new Vector3(s * 0.8, belt, rbZ - 0.55), new Vector3(s * 0.74, roofY - 0.05, rbZ));
    });
    tube(new Vector3(-0.74, roofY + 0.06, rbZ), new Vector3(0.74, roofY + 0.06, rbZ));
    if (name === 'pickup') {
      // roof light bar and a snorkel up the right A-pillar
      box(0, roofY + 0.09, 0.05, 1.2, 0.09, 0.1, GLOSS_BLACK);
      for (let k = -2; k <= 2; k++) box(k * 0.22, roofY + 0.09, 0.105, 0.16, 0.06, 0.01, LENS);
      add(CYL, between(new Vector3(-(W + 0.04), 0.95, 1.2), new Vector3(-(W + 0.04), belt + 0.05, 1.05), 0.06, 0.06), PLASTIC);
      add(CYL, between(new Vector3(-(W + 0.03), belt + 0.05, 1.05), new Vector3(-(wT + 0.06), roofY + 0.02, 0.32), 0.055, 0.055), PLASTIC);
      box(-(wT + 0.06), roofY + 0.06, 0.28, 0.12, 0.1, 0.16, PLASTIC);
      // bull bar
      both((s) => tube(new Vector3(s * 0.62, 0.48, zF + 0.14), new Vector3(s * 0.58, 1.02, zF + 0.1)));
      tube(new Vector3(-0.66, 0.98, zF + 0.11), new Vector3(0.66, 0.98, zF + 0.11));
      tube(new Vector3(-0.9, 0.55, zF + 0.15), new Vector3(0.9, 0.55, zF + 0.15));
    } else {
      riders.push([0.42, bedFloor, cabBack - 0.55], [-0.4, bedFloor, cabBack - 0.95], [0.25, bedFloor, zR + 0.45]);
    }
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
  disc(0.17, 0.25, 0.08, SATIN, 14); // hub
  disc(0.07, 0.295, 0.02, CHROME, 10); // centre cap
  parts.push(piece(new CylinderGeometry(0.6, 0.6, 0.1, 22, 1, true).rotateZ(Math.PI / 2), mtx(0.24, 0, 0), SATIN)); // rim lip
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    parts.push(piece(BOX, mtx(0.255, 0.37 * Math.cos(a), 0.37 * Math.sin(a), a, 0, 0, 0.05, 0.42, 0.11), SATIN));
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
        float dirt = smoothstep(0.82, 0.36, vCarY) * 0.6;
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
