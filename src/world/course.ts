import { InstanceField, shadowOnly, type FieldItem } from '../util/InstanceField';
import { mergeStill, paint, paintedMaterial } from '../util/painted';
import { surfaceMaterial, white } from './surfaceFx';
import {
  BoxGeometry,
  BufferAttribute,
  type BufferGeometry,
  Color,
  CanvasTexture,
  CatmullRomCurve3,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  Shape,
  TubeGeometry,
  Vector3,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { COURSE, LEFT_ROAD, RIGHT_ROAD, TRACK } from '../config';
import { bannerTexture, boardTexture, reliefMap, signTexture, stripeTexture, surfaceMap } from './textures';
import { HALF, ROADS, ROAD_TILE, TILE, type Surfaces } from './surfaces';

export const W = TRACK.width;
export const Z0 = COURSE.zMin;
export const Z1 = COURSE.zMax;
export const LEN = Z1 - Z0;
export const ZMID = (Z0 + Z1) / 2;

const tmp = new Vector3();
const tq = new Quaternion();
const ts = new Vector3();
const tm = new Matrix4();

export const STONE = new MeshStandardMaterial({ color: '#e3cfab', roughness: 0.82 });
export const TRIM = new MeshStandardMaterial({ color: '#8f6236', roughness: 0.6 });

// Warm sandstone at ground level fading to sunlit limestone along the roofline.
const stoneGradient = new MeshStandardMaterial({ vertexColors: true, roughness: STONE.roughness });
export function stoneWall(geometry: BufferGeometry) {
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  const position = geometry.attributes.position;
  const colors = new BufferAttribute(new Float32Array(position.count * 3), 3);
  const base = new Color('#b38560');
  const top = new Color('#f6e4bf');
  const c = new Color();
  for (let i = 0; i < position.count; i++) {
    c.lerpColors(base, top, (position.getY(i) - min.y) / (max.y - min.y));
    colors.setXYZ(i, c.r, c.g, c.b);
  }
  geometry.setAttribute('color', colors);
  return new Mesh(geometry, stoneGradient);
}

export interface StartGate {
  group: Group;
  open(): void;
  reset(): void;
  update(dt: number): void;
}

/** Racing surface, owners' roads and the sand berms beyond them. */
export function buildSurfaces(data: Surfaces, berms: { left: [number, number][]; right: [number, number][] }): Object3D[] {
  const out: Object3D[] = [];
  // one texture across the whole surface (lanes, prints and the packed strips by the rails line up with
  // the course), repeating every 16 m along it. The surface runs on past both rails, as loose sand, to the
  // roads' shoulders, so no open desert shows between the course and the roads.
  const map = surfaceMap(data, 'track', true);
  const relief = reliefMap(true);
  map.repeat.set(1, LEN / TILE);
  relief.repeat.set(1, LEN / TILE);
  const surface = new Mesh(white(new PlaneGeometry(2 * HALF, LEN).rotateX(-Math.PI / 2)), surfaceMaterial(map, { grain: 'track', map: relief, scale: 1 }, 0.96));
  surface.position.set(0, 0.02, ZMID);
  surface.receiveShadow = true;
  out.push(surface);

  // asphalt roads: one texture across each road (its lane lines and the sand along its edges line up with
  // the road), repeating every 18 m; the aggregate's relief is a fine normal map tiled every 2.5 m
  for (const [i, { inner, outer }] of ROADS.entries()) {
    const w = Math.abs(outer - inner) + 2; // 1 m sand shoulder each side
    const tex = surfaceMap(data, i ? 'right' : 'left', true);
    tex.repeat.set(1, LEN / ROAD_TILE);
    const grain = reliefMap();
    grain.repeat.set(w / 2.5, LEN / 2.5);
    const road = new Mesh(white(new PlaneGeometry(w, LEN).rotateX(-Math.PI / 2)), surfaceMaterial(tex, { grain: 'grain', map: grain, scale: 0.45 }, 0.9));
    road.position.set((inner + outer) / 2, 0.015, ZMID);
    road.receiveShadow = true;
    out.push(road);
  }

  // sand berms beyond each road over the given z ranges (left open at the stands and car park)
  const bermTex = surfaceMap(data, 'berm');
  bermTex.repeat.set(0.12, 0.12);
  const bermMat = new MeshStandardMaterial({ map: bermTex, roughness: 0.97 });
  const ridges = new Group();
  for (const [za, zb] of berms.left) ridges.add(berm(LEFT_ROAD.outer + 0.5, 1, za, zb, bermMat));
  for (const [za, zb] of berms.right) ridges.add(berm(RIGHT_ROAD.outer - 0.5, -1, za, zb, bermMat));
  mergeStill(ridges);
  out.push(ridges);
  return out;
}

export function finishLine(): Mesh {
  const line = new Mesh(new PlaneGeometry(W, 0.45).rotateX(-Math.PI / 2), new MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 }));
  line.position.set(0, 0.035, 0);
  line.receiveShadow = true;
  return line;
}

