import {
  Box3,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  IcosahedronGeometry,
  Material,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  Vector3,
} from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { COURSE, LEFT_ROAD, RIGHT_ROAD, VENUE } from '../config';
import { InstanceField, shadowOnly, type FieldItem, type FieldLevel } from '../util/InstanceField';
import { paint, paintedMaterial } from '../util/painted';
import { mtx } from '../util/parts';
import { duneHeight } from './terrain';
import { STAND } from './venue';

const tmp = new Vector3();
const tq = new Quaternion();
const ts = new Vector3();
const tc = new Color();

export interface PlantKind {
  name: string;
  /** The meshes of the model itself, then of its simpler versions for the distance. */
  levels: { geometry: BufferGeometry; material: MeshStandardMaterial }[][];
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
    if (obj.userData.level) continue; // a simpler version of another one (tools/shrink-models.mjs)
    const versions = [obj, ...objects.filter((o) => o.userData.level && o.userData.of === obj.userData.name)];
    const meshes = versions.map((v) => {
      const list: Mesh[] = [];
      v.traverse((o) => {
        const m = o as Mesh;
        if (m.isMesh && !(opts.skip && opts.skip.test(m.name))) list.push(m);
      });
      return list;
    });
    if (!meshes[0].length) continue;
    const box = new Box3();
    for (const m of meshes[0]) box.expandByObject(m, true);
    const h = Math.max(1e-6, box.max.y - box.min.y);
    const centre = box.getCenter(new Vector3());
    const norm = new Matrix4().makeScale(1 / h, 1 / h, 1 / h).multiply(new Matrix4().makeTranslation(-centre.x, -box.min.y, -centre.z));
    const mats = new Map<Material, MeshStandardMaterial>(); // per kind: each gets its own shader tweaks
    const levels = meshes.map((list) => list.map((m) => {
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
    }));
    kinds.push({ name: obj.name, levels });
  }
  return kinds;
}

/** Wind sway growing with height (geometry is normalised to 1 m) and optional sun-bleaching. */
function foliage(mat: MeshStandardMaterial, time: { value: number }, amount: number, dry: number) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time;
    sh.uniforms.uSway = { value: amount };
    sh.uniforms.uDry = { value: dry };
    sh.vertexShader = 'uniform float uTime;\nuniform float uSway;\n' + sh.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float swPh = instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.07;
      #else
        float swPh = 0.0;
      #endif
      float swK = position.y * position.y * uSway;
      transformed.x += (sin(uTime * 1.3 + swPh) + 0.4 * sin(uTime * 3.1 + swPh * 2.0)) * swK;
      transformed.z += cos(uTime * 1.1 + swPh) * swK * 0.6;`,
    );
    sh.fragmentShader = 'uniform float uDry;\n' + sh.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      float dryL = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dryL * 1.12, dryL * 1.02, dryL * 0.72), uDry);`,
    );
  };
  mat.customProgramCacheKey = () => 'foliage';
}

interface Spot {
  x: number;
  y: number;
  z: number;
  s: number;
  tint?: Color;
}

const placed = (spots: Spot[]): FieldItem[] => spots.map((sp) => {
  tq.setFromAxisAngle(tmp.set(0, 1, 0), Math.random() * Math.PI * 2);
  const matrix = new Matrix4().compose(tmp.set(sp.x, sp.y, sp.z), tq, ts.set(sp.s * (0.85 + Math.random() * 0.3), sp.s, sp.s * (0.85 + Math.random() * 0.3)));
  return { matrix, color: sp.tint };
});

/** Plants of one kind; `until`: the distance each version of the model is drawn to. */
function field(kind: PlantKind, items: FieldItem[], until: number[]): InstanceField {
  const levels: FieldLevel[] = kind.levels.slice(0, until.length).map((parts, i, all) => ({ parts, until: i === all.length - 1 ? until[until.length - 1] : until[i] }));
  let radius = 0;
  for (const { geometry } of kind.levels[0]) {
    const p = geometry.attributes.position;
    for (let i = 0; i < p.count; i++) radius = Math.max(radius, Math.hypot(p.getX(i), p.getY(i), p.getZ(i)));
  }
  return new InstanceField(items, levels, radius);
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
  /** Drawn by distance: update them every frame. */
  fields: InstanceField[];
  /** Stand-ins that cast the plants' baked shadows. */
  shadows: Object3D[];
  time: { value: number };
}

