import {
  BufferAttribute,
  BufferGeometry,
  Color,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  Vector3,
} from 'three';
import { COURSE } from '../config';
import { fbm3, noise2, ridged3 } from '../util/noise';
import { registerNormalMap } from './surfaceFx';
import { surfaceMap } from './textures';
import type { Surfaces } from './surfaces';

const tmp = new Vector3();
const tq = new Quaternion();
const ts = new Vector3();
const tm = new Matrix4();
const tc = new Color();

/** Flat corridor around the course, roads, stands and car park; dunes rise beyond it. */
const FLAT_X = 125;
const FLAT_PAD_Z = 160;

/** 0 inside the flat corridor → 1 out in the dunes. */
function duneMask(x: number, z: number): number {
  const dx = Math.max(0, Math.abs(x) - FLAT_X);
  const dz = Math.max(0, z - (COURSE.zMax + FLAT_PAD_Z), COURSE.zMin - FLAT_PAD_Z - z);
  const d = Math.hypot(dx, dz);
  const t = Math.min(1, d / 220);
  return t * t * (3 - 2 * t);
}

/** Transverse dunes: long crests across the prevailing wind, gentle windward slopes and steep slip faces. */
export function duneHeight(x: number, z: number): number {
  const m = duneMask(x, z);
  if (m <= 0) return 0;
  const wind = 0.42; // radians: crest direction
  const along = x * Math.cos(wind) + z * Math.sin(wind);
  const across = -x * Math.sin(wind) + z * Math.cos(wind);
  const warp = fbm3(x / 700, z / 700, 1.7, 3) * 2.2 + noise2(across / 260, along / 260) * 0.6;
  const t = (((along / 190 + warp) % 1) + 1) % 1;
  const saw = t < 0.74 ? t / 0.74 : (1 - t) / 0.26;
  const crest = saw * saw * (3 - 2 * saw);
  const size = 0.35 + 0.65 * fbm3(x / 1300, z / 1300, 4.4, 3);
  const far = Math.min(1, (Math.abs(x) + Math.max(0, -z - 2200)) / 1800);
  const h = crest * (7 + 30 * size * (0.4 + 0.6 * far)) + fbm3(x / 160, z / 160, 9.1, 3) * 5;
  return h * m;
}

/**
 * Ground out to the horizon. The grid is denser near the course (cubic spacing), so nearby dunes
 * get detail without spending vertices on the far distance.
 */
export function groundModel() {
  const N = 220;
  const map = (u: number) => Math.sign(u) * (420 * Math.abs(u) + 5600 * Math.abs(u) ** 3);
  const pos = new Float32Array((N + 1) * (N + 1) * 3);
  const col = new Float32Array((N + 1) * (N + 1) * 3);
  const uv = new Float32Array((N + 1) * (N + 1) * 2);
  for (let j = 0; j <= N; j++) {
    for (let i = 0; i <= N; i++) {
      const k = j * (N + 1) + i;
      const x = map((i / N) * 2 - 1);
      const z = map((j / N) * 2 - 1) + (COURSE.zMin + COURSE.zMax) / 2;
      const y = duneHeight(x, z);
      pos.set([x, y - 0.02, z], k * 3);
      uv.set([x / 9, z / 9], k * 2);
      // colour: redder in the troughs, paler on the crests, low-frequency patches everywhere
      const n = fbm3(x / 900, z / 900, 3.1, 3);
      const n2 = noise2(x / 240, z / 240);
      const crest = Math.min(1, y / 22);
      tc.setRGB(0.86 + 0.2 * n + 0.06 * n2 + 0.1 * crest, 0.79 + 0.18 * n + 0.05 * n2 + 0.08 * crest, 0.76 + 0.16 * n + 0.05 * n2 + 0.08 * crest);
      col.set([tc.r, tc.g, tc.b], k * 3);
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const a = j * (N + 1) + i;
      const b = a + N + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  return { pos, col, uv, idx: new Uint16Array(idx) };
}

export function buildGround(data: Surfaces): Mesh {
  const { pos, col, uv, idx } = data.terrain.ground;
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('color', new BufferAttribute(col, 3));
  geo.setAttribute('uv', new BufferAttribute(uv, 2));
  geo.setIndex(new BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  const tex = surfaceMap(data.landscape.sand);
  const nrm = surfaceMap(data.landscape.sandNormal, true);
  const mat = new MeshStandardMaterial({ map: tex, normalMap: nrm, vertexColors: true, roughness: 0.97 });
  mat.normalScale.set(0.85, 0.85);
  registerNormalMap(mat);
  const m = new Mesh(geo, mat);
  m.receiveShadow = true;
  return m;
}

/** One rock: its corners and their normals (made off the main thread, see surfaces.ts). */
function rock(seed: number) {
  const g = new IcosahedronGeometry(1, 9);
  const pos = g.attributes.position;
  const v = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const r = 0.55 + 0.75 * ridged3(v.x * 1.6 + seed, v.y * 1.6, v.z * 1.6 - seed, 5) + 0.15 * fbm3(v.x * 6, v.y * 6 + seed, v.z * 6, 2);
    v.multiplyScalar(r);
    if (v.y < 0) v.y *= 0.15;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return { pos: pos.array as Float32Array, normal: g.attributes.normal.array as Float32Array };
}

export const rockModels = () => [1.3, 7.7, 15.1].map(rock);

/** Rocky red ranges on every horizon, softened by the haze. */
export function mountains(rocks: Surfaces['rocks']): Object3D[] {
  const mat = new MeshStandardMaterial({ roughness: 1, flatShading: true });
  const geos = rocks.map(({ pos, normal }) =>
    new BufferGeometry().setAttribute('position', new BufferAttribute(pos, 3)).setAttribute('normal', new BufferAttribute(normal, 3)));
  const placements: [number, number, number][] = [];
  const range = (n: number, fx: () => number, fz: () => number) => {
    for (let i = 0; i < n; i++) placements.push([fx(), fz(), 0.7 + Math.random() * 0.6]);
  };
  const rnd = (a: number, b: number) => () => a + Math.random() * (b - a);
  range(14, rnd(-3400, 3400), rnd(3000, 3900));
  range(9, rnd(2600, 3500), rnd(-3200, 2600));
  range(9, rnd(-3500, -2600), rnd(-3200, 2600));
  range(9, rnd(-3200, 3200), rnd(-5200, -4200));
  const colors = ['#8d5b44', '#7e5443', '#9a6a50', '#6f4a3d', '#a3735a'];
  const per = geos.map(() => [] as number[]);
  placements.forEach((_, i) => per[i % geos.length].push(i));
  return geos.map((geo, gi) => {
    const ids = per[gi];
    const im = new InstancedMesh(geo, mat, ids.length);
    ids.forEach((id, k) => {
      const [x, z, s] = placements[id];
      tq.setFromAxisAngle(tmp.set(0, 1, 0), Math.random() * Math.PI * 2);
      tm.compose(tmp.set(x, -30, z), tq, ts.set((380 + Math.random() * 420) * s, (130 + Math.random() * 240) * s, (260 + Math.random() * 240) * s));
      im.setMatrixAt(k, tm);
      im.setColorAt(k, tc.set(colors[(Math.random() * colors.length) | 0]));
    });
    return im;
  });
}