/** Long low sand ridge along +Z starting at x0, extending in direction dir (±1). */
function berm(x0: number, dir: number, za: number, zb: number, mat: Material): Mesh {
  const s = new Shape();
  const w = 7;
  const h = 1.1;
  s.moveTo(0, -0.05);
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    s.lineTo(t * w, Math.sin(Math.PI * t) ** 1.4 * h);
  }
  s.lineTo(w, -0.05);
  const g = new ExtrudeGeometry(s, { depth: zb - za, bevelEnabled: false });
  if (dir < 0) g.rotateY(Math.PI).translate(0, 0, zb - za);
  const m = new Mesh(g, mat);
  m.position.set(x0, 0, za);
  m.receiveShadow = true;
  return m;
}

/** White crook posts carrying a single top rail, both sides of the course. `posts` needs an update every frame. */
export function rails(): { objects: Object3D[]; posts: InstanceField } {
  const mat = new MeshStandardMaterial({ color: '#f4f3ee', roughness: 0.32 });
  const pts: Vector3[] = [];
  for (let k = 0; k <= 4; k++) pts.push(new Vector3(0, (0.85 * k) / 4, 0));
  for (let a = 1; a <= 10; a++) {
    const t = (a / 10) * ((Math.PI * 5) / 6);
    pts.push(new Vector3(-0.26 + 0.26 * Math.cos(t), 0.85 + 0.26 * Math.sin(t), 0));
  }
  const curve = new CatmullRomCurve3(pts);
  // full detail beside the camera, a few triangles further off; past half a kilometre a post is thinner than a pixel
  const post = (along: number, around: number) => ({
    geometry: paint(new TubeGeometry(curve, along, 0.035, around, false), new Matrix4(), mat.color, [mat.roughness, 0, 0]), material: paintedMaterial(),
  });
  const near = post(10, 5);
  const far = post(5, 3);
  const spacing = 4.5;
  const n = Math.floor(LEN / spacing);
  const objects: Object3D[] = [];
  const items: FieldItem[] = [];
  for (const side of [1, -1]) {
    tq.setFromAxisAngle(tmp.set(0, 1, 0), side > 0 ? 0 : Math.PI);
    ts.set(1, 1, 1);
    for (let i = 0; i < n; i++) items.push({ matrix: new Matrix4().compose(tmp.set(side * (W / 2 + 0.55), 0, Z0 + i * spacing), tq, ts) });
    const rail = new Mesh(new CylinderGeometry(0.05, 0.05, LEN, 8, 1, true).rotateX(Math.PI / 2), mat);
    rail.position.set(side * (W / 2 + 0.29), 1.11, ZMID);
    rail.castShadow = true;
    objects.push(rail);
  }
  objects.push(...shadowOnly(items, [far.geometry]));
  return { objects, posts: new InstanceField(items, [{ parts: [near], until: 45 }, { parts: [far], until: 500 }], 1.2) };
}