/** `density`: share of the plants. `view`: metres shrubs are drawn to (see QUALITY). */
export function buildVegetation(assets: VegetationAssets, gardenSpots: [number, number, number][], density: number, view: number): Vegetation {
  const time = { value: 0 };
  const palm = assets.palm ? plantKinds(assets.palm, { time, sway: 0.028, skip: /shadow/i })[0] ?? null : null;
  const bushKinds = assets.bushes ? plantKinds(assets.bushes, { time, sway: 0.05, dry: 0.55 }) : [];
  const scrub = [
    ...(assets.bushLarge ? plantKinds(assets.bushLarge, { time, sway: 0.05, dry: 0.6 }) : []),
    ...bushKinds.filter((k) => k.name === 'Bush'),
  ];
  const garden = assets.bushes ? plantKinds(assets.bushes, { time, sway: 0.03, dry: 0.3 }).filter((k) => k.name !== 'Bush') : [];
  const fields: InstanceField[] = [];
  const shadows: Object3D[] = [];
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
  const palms = palm ?? fallbackPalm();
  const grove = placed(palmSpots);
  fields.push(field(palms, [...grove, ...placed(rowSpots)], [view * 0.18, view * 0.6, 1600]));
  // a shadow a few metres long at a third of a metre a texel: a simple version will do
  shadows.push(...shadowOnly(grove, palms.levels[Math.min(1, palms.levels.length - 1)].map(({ geometry }) => geometry), true));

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
    scrub.forEach((k, i) => fields.push(field(k, placed(per[i]), [view]))); // out on the plain: no shadows
  }

  // ---------------- landscaped beds at the venue: flowering bushes in planters and by the majlis
  const beds = [...gardenSpots];
  const { z: mz, width: mw } = VENUE.majlis;
  for (let z = mz - 3; z <= mz + mw + 3; z += 2.2) beds.push([VENUE.standX - 1.6, 0, z]);
  if (garden.length) {
    const per = garden.map(() => [] as Spot[]);
    beds.forEach(([x, y, z], i) => per[i % per.length].push({ x, y, z, s: 0.9 + Math.random() * 0.5 }));
    const mound = new IcosahedronGeometry(0.5, 1).translate(0, 0.45, 0);
    garden.forEach((k, i) => {
      const items = placed(per[i]);
      fields.push(field(k, items, [Math.min(view, 320)]));
      shadows.push(...shadowOnly(items, [mound]));
    });
  }

  // ---------------- acacias (procedural): flat-topped umbrella trees on the plain
  fields.push(acacias(Math.round(55 * density)));
  return { fields, shadows, time };
}

function acacias(n: number): InstanceField {
  const greens = ['#5f6436', '#6e7240', '#55602f', '#74703f'];
  // one tree, a metre tall and a metre in radius: the instance's colour is the crown's, so the trunk's is given relative to it
  const crown = new IcosahedronGeometry(1, 1);
  crown.computeVertexNormals(); // its corners aren't shared: flat faces
  const trunkOf = new Color('#5b4331');
  const mean = new Color('#65663a');
  trunkOf.setRGB(trunkOf.r / mean.r, trunkOf.g / mean.g, trunkOf.b / mean.b);
  const tree = mergeGeometries([
    paint(new CylinderGeometry(0.05, 0.08, 1, 6), mtx(0, 0.5, 0), trunkOf, [0.9, 0, 0]),
    paint(crown, mtx(0, 1.1, 0, 0, 0, 0, 1, 0.24, 1), new Color('#ffffff'), [0.9, 0, 0]),
  ])!;
  const items = scatter(n, 75, 900, COURSE.zMin - 400, COURSE.zMax + 1200).map(([x, z]): FieldItem => {
    const h = 2 + Math.random() * 1.8;
    const r = 1.8 + Math.random() * 1.8;
    tq.setFromAxisAngle(tmp.set(0, 1, 0), Math.random() * 6);
    return {
      matrix: new Matrix4().compose(tmp.set(x, duneHeight(x, z), z), tq, ts.set(r, h, r * (0.8 + Math.random() * 0.3))),
      color: new Color(greens[(Math.random() * greens.length) | 0]),
    };
  });
  return new InstanceField(items, [{ parts: [{ geometry: tree, material: paintedMaterial() }], until: 1200 }], 1.6);
}

/** Used only if the palm GLB is missing. */
function fallbackPalm(): PlantKind {
  const geometry = mergeGeometries([
    paint(new CylinderGeometry(0.02, 0.03, 1, 8), mtx(0, 0.5, 0), new Color('#6d5238'), [0.95, 0, 0]),
    paint(new IcosahedronGeometry(1, 1), mtx(0, 1, 0, 0, 0, 0, 0.28, 0.13, 0.28), new Color('#56702f'), [0.85, 0, 0]),
  ])!;
  return { name: 'palm', levels: [[{ geometry, material: paintedMaterial() }]] };
}
