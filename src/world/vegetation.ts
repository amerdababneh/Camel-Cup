import { tiledInstances, type TileItem } from '../util/tiles';
import {
  Box3,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  IcosahedronGeometry,
  InstancedMesh,
  Material,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  Vector3,
} from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { COURSE, LEFT_ROAD, RIGHT_ROAD, VENUE } from '../config';
import { duneHeight } from './terrain';
import { STAND } from './venue';

const tmp = new Vector3();
const tq = new Quaternion();
const ts = new Vector3();
const tm = new Matrix4();
const tc = new Color();

export interface PlantKind {
  name: string;
  parts: { geometry: BufferGeometry; material: MeshStandardMaterial }[];
}

export interface FoliageOptions {
  /** Shared clock (seconds) driving the wind. */
  time: { value: number };
  /** Sway at the top of the plant, in plant heights. */
  sway: number;
  /** 0 = original colours, 1 = fully sun-bleached (desaturated, dusty). */
  dry?: number;
  /** Meshes to leave out (e.g. baked blob shadows). */
  skip?: RegExp;
}

/**
 * Splits a plant GLB into instancing-ready kinds: each top-level object becomes one kind, its meshes
 * baked into its own space, scaled to 1 m tall with the base centred on the origin. Leaves become
 * alpha-tested cut-outs (correct depth, cheap in the thousands) with wind sway.
 */
export function plantKinds(gltf: GLTF, opts: FoliageOptions): PlantKind[] {
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  // descend through wrapper nodes (FBX exports add a RootNode)
  let top: Object3D = scene;
  while (top.children.length === 1 && !(top.children[0] as Mesh).isMesh) top = top.children[0];
  const objects = top.children.length ? top.children : [top];
  const kinds: PlantKind[] = [];
  for (const obj of objects) {
    const meshes: Mesh[] = [];
    obj.traverse((o) => {
      const m = o as Mesh;
      if (m.isMesh && !(opts.skip && opts.skip.test(m.name))) meshes.push(m);
    });
    if (!meshes.length) continue;
    const box = new Box3();
    for (const m of meshes) box.expandByObject(m, true);
    const h = Math.max(1e-6, box.max.y - box.min.y);
    const centre = box.getCenter(new Vector3());
    const norm = new Matrix4().makeScale(1 / h, 1 / h, 1 / h).multiply(new Matrix4().makeTranslation(-centre.x, -box.min.y, -centre.z));
    const mats = new Map<Material, MeshStandardMaterial>(); // per kind: each gets its own shader tweaks
    const parts = meshes.map((m) => {
      const g = m.geometry.clone().applyMatrix4(norm.clone().multiply(m.matrixWorld));
      const src = (Array.isArray(m.material) ? m.material[0] : m.material) as MeshStandardMaterial;
      let mat = mats.get(src);
      if (!mat) {
        mat = new MeshStandardMaterial({
          map: src.map,
          normalMap: src.normalMap,
          color: src.color.clone(),
          roughness: 0.88,
          metalness: 0,
          alphaTest: src.transparent || src.alphaTest > 0 ? 0.42 : 0,
          transparent: false,
          side: DoubleSide,
        });
        foliage(mat, opts.time, opts.sway, opts.dry ?? 0);
        mats.set(src, mat);
      }
      return { geometry: g, material: mat };
    });
    kinds.push({ name: obj.name, parts });
  }
  return kinds;
}

/** Wind sway growing with height (geometry is normalised to 1 m) and optional sun-bleaching. */
function foliage(mat: MeshStandardMaterial, time: { value: number }, amount: number, dry: number) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float swPh = instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.07;
      #else
        float swPh = 0.0;
      #endif
      float swK = position.y * position.y * ${amount.toFixed(3)};
      transformed.x += (sin(uTime * 1.3 + swPh) + 0.4 * sin(uTime * 3.1 + swPh * 2.0)) * swK;
      transformed.z += cos(uTime * 1.1 + swPh) * swK * 0.6;`,
    );
    if (dry > 0)
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float dryL = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dryL * 1.12, dryL * 1.02, dryL * 0.72), ${dry.toFixed(2)});`,
      );
  };
  mat.customProgramCacheKey = () => `foliage-${amount}-${dry}`;
}

function instanced(kind: PlantKind, spots: { x: number; y: number; z: number; s: number; tint?: Color }[], shadows: boolean, tile = 120): Object3D[] {
  // one transform per plant, shared by all of the model's parts
  const items: TileItem[] = spots.map((sp) => {
    tq.setFromAxisAngle(tmp.set(0, 1, 0), Math.random() * Math.PI * 2);
    const matrix = new Matrix4().compose(tmp.set(sp.x, sp.y, sp.z), tq, ts.set(sp.s * (0.85 + Math.random() * 0.3), sp.s, sp.s * (0.85 + Math.random() * 0.3)));
    return { matrix, color: sp.tint };
  });
  return kind.parts.flatMap((p) => tiledInstances(p.geometry, p.material, items, tile, shadows));
}

