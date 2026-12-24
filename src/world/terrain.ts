import {
  BufferAttribute,
  Color,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  Object3D,
  Quaternion,
  Vector3,
} from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { COURSE } from '../config';
import { heightField } from '../util/heightField';
import { fbm3, noise2, ridged3 } from '../util/noise';
import { finish, paintedMaterial } from '../util/painted';
import { surfaceMaterial, white } from './surfaceFx';
import { reliefMap, surfaceMap } from './textures';
import type { Land, Surfaces } from './surfaces';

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

/** Where the ground's columns or rows run: `n` even steps over the course, then ever wider ones to the horizon. */
function lines(from: number, to: number, n: number, first: number, growth: number, reach: number): number[] {
  const out = Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
  for (let step = first, d = first; d - step < reach; step *= growth, d += step) {
    out.unshift(from - d);
    out.push(to + d);
  }
  return out;
}
const GRID = {
  columns: lines(-FLAT_X, FLAT_X, 8, 12, 1.055, 5800),
  rows: lines(COURSE.zMin - 60, COURSE.zMax + 260, 110, 26, 1.06, 4600),
};
/** Slow phones get every other column and row. */
const sparse = (all: number[]) => all.filter((_, i) => i % 2 === 0);
const SPARSE = { columns: sparse(GRID.columns), rows: sparse(GRID.rows) };

/** Ground out to the horizon: its height and how red or pale the sand is, row by row. */
export function groundModel(simple: boolean) {
  const { columns, rows } = simple ? SPARSE : GRID;
  const n = columns.length * rows.length;
  const height = new Float32Array(n);
  const shade = new Float32Array(n);
  let k = 0;
  for (const z of rows) {
    for (const x of columns) {
      height[k] = duneHeight(x, z);
      shade[k++] = 0.2 * fbm3(x / 900, z / 900, 3.1, 3) + 0.06 * noise2(x / 240, z / 240); // low-frequency patches
    }
  }
  return { height, shade };
}

export function buildGround(data: Surfaces, simple: boolean): Mesh {
  const { height, shade } = data.land.ground;
  const { columns, rows } = simple ? SPARSE : GRID;
  const geo = heightField(columns, rows, height, (k, out, at) => {
    // redder in the troughs, paler on the crests
    const crest = Math.min(1, height[k] / 22);
    const s = shade[k];
    out[at] = 0.86 + s + 0.1 * crest;
    out[at + 1] = 0.79 + 0.9 * s + 0.08 * crest;
    out[at + 2] = 0.76 + 0.8 * s + 0.08 * crest;
  });
  const pos = geo.attributes.position.array;
  const uv = new Float32Array((pos.length / 3) * 2);
  for (let i = 0, k = 0; k < pos.length; k += 3) {
    uv[i++] = pos[k] / 9;
    uv[i++] = pos[k + 2] / 9;
  }
  geo.setAttribute('uv', new BufferAttribute(uv, 2)).translate(0, -0.02, 0);
  const m = new Mesh(geo, surfaceMaterial(surfaceMap(data, 'sand'), { grain: 'sand', map: reliefMap(), scale: 0.85 }, 0.97));
  m.receiveShadow = true;
  return m;
}

const ball = (simple: boolean) => mergeVertices(new IcosahedronGeometry(1, simple ? 5 : 9).deleteAttribute('uv'));

/** The rocks of the red ranges: how far each corner of the ball is pulled out. */
export function rockModels(simple: boolean) {
  const pos = ball(simple).attributes.position;
  return [1.3, 7.7, 15.1].map((seed) => Float32Array.from({ length: pos.count }, (_, i) => {
    const { x, y, z } = tmp.fromBufferAttribute(pos, i);
    return 0.55 + 0.75 * ridged3(x * 1.6 + seed, y * 1.6, z * 1.6 - seed, 5) + 0.15 * fbm3(x * 6, y * 6 + seed, z * 6, 2);
  }));
}

/** Rocky red ranges on every horizon, softened by the haze. */
export function mountains(land: Land, simple: boolean): Object3D[] {
  const round = ball(simple);
  const geos = land.rocks.map((radius) => {
    const geo = round.clone();
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      tmp.fromBufferAttribute(pos, i).multiplyScalar(radius[i]);
      if (tmp.y < 0) tmp.y *= 0.15; // flat underneath
      pos.setXYZ(i, tmp.x, tmp.y, tmp.z);
    }
    geo.computeVertexNormals();
    return finish(white(geo), [1, 0, 0]);
  });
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
    const im = new InstancedMesh(geo, paintedMaterial(), ids.length);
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