/** Pyramid merlons along a line (Gulf-style crenellation). */
export function merlons(from: Vector3, to: Vector3, step: number, size: number): InstancedMesh {
  const n = Math.max(1, Math.floor(from.distanceTo(to) / step));
  const geo = new ConeGeometry(size * 0.7, size * 1.3, 4).rotateY(Math.PI / 4);
  const im = new InstancedMesh(geo, STONE, n + 1);
  for (let i = 0; i <= n; i++) {
    tmp.lerpVectors(from, to, i / n);
    tm.makeTranslation(tmp.x, tmp.y + size * 0.65, tmp.z);
    im.setMatrixAt(i, tm);
  }
  im.castShadow = true;
  return im;
}

/** Two crenellated pillars and a banner beam spanning the course at z = 0 (local). */
export function gantry(tex: CanvasTexture): Group {
  const g = new Group();
  const x = W / 2 + 1.6;
  for (const sx of [-1, 1]) {
    const pillar = stoneWall(new BoxGeometry(1.3, 8.6, 1.3));
    pillar.position.set(sx * x, 4.3, 0);
    const band = new Mesh(new BoxGeometry(1.42, 0.3, 1.42), TRIM);
    band.position.set(sx * x, 8.3, 0);
    const base = new Mesh(new BoxGeometry(1.6, 0.8, 1.6), STONE);
    base.position.set(sx * x, 0.4, 0);
    pillar.castShadow = band.castShadow = base.castShadow = true;
    pillar.receiveShadow = base.receiveShadow = true;
    g.add(pillar, band, base);
    g.add(merlons(new Vector3(sx * x - 0.45, 8.6, -0.45), new Vector3(sx * x + 0.45, 8.6, -0.45), 0.45, 0.32));
    g.add(merlons(new Vector3(sx * x - 0.45, 8.6, 0.45), new Vector3(sx * x + 0.45, 8.6, 0.45), 0.45, 0.32));
  }
  const banner = new MeshStandardMaterial({ map: tex, roughness: 0.6 });
  const beam = new Mesh(new BoxGeometry(2 * x - 1.3, 1.8, 0.5), [TRIM, TRIM, TRIM, TRIM, banner, banner]);
  beam.position.set(0, 7.2, 0);
  beam.castShadow = true;
  g.add(beam);
  return g;
}

export function finishGantry(): Group {
  return gantry(bannerTexture('FINISH', 'خط النهاية', '#0f4d3a'));
}

/** Start gantry plus two striped booms that swing up when the race starts. */
export function startGate(): StartGate {
  const group = new Group();
  group.add(gantry(bannerTexture('START', 'البداية', '#7a1f1f')));
  const stripes = stripeTexture();
  const armLen = W / 2 - 0.35;
  stripes.repeat.set(armLen / 2.4, 1);
  const armMat = new MeshStandardMaterial({ map: stripes, roughness: 0.5 });
  const postMat = new MeshStandardMaterial({ color: '#3b3b3b', roughness: 0.6 });
  const arms: Group[] = [];
  for (const sx of [1, -1]) {
    const pivot = new Group();
    pivot.position.set(sx * (W / 2 + 0.15), 1.3, 0.4);
    const arm = new Mesh(new BoxGeometry(armLen, 0.13, 0.13), armMat);
    arm.position.x = (-sx * armLen) / 2;
    arm.castShadow = true;
    pivot.add(arm);
    const post = new Mesh(new BoxGeometry(0.3, 1.5, 0.3), postMat);
    post.position.set(sx * (W / 2 + 0.15), 0.75, 0.4);
    post.castShadow = true;
    group.add(pivot, post);
    arms.push(pivot);
  }
  for (const a of arms) mergeStill(a);
  mergeStill(group, (o) => arms.includes(o as Group));
  let t = 0;
  let opening = false;
  return {
    group,
    open() {
      opening = true;
    },
    reset() {
      opening = false;
      t = 0;
      arms.forEach((a) => (a.rotation.z = 0));
    },
    update(dt) {
      if (!opening || t >= 1) return;
      t = Math.min(1, t + dt / 0.9);
      const e = 1 - Math.pow(1 - t, 3);
      arms[0].rotation.z = -1.4 * e;
      arms[1].rotation.z = 1.4 * e;
    },
  };
}

