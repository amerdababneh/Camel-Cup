import { Color, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { heightField } from '../util/heightField';
import { fbm3, ridged3 } from '../util/noise';
import type { Land } from './surfaces';

/**
 * Far mountain ranges around the course: long ridgelines with peaks and saddles, gullied flanks, level sandstone
 * strata (as in MotorStorm's desert) and windblown sand on the gentler slopes, standing out in the haze in front
 * of the big red ranges on the horizon.
 */

/** Small seeded random (mulberry32), so the skyline is the same every visit. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The grid of a range: along it and across. */
const lines = (n: number) => Array.from({ length: n + 1 }, (_, i) => i / n - 0.5);
const grid = (simple: boolean) => ({ along: lines(simple ? 48 : 96), across: lines(simple ? 17 : 34) });

/**
 * A unit mountain range (footprint 1 × 1, height up to 1): a ridgeline that wanders along its length with peaks
 * and saddles on it, slopes falling away on both sides, gullies cut down the flanks and tapered ends.
 */
function range(seed: number, simple: boolean) {
  const { along, across: rows } = grid(simple);
  const height = new Float32Array(along.length * rows.length);
  const shade = new Float32Array(height.length);
  const { abs, max, pow, sin } = Math;
  let k = 0;
  for (const v of rows) {
    for (const u of along) {
      const ridge = 0.13 * sin(u * 4.1 + seed) + 0.05 * sin(u * 11 + seed * 2.3);
      const across = max(0, 1 - abs(v - ridge) / 0.5);
      const ends = smooth(0.5, 0.26 + 0.08 * sin(seed * 3.7 + v * 5), abs(u));
      const peaks = 0.32 + 0.68 * ridged3(u * 3.2 + seed, seed * 0.37, 0.5, 4);
      const gully = ridged3(u * 14 + seed, v * 5, seed, 3);
      let h = pow(across, 1.25) * ends * peaks;
      h *= 1 - 0.18 * gully * smooth(0.05, 0.6, h); // ravines down the flanks
      h += 0.035 * fbm3(u * 22 + seed, v * 22, seed, 3) * across * ends;
      height[k] = max(0, h);
      shade[k++] = 0.68 + 0.28 * h + 0.1 * (fbm3(u * 9, v * 9, seed + 4, 2) - 0.5);
    }
  }
  return { height, shade };
}

export function rangeModels(simple: boolean) {
  return [1.3, 4.7, 8.1, 12.9, 17.3].map(seed => range(seed, simple));
}

function smooth(e0: number, e1: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Sandstone with level, world-space strata (they line up across neighbouring crags) and sand on the upward faces. */
function sandstone(): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }); // smooth shading: normals shared across the grid
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 crPoint;\nvarying vec3 crNormal;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          crPoint = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;
          crNormal = normalize(mat3(modelMatrix * instanceMatrix) * normal);
        #else
          crPoint = (modelMatrix * vec4(position, 1.0)).xyz;
          crNormal = normalize(mat3(modelMatrix) * normal);
        #endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 crPoint;\nvarying vec3 crNormal;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // bedding: bands a few metres thick, gently warped, a darker seam now and then
        float y = crPoint.y + 6.0 * sin(crPoint.x * 0.0031 + crPoint.z * 0.0023) + 2.0 * sin(crPoint.z * 0.011);
        float bed = 0.5 + 0.5 * sin(y * 0.21);
        float seam = smoothstep(0.93, 1.0, sin(y * 0.057 + 1.7));
        diffuseColor.rgb *= 0.86 + 0.2 * bed - 0.22 * seam;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.08, 0.9, 0.78), smoothstep(30.0, 160.0, crPoint.y) * 0.35);
        // windblown sand on ledges and tops
        float up = clamp(normalize(crNormal).y, 0.0, 1.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88, 0.66, 0.44), smoothstep(0.72, 0.97, up) * 0.45);`,
      );
  };
  mat.customProgramCacheKey = () => 'far-sandstone';
  return mat;
}

/** Instanced ranges beside the course and past both ends. `simple`: fewer and coarser, for slow phones. */
export function farRanges({ ranges }: Land, simple: boolean): InstancedMesh[] {
  const count = simple ? 0.6 : 1;
  const rand = rng(392);
  const { along, across } = grid(simple);
  const geos = ranges.map(({ height, shade }) => heightField(along, across, height, (k, out, at) => out.fill(shade[k], at, at + 3)));
  const mat = sandstone();
  const tints = ['#c98a5c', '#b9774e', '#d39a6a', '#a86a47', '#c4835a'];
  type P = { x: number; z: number; len: number; dep: number; h: number; yaw: number; tint: string };
  const list: P[] = [];
  const put = (x: number, z: number, yaw: number, big = 1) => {
    const len = (700 + rand() * 800) * big;
    list.push({ x, z, len, dep: len * (0.32 + rand() * 0.18), h: (150 + rand() * 210) * big, yaw, tint: tints[(rand() * tints.length) | 0] });
  };
  const n = (k: number) => Math.max(1, Math.round(k * count));
  // the course runs along z from about -2360 to +240: ranges run beside it, two rows deep, and across both ends
  for (const side of [-1, 1]) {
    for (let i = 0; i < n(8); i++) {
      const z = -3000 + (i + rand() * 0.6) * (4400 / n(8));
      put(side * (950 + rand() * 450), z, (rand() - 0.5) * 0.5, 0.8 + rand() * 0.3);
      if (rand() < 0.6) put(side * (1700 + rand() * 500), z + (rand() - 0.5) * 500, (rand() - 0.5) * 0.6, 1.1 + rand() * 0.3);
    }
  }
  for (let i = 0; i < n(6); i++) put(-2200 + (i + rand() * 0.5) * (4400 / n(6)), 1250 + rand() * 700, Math.PI / 2 + (rand() - 0.5) * 0.5, 1 + rand() * 0.3);
  for (let i = 0; i < n(4); i++) put(-2000 + (i + rand() * 0.5) * (4000 / n(4)), -3500 - rand() * 600, Math.PI / 2 + (rand() - 0.5) * 0.5, 1 + rand() * 0.3);

  const per = geos.map(() => [] as P[]);
  list.forEach((p, i) => per[i % geos.length].push(p));
  const m = new Matrix4();
  const q = new Quaternion();
  const up = new Vector3(0, 1, 0);
  const v = new Vector3();
  const s = new Vector3();
  const c = new Color();
  return geos.map((geo, gi) => {
    const ps = per[gi];
    const im = new InstancedMesh(geo, mat, ps.length);
    ps.forEach((p, k) => {
      // the range's length runs along its local x; yaw 0 lines it up with the course (z)
      q.setFromAxisAngle(up, p.yaw + Math.PI / 2);
      m.compose(v.set(p.x, -18, p.z), q, s.set(p.len, p.h, p.dep));
      im.setMatrixAt(k, m);
      im.setColorAt(k, c.set(p.tint));
    });
    im.castShadow = false;
    im.receiveShadow = false;
    im.frustumCulled = false; // spread over kilometres: one bounding sphere would cull nothing anyway
    return im;
  });
}