/** Random spots away from the course, roads, stands, car park and screen. */
function scatter(n: number, minAbsX: number, maxAbsX: number, za: number, zb: number): [number, number][] {
  const out: [number, number][] = [];
  const P = VENUE.park;
  let guard = 0;
  while (out.length < n && guard++ < n * 50) {
    const side = Math.random() < 0.5 ? -1 : 1;
    const x = side * (minAbsX + Math.random() * (maxAbsX - minAbsX));
    const z = za + Math.random() * (zb - za);
    if (x > VENUE.standX - 5 && x < VENUE.standX + 46 && z > VENUE.area.z0 - 18 && z < VENUE.area.z1 + 18) continue;
    if (x < P.x0 + 5 && x > P.x1 - 12 && z > P.z0 - 45 && z < P.z1 + 10) continue;
    out.push([x, z]);
  }
  return out;
}

export interface VegetationAssets {
  palm: GLTF | null;
  bushLarge: GLTF | null;
  bushes: GLTF | null;
}

export interface Vegetation {
  objects: Object3D[];
  time: { value: number };
}

export function buildVegetation(assets: VegetationAssets, gardenSpots: [number, number, number][], density: number): Vegetation {
  const time = { value: 0 };
  const palm = assets.palm ? plantKinds(assets.palm, { time, sway: 0.028, skip: /shadow/i })[0] ?? null : null;
  const bushKinds = assets.bushes ? plantKinds(assets.bushes, { time, sway: 0.05, dry: 0.55 }) : [];
  const scrub = [
    ...(assets.bushLarge ? plantKinds(assets.bushLarge, { time, sway: 0.05, dry: 0.6 }) : []),
    ...bushKinds.filter((k) => k.name === 'Bush'),
  ];
  const garden = assets.bushes ? plantKinds(assets.bushes, { time, sway: 0.03, dry: 0.3 }).filter((k) => k.name !== 'Bush') : [];
  const objects: Object3D[] = [];
  const Z0 = COURSE.zMin;
  const Z1 = COURSE.zMax;

  // ---------------- date palms
  const palmSpots: { x: number; y: number; z: number; s: number }[] = [];
  const standBack = VENUE.standX + STAND.steps * STAND.run + 0.6;
  const { z0: az0, z1: az1 } = VENUE.area;
  for (let z = az0; z <= az1; z += 14 + Math.random() * 5) palmSpots.push({ x: standBack + 7 + Math.random() * 3, y: 0, z, s: 8 + Math.random() * 3.5 });
  for (let z = az0 + 6; z <= az1 - 6; z += 24 + Math.random() * 8) palmSpots.push({ x: standBack + 17 + Math.random() * 5, y: 0, z, s: 9 + Math.random() * 3 });
  for (let i = 0; i < 5; i++) palmSpots.push({ x: LEFT_ROAD.outer + 10 + Math.random() * 22, y: 0, z: Z0 + 40 + Math.random() * 220, s: 7 + Math.random() * 4 });
  for (let i = 0; i < 4; i++) palmSpots.push({ x: VENUE.park.x1 - 8 - Math.random() * 14, y: 0, z: VENUE.park.z0 + Math.random() * (VENUE.park.z1 - VENUE.park.z0), s: 8 + Math.random() * 3 });
  // a few oases out in the dunes
  for (let k = 0; k < Math.round(7 * density); k++) {
    const side = k % 2 ? 1 : -1;
    const cx = side * (190 + Math.random() * 600);
    const cz = Z0 + Math.random() * (Z1 - Z0 + 600);
    const n = 4 + ((Math.random() * 6) | 0);
    for (let i = 0; i < n; i++) {
      const x = cx + (Math.random() - 0.5) * 40;
      const z = cz + (Math.random() - 0.5) * 40;
      palmSpots.push({ x, y: duneHeight(x, z) - 0.3, z, s: 7 + Math.random() * 5 });
    }
  }
  // rows of palms the length of the course beyond the roads' berms: on the left out past the TV camera's
  // track, on the right clear of the car park and the big screen. Far from the action, so no shadows.
  const rowSpots: typeof palmSpots = [];
  const park = VENUE.park;
  for (let z = Z0 + 12; z < Z1 - 12; z += 46 + Math.random() * 12) {
    if (z < az0 - 20 || z > az1 + 20) {
      const x = LEFT_ROAD.outer + 27 + Math.random() * 2;
      rowSpots.push({ x, y: duneHeight(x, z) - 0.2, z, s: 8 + Math.random() * 3 });
    }
    const zr = z + 23;
    if ((zr < park.z0 - 14 || zr > park.z1 + 14) && Math.abs(zr - VENUE.screen.z) > 18) {
      const x = RIGHT_ROAD.outer - 10 - Math.random() * 2;
      rowSpots.push({ x, y: duneHeight(x, zr) - 0.2, z: zr, s: 8 + Math.random() * 3 });
    }
  }
  if (palm) {
    objects.push(...instanced(palm, palmSpots, true));
    objects.push(...instanced(palm, rowSpots, false, 400));
  } else {
    objects.push(...fallbackPalms([...palmSpots, ...rowSpots]));
  }

  // ---------------- desert scrub: GLB bushes tinted dusty sage, per-instance colour variety
  const scrubN = Math.round(420 * density);
  const scrubSpots = scatter(scrubN, 64, 900, Z0 - 300, Z1 + 900).map(([x, z]) => ({
    x,
    y: duneHeight(x, z) - 0.05,
    z,
    s: 0.45 + Math.random() * 1.1,
    tint: tc.setHSL(0.1 + Math.random() * 0.08, 0.2 + Math.random() * 0.25, 0.62 + Math.random() * 0.2).clone(),
  }));
  if (scrub.length) {
    const per = scrub.map(() => [] as typeof scrubSpots);
    scrubSpots.forEach((s, i) => per[i % per.length].push(s));
    // scattered over a kilometre: as one instanced mesh it can't be culled, so it stays out of the shadow pass
    scrub.forEach((k, i) => objects.push(...instanced(k, per[i], false, 400)));
  }

  // ---------------- landscaped beds at the venue: flowering bushes in planters and by the majlis
  const beds = [...gardenSpots];
  const { z: mz, width: mw } = VENUE.majlis;
  for (let z = mz - 3; z <= mz + mw + 3; z += 2.2) beds.push([VENUE.standX - 1.6, 0, z]);
  if (garden.length) {
    const per = garden.map(() => [] as { x: number; y: number; z: number; s: number }[]);
    beds.forEach(([x, y, z], i) => per[i % per.length].push({ x, y, z, s: 0.9 + Math.random() * 0.5 }));
    garden.forEach((k, i) => objects.push(...instanced(k, per[i], true)));
  }

  // ---------------- acacias (procedural): flat-topped umbrella trees on the plain
  objects.push(...acacias(Math.round(55 * density)));
  return { objects, time };
}