/** Patterned boards along both rails for the last few hundred metres. */
export function hoardings(): Object3D[] {
  const out: Object3D[] = [];
  const geo = new PlaneGeometry(3.6, 0.9);
  const mats = [
    new MeshStandardMaterial({ map: boardTexture('#7a1f1f', '#e9c46a'), roughness: 0.7 }),
    new MeshStandardMaterial({ map: boardTexture('#0f4d3a', '#f3efe4'), roughness: 0.7 }),
  ];
  const back = new MeshStandardMaterial({ color: '#d9d4c8', roughness: 0.8, side: DoubleSide });
  for (const side of [1, -1]) {
    const zs: number[] = [];
    for (let z = -240; z <= 56; z += 4) if (Math.abs(z) > 3) zs.push(z);
    for (let v = 0; v < 2; v++) {
      const list = zs.filter((_, i) => i % 2 === v);
      const im = new InstancedMesh(geo, mats[v], list.length);
      const bk = new InstancedMesh(geo, back, list.length);
      tq.setFromAxisAngle(tmp.set(0, 1, 0), side > 0 ? -Math.PI / 2 : Math.PI / 2);
      list.forEach((z, i) => {
        tm.compose(tmp.set(side * (W / 2 + 1.25), 0.85, z), tq, ts.set(1, 1, 1));
        im.setMatrixAt(i, tm);
        tm.compose(tmp.set(side * (W / 2 + 1.27), 0.85, z), tq, ts);
        bk.setMatrixAt(i, tm);
      });
      im.receiveShadow = true;
      bk.castShadow = true;
      out.push(im, bk);
    }
  }
  return out;
}

/** "Metres to go" boards every 100 m on the left, facing the oncoming field: one picture holds every number, so all the faces are one mesh. */
export function distanceSigns(): Object3D[] {
  const out: Object3D[] = [];
  const metres = Array.from({ length: 20 }, (_, i) => (i + 1) * 100);
  const { texture, cell } = signTexture(metres);
  const faces: BufferGeometry[] = [];
  const postGeo = new CylinderGeometry(0.05, 0.05, 2.7, 6);
  const boardGeo = new PlaneGeometry(1.6, 1.0);
  const backMat = new MeshStandardMaterial({ color: '#e9e5dc', roughness: 0.8 });
  const postMat = new MeshStandardMaterial({ color: '#cfcac0', roughness: 0.5 });
  metres.forEach((m, i) => {
    const g = new Group();
    g.position.set(W / 2 + 1.7, 0, -m);
    for (const dx of [-0.65, 0.65]) {
      const p = new Mesh(postGeo, postMat);
      p.position.set(dx, 1.35, 0);
      p.castShadow = true;
      g.add(p);
    }
    const face = boardGeo.clone().rotateY(Math.PI).translate(W / 2 + 1.7, 2.2, -m - 0.03);
    const uv = face.attributes.uv;
    const [u, v, w, h] = cell(i);
    for (let k = 0; k < uv.count; k++) uv.setXY(k, u + uv.getX(k) * w, v + uv.getY(k) * h);
    faces.push(face);
    const backFace = new Mesh(boardGeo, backMat);
    backFace.position.set(0, 2.2, 0);
    backFace.castShadow = true;
    g.add(backFace);
    out.push(g);
  });
  out.push(new Mesh(mergeGeometries(faces)!, new MeshStandardMaterial({ map: texture, roughness: 0.6 })));
  return out;
}