function acacias(n: number): Object3D[] {
  const spots = scatter(n, 75, 900, COURSE.zMin - 400, COURSE.zMax + 1200);
  const greens = ['#5f6436', '#6e7240', '#55602f', '#74703f'];
  const trunkItems: TileItem[] = [];
  const topItems: TileItem[] = [];
  spots.forEach(([x, z]) => {
    const y0 = duneHeight(x, z);
    const h = 2 + Math.random() * 1.8;
    const r = 1.8 + Math.random() * 1.8;
    tq.identity();
    trunkItems.push({ matrix: new Matrix4().compose(tmp.set(x, y0 + h / 2, z), tq, ts.set(1, h, 1)) });
    tq.setFromAxisAngle(tmp.set(0, 1, 0), Math.random() * 6);
    topItems.push({
      matrix: new Matrix4().compose(tmp.set(x, y0 + h + r * 0.15, z), tq, ts.set(r, r * 0.3, r * (0.8 + Math.random() * 0.3))),
      color: new Color(greens[(Math.random() * greens.length) | 0]),
    });
  });
  // far out on the plain: tiled for culling, kept out of the shadow pass
  return [
    ...tiledInstances(new CylinderGeometry(0.12, 0.2, 1, 6), new MeshStandardMaterial({ color: '#5b4331', roughness: 0.9 }), trunkItems, 450),
    ...tiledInstances(new IcosahedronGeometry(1, 1), new MeshStandardMaterial({ roughness: 0.9, flatShading: true }), topItems, 450),
  ];
}

/** Used only if the palm GLB is missing. */
function fallbackPalms(spots: { x: number; y: number; z: number; s: number }[]): Object3D[] {
  const trunks = new InstancedMesh(new CylinderGeometry(0.2, 0.3, 1, 8), new MeshStandardMaterial({ color: '#6d5238', roughness: 0.95 }), spots.length);
  const crowns = new InstancedMesh(new IcosahedronGeometry(1, 1), new MeshStandardMaterial({ color: '#56702f', roughness: 0.85, flatShading: true }), spots.length);
  spots.forEach((s, i) => {
    tq.identity();
    tm.compose(tmp.set(s.x, s.y + s.s / 2, s.z), tq, ts.set(1, s.s, 1));
    trunks.setMatrixAt(i, tm);
    tm.compose(tmp.set(s.x, s.y + s.s, s.z), tq, ts.set(2.6, 1.2, 2.6));
    crowns.setMatrixAt(i, tm);
  });
  trunks.castShadow = crowns.castShadow = true;
  return [trunks, crowns];
}
