import {
  Bone,
  Box3,
  BufferAttribute,
  BufferGeometry,
  BufferGeometryLoader,
  Color,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  Raycaster,
  SkinnedMesh,
  Vector3,
} from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { axisInParent, findSkinnedMesh, transferSkinWeights } from '../assets/skinning';
import { prebaked } from '../assets/generatedCache';
import { MODELS } from '../assets/manifest';
import { averageColor } from '../util/image';

/** Height of the loaded camel (ears) in metres. Racing dromedaries stand ~1.8 m at the hump. */
export const CAMEL_HEIGHT = 2.3;

export type LegKey = 'FL' | 'FR' | 'HL' | 'HR';
export type ChainKey = LegKey | 'spine' | 'neck' | 'tail';

/** Bone name patterns of the Tripo quadruped rig (names are sanitised by three: "tripo::Spine_0" → "tripoSpine_0"). */
const CHAINS: Record<ChainKey, RegExp[]> = {
  spine: [/Spine_0$/, /Spine_1$/, /Spine_2$/],
  neck: [/Head_0$/, /Head_1$/, /Head_2$/],
  tail: [/(^|\D)bone_5$/, /Tail_0$/, /Tail_1$/],
  FL: [0, 1, 2, 3, 4].map((i) => new RegExp(`(^|\\D)0_Left_Limb_${i}$`)),
  FR: [0, 1, 2, 3, 4].map((i) => new RegExp(`(^|\\D)0_Right_Limb_${i}$`)),
  HL: [0, 1, 2, 3].map((i) => new RegExp(`(^|\\D)1_Left_Limb_${i}$`)),
  HR: [0, 1, 2, 3].map((i) => new RegExp(`(^|\\D)1_Right_Limb_${i}$`)),
};

export interface BoneInfo {
  name: string;
  rest: Quaternion;
  /** Model-space X (lateral), Y (up), Z (forward) axes in the bone's parent frame. */
  ax: Vector3;
  ay: Vector3;
  az: Vector3;
}

export interface CamelAsset {
  /** Faces +Z, feet on y = 0, centred in X/Z, CAMEL_HEIGHT tall. Never added to the scene. */
  template: Group;
  chains: Record<ChainKey, (BoneInfo | null)[]>;
  /** Saddle blanket in the skinned mesh's geometry space, skinned to the camel's skeleton. */
  blanket: BufferGeometry;
  /** Where the saddle sits along the blanket (0 front … 1 back), for the painted girth strap. */
  seatU: number;
  /** Robot jockey placement relative to its bone. */
  jockey: { bone: string; local: Matrix4; top: number };
  /**
   * Halter rings (centres in model space, radii in metres). `boneInv` maps model space into the head
   * bone's frame, so a group with that matrix parented to the bone can be built in model coordinates.
   */
  halter: { bone: string; boneInv: Matrix4; nose: Vector3; noseR: [number, number]; crown: Vector3; crownR: [number, number] };
  nose: number;
  length: number;
  /** Average texture colour, for tinting copies toward each runner's coat. */
  baseColor: Color;
  /** For slow phones: a plainer coat. */
  simple: boolean;
}

const DOWN = new Vector3(0, -1, 0);
const tmpV = new Vector3();

/** Blanket grid: columns front → back, rows left hem → over the back → right hem. */
const BL_NU = 22;
const BL_NV = 26;
/** How far the coat is pulled in under the blanket (world metres), so no bulge of the gallop reaches the cloth. */
const COAT_TUCK = 0.03;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * How far the body reaches sideways at a height and length (world, rest pose), per side, on a 1.5 cm grid.
 * Every triangle marks all the cells its (y, z) bounds touch with its widest corner, so the answer is
 * never short of the real surface: no point of a triangle reaches further out than its widest corner.
 */
/** The body's triangles in world space (rest pose): flat corner positions, three per triangle. */
function bodyTriangles(mesh: SkinnedMesh): Float32Array {
  const geo = mesh.geometry;
  const count = geo.attributes.position.count;
  const world = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    mesh.getVertexPosition(i, tmpV).applyMatrix4(mesh.matrixWorld);
    world.set([tmpV.x, tmpV.y, tmpV.z], i * 3);
  }
  const index = geo.index;
  const n = index ? index.count : count;
  const out = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) {
    const v = index ? index.getX(k) : k;
    out[k * 3] = world[v * 3];
    out[k * 3 + 1] = world[v * 3 + 1];
    out[k * 3 + 2] = world[v * 3 + 2];
  }
  return out;
}

function widthField(tri: Float32Array, box: Box3): (y: number, z: number, side: number) => number {
  const CELL = 0.015;
  const ny = Math.ceil((box.max.y - box.min.y) / CELL) + 2;
  const nz = Math.ceil((box.max.z - box.min.z) / CELL) + 2;
  const plus = new Float32Array(ny * nz);
  const minus = new Float32Array(ny * nz);
  const cy = (y: number) => Math.min(ny - 1, Math.max(0, Math.floor((y - box.min.y) / CELL)));
  const cz = (z: number) => Math.min(nz - 1, Math.max(0, Math.floor((z - box.min.z) / CELL)));
  const tris = tri.length / 9;
  for (let t = 0; t < tris; t++) {
    let y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity, xp = 0, xm = 0;
    for (let k = 0; k < 3; k++) {
      const o = t * 9 + k * 3;
      const x = tri[o], y = tri[o + 1], z = tri[o + 2];
      y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      z0 = Math.min(z0, z); z1 = Math.max(z1, z);
      if (x > xp) xp = x;
      if (-x > xm) xm = -x;
    }
    for (let a = cy(y0); a <= cy(y1); a++) {
      for (let b = cz(z0); b <= cz(z1); b++) {
        const k = a * nz + b;
        if (xp > plus[k]) plus[k] = xp;
        if (xm > minus[k]) minus[k] = xm;
      }
    }
  }
  return (y, z, side) => (side > 0 ? plus : minus)[cy(y) * nz + cz(z)];
}

/** Everything measured on the model once, at build time: how big it is and how its tack fits (see tools/bake-models.cjs). */
interface CamelFit {
  /** Scale and place of the model: CAMEL_HEIGHT tall, feet on the ground, centred. */
  scale: number;
  position: number[];
  min: number[];
  max: number[];
  blanket: ReturnType<BufferGeometry['toJSON']>;
  cover: Float32Array;
  seatU: number;
  jockey: { bone: string; local: number[]; top: number };
  halter: { bone: string; boneInv: number[]; nose: number[]; noseR: [number, number]; crown: number[]; crownR: [number, number] };
  baseColor: number[];
}

/** `simple`: fewer triangles and a plainer coat, for slow phones. */
export async function prepareCamel(gltf: GLTF, simple = false): Promise<CamelAsset | null> {
  const model = gltf.scene;
  const mesh = findSkinnedMesh(model);
  if (!mesh) return null;
  // the file also brings a lighter set of triangles over the same corners
  let light: SkinnedMesh | null = null;
  model.traverse((o) => {
    if (o.userData.level && isSkinned(o)) light = o;
  });
  const lighter = light as SkinnedMesh | null;
  lighter?.removeFromParent();

  const template = new Group();
  const fit = new Group();
  fit.add(model);
  template.add(fit);
  template.updateMatrixWorld(true);
  const bones: Bone[] = [];
  model.traverse((o) => {
    if ((o as Bone).isBone) bones.push(o as Bone);
    const m = o as Mesh;
    if (!m.isMesh) return;
    m.castShadow = m.receiveShadow = true;
    m.frustumCulled = false; // bind-pose bounds don't cover a galloping pose
  });

  // only the fit is shared: each runner still binds its own skeleton and silks
  const positions = mesh.geometry.attributes.position;
  const version = JSON.stringify([3, MODELS.camel.bytes, positions.count, CAMEL_HEIGHT, BL_NU, BL_NV, COAT_TUCK]);
  const fitted = await prebaked('camel/fit', version, async () => fitCamel(template, fit, mesh, bones));
  fit.scale.setScalar(fitted.scale);
  fit.position.fromArray(fitted.position);
  template.updateMatrixWorld(true);

  // body coordinates for the coat shader: x −1…1 across, y 0 (feet)…1 (top), z 0 (tail)…1 (nose)
  // (the model lies in its rest pose, so its corners need no skinning)
  const { min, max } = fitted;
  const body = new Float32Array(positions.count * 3);
  const hw = Math.max(1e-6, -min[0], max[0]);
  for (let i = 0; i < positions.count; i++) {
    tmpV.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld);
    body[i * 3] = tmpV.x / hw;
    body[i * 3 + 1] = tmpV.y / max[1];
    body[i * 3 + 2] = (tmpV.z - min[2]) / (max[2] - min[2]);
  }
  mesh.geometry.setAttribute('aBody', new BufferAttribute(body, 3));
  mesh.geometry.setAttribute('aCover', new BufferAttribute(fitted.cover, 1));
  if (simple && lighter) mesh.geometry.setIndex(lighter.geometry.index);

  const { chains, missing } = findChains(template, bones);
  if (missing.length) console.warn(`[camel] rig bones not found for: ${missing.join(', ')} — those parts won't animate`);
  const { jockey, halter } = fitted;
  const vec = (v: number[]) => new Vector3().fromArray(v);
  return {
    template,
    chains,
    blanket: new BufferGeometryLoader().parse(fitted.blanket),
    seatU: fitted.seatU,
    jockey: { ...jockey, local: new Matrix4().fromArray(jockey.local) },
    halter: { ...halter, boneInv: new Matrix4().fromArray(halter.boneInv), nose: vec(halter.nose), crown: vec(halter.crown) },
    nose: max[2],
    length: max[2] - min[2],
    baseColor: new Color().fromArray(fitted.baseColor),
    simple,
  };
}

function findChains(template: Group, bones: Bone[]) {
  const X = new Vector3(1, 0, 0);
  const Y = new Vector3(0, 1, 0);
  const Z = new Vector3(0, 0, 1);
  const info = (re: RegExp): BoneInfo | null => {
    const b = bones.find((x) => re.test(x.name));
    if (!b) return null;
    return { name: b.name, rest: b.quaternion.clone(), ax: axisInParent(b, template, X), ay: axisInParent(b, template, Y), az: axisInParent(b, template, Z) };
  };
  const chains = Object.fromEntries(Object.entries(CHAINS).map(([k, list]) => [k, list.map(info)])) as CamelAsset['chains'];
  const missing = Object.entries(chains).filter(([, l]) => l.some((b) => !b)).map(([k]) => k);
  return { chains, missing };
}

/** Measures the model and fits the saddle blanket, the jockey and the halter to its surface. */
function fitCamel(template: Group, fit: Group, mesh: SkinnedMesh, bones: Bone[]): CamelFit {
  // ---------- normalise: height, centre, feet on the ground ----------
  const box = new Box3().setFromObject(template, true);
  const scale = CAMEL_HEIGHT / Math.max(1e-6, box.max.y - box.min.y);
  fit.scale.setScalar(scale);
  template.updateMatrixWorld(true);
  box.setFromObject(template, true);
  const c = box.getCenter(new Vector3());
  fit.position.set(-c.x, -box.min.y, -c.z);
  template.updateMatrixWorld(true);
  box.setFromObject(template, true);
  const { chains } = findChains(template, bones);
  const Y = new Vector3(0, 1, 0);

  // ---------- surface probes (static copy of the mesh in its rest pose) ----------
  // All tack rays lie in a constant-Z plane. Group the rest-pose triangles into
  // 4 cm slices so each probe only intersects the triangles crossing its plane.
  const source = mesh.geometry;
  const positions = source.attributes.position;
  const slices = new Map<number, number[]>();
  const slice = (z: number) => Math.floor(z / 0.04);
  const z = new Float64Array(positions.count);
  for (let i = 0; i < positions.count; i++) {
    z[i] = tmpV.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld).z;
  }
  const vertex = (i: number) => source.index ? source.index.getX(i) : i;
  const count = source.index?.count ?? positions.count;
  for (let i = 0; i < count; i += 3) {
    const a = vertex(i), b = vertex(i + 1), c = vertex(i + 2);
    const lo = slice(Math.min(z[a], z[b], z[c]) - 1e-6);
    const hi = slice(Math.max(z[a], z[b], z[c]) + 1e-6);
    for (let k = lo; k <= hi; k++) {
      if (!slices.has(k)) slices.set(k, []);
      slices.get(k)!.push(a, b, c);
    }
  }
  const indices = new Map<number, BufferAttribute>();
  for (const [k, ids] of slices) indices.set(k, new BufferAttribute(new Uint32Array(ids), 1));
  const probeGeometry = new BufferGeometry().setAttribute('position', positions);
  const probe = new Mesh(probeGeometry, new MeshStandardMaterial());
  probe.matrixAutoUpdate = false;
  probe.matrixWorld.copy(mesh.matrixWorld);
  probe.matrix.copy(mesh.matrixWorld);
  const ray = new Raycaster();
  const hit = (from: Vector3, dir: Vector3) => {
    const index = indices.get(slice(from.z));
    if (!index) return null;
    probeGeometry.setIndex(index);
    ray.set(from, dir);
    ray.far = 10;
    return ray.intersectObject(probe, false)[0] ?? null;
  };
  const wp = (name?: string) => {
    const b = bones.find((x) => x.name === name);
    return b ? b.getWorldPosition(new Vector3()) : new Vector3();
  };

  // back profile along the centre line: find the hump
  let humpZ = 0;
  let humpY = 0;
  const backY = (z: number) => hit(new Vector3(0, box.max.y + 1, z), DOWN)?.point.y ?? 0;
  const shoulder = wp(chains.FL[0]?.name);
  const hip = wp(chains.HL[0]?.name);
  for (let i = 0; i <= 30; i++) {
    const z = hip.z + ((shoulder.z - hip.z) * i) / 30;
    const y = backY(z);
    if (y > humpY) {
      humpY = y;
      humpZ = z;
    }
  }

  // ---------- saddle blanket draped over the back and hump ----------
  const zFront = shoulder.z - 0.055;
  const zBack = hip.z + 0.035;
  const tri = bodyTriangles(mesh);
  const blanket = drapeBlanket(hit, widthField(tri, box), zFront, zBack, humpY);
  coatTuck(mesh, blanket, zFront, zBack);
  blanket.applyMatrix4(mesh.matrixWorld.clone().invert());
  transferSkinWeights(blanket, mesh);

  // ---------- robot jockey: on the saddle just behind the top of the hump ----------
  // the very top of the hump is a narrow ridge of fur, so seat the pad on the average height around it
  const seatZ = humpZ - 0.14;
  let seatY = 0;
  let ns = 0;
  for (let dx = -0.12; dx <= 0.121; dx += 0.06) {
    for (let dz = -0.12; dz <= 0.121; dz += 0.06) {
      const h = hit(new Vector3(dx, box.max.y + 1, seatZ + dz), DOWN);
      if (h) {
        seatY += h.point.y;
        ns++;
      }
    }
  }
  seatY = ns ? seatY / ns : backY(seatZ);
  const seatBone = bones.find((b) => b.name === chains.spine[0]?.name) ?? bones[0];
  const seatWorld = new Matrix4().makeTranslation(0, seatY + 0.01, seatZ);
  seatBone.updateWorldMatrix(true, false);
  const jockeyLocal = seatBone.matrixWorld.clone().invert().multiply(seatWorld);

  // ---------- halter rings around the muzzle and behind the ears ----------
  const headBone = bones.find((b) => b.name === chains.neck[2]?.name) ?? bones[0];
  const headPos = headBone.getWorldPosition(new Vector3());
  const noseZ = box.max.z;
  // the ray from below can run into the throat behind the jaw, so cap the ring's height
  const ring = (z: number, maxR: number): { y: number; ry: number; rx: number } => {
    const top = hit(new Vector3(0, box.max.y + 1, z), DOWN)?.point.y ?? headPos.y + 0.1;
    const bottom = hit(new Vector3(0, headPos.y - 1.2, z), Y)?.point.y ?? headPos.y - 0.1;
    const ry = Math.min((top - bottom) / 2, maxR);
    const y = top - ry;
    const side = hit(new Vector3(1.5, y, z), new Vector3(-1, 0, 0))?.point.x ?? 0.1;
    return { y, ry, rx: Math.abs(side) };
  };
  const nz = noseZ - 0.13;
  const nr = ring(nz, 0.14);
  const cz = headPos.z - 0.02;
  const cr = ring(cz, 0.13);
  headBone.updateWorldMatrix(true, false);
  const halter = {
    bone: headBone.name,
    boneInv: headBone.matrixWorld.clone().invert(),
    nose: new Vector3(0, nr.y, nz),
    noseR: [nr.rx + 0.012, nr.ry + 0.012] as [number, number],
    crown: new Vector3(0, cr.y, cz),
    crownR: [cr.rx + 0.014, cr.ry + 0.014] as [number, number],
  };

  const map = (mesh.material as MeshStandardMaterial).map;
  return {
    scale,
    position: fit.position.toArray(),
    min: box.min.toArray(),
    max: box.max.toArray(),
    blanket: blanket.toJSON(),
    cover: mesh.geometry.attributes.aCover.array as Float32Array,
    seatU: (zFront - seatZ) / (zFront - zBack),
    jockey: { bone: seatBone.name, local: jockeyLocal.toArray(), top: seatY + 0.75 },
    halter: { ...halter, boneInv: halter.boneInv.toArray(), nose: halter.nose.toArray(), crown: halter.crown.toArray() },
    baseColor: (averageColor(map?.image) ?? new Color('#c8a27a')).toArray(),
  };
}

/**
 * Cloth draped over the back: rays toward the body's centre line find the surface, then below the
 * widest point the cloth falls straight down like real fabric. UV: u front→back, v left hem → right hem.
 */
function drapeBlanket(
  hit: (from: Vector3, dir: Vector3) => { point: Vector3; face?: { normal: Vector3 } | null } | null,
  width: (y: number, z: number, side: number) => number,
  zFront: number,
  zBack: number,
  humpY: number,
): BufferGeometry {
  const NU = BL_NU;
  const NV = BL_NV;
  const aMax = (100 * Math.PI) / 180;
  const hem = 0.16; // extra drop below the last ray
  const off = 0.015; // clearance from the skin
  const cy = humpY - 0.55;
  const grid: Vector3[][] = [];
  const rays: { c: Vector3; d: Vector3; r: number }[][] = [];
  const dir = new Vector3();
  for (let i = 0; i <= NU; i++) {
    const t = i / NU;
    const z = zFront + (zBack - zFront) * t;
    const col: Vector3[] = [];
    const rc: { c: Vector3; d: Vector3; r: number }[] = [];
    for (let j = 0; j <= NV; j++) {
      const a = -aMax + (2 * aMax * j) / NV; // -: left (+X), +: right (-X)
      dir.set(-Math.sin(a), Math.cos(a), 0);
      const centre = new Vector3(0, cy, z);
      const from = centre.clone().addScaledVector(dir, 1.4);
      const h = hit(from, dir.clone().negate());
      const p = h ? h.point.clone().addScaledVector(dir, off) : centre.clone().addScaledVector(dir, 0.45);
      col.push(p);
      rc.push({ c: centre, d: dir.clone(), r: p.clone().sub(centre).dot(dir) });
    }
    rays.push(rc);
    // fall straight down below the widest point on each side
    let li = 0;
    let ri = NV;
    for (let j = 0; j <= NV / 2; j++) if (col[j].x > col[li].x) li = j;
    for (let j = NV; j >= NV / 2; j--) if (col[j].x < col[ri].x) ri = j;
    const lx = col[li].x;
    const rx = col[ri].x;
    for (let j = 0; j < li; j++) col[j].x = lx + (li - j) * 0.002;
    for (let j = NV; j > ri; j--) col[j].x = rx - (j - ri) * 0.002;
    // hem: the bottom rows continue down
    col[0].y = Math.min(col[0].y, col[1].y - hem);
    col[NV].y = Math.min(col[NV].y, col[NV - 1].y - hem);
    grid.push(col);
  }
  // relax: neighbour smoothing keeps wrinkles from the fur detail out of the cloth
  for (let it = 0; it < 8; it++) {
    for (let i = 1; i < NU; i++) {
      for (let j = 1; j < NV; j++) {
        const p = grid[i][j];
        const avg = new Vector3().add(grid[i - 1][j]).add(grid[i + 1][j]).add(grid[i][j - 1]).add(grid[i][j + 1]).multiplyScalar(0.25);
        p.lerp(avg, 0.5);
        // smoothing may only lift the cloth away from the body, never push it in
        const ry = rays[i][j];
        const r = tmpV.copy(p).sub(ry.c).dot(ry.d);
        if (r < ry.r) p.addScaledVector(ry.d, ry.r - r);
      }
    }
  }
  // Nothing of the body may come through the lower cloth. The fan of rays reaches only a little below the
  // barrel's centre, but the belly keeps widening under it, so the hanging part used to sit inside the body.
  // Each flank segment is checked along its length (and halfway to the next column) against the body's
  // real width, and below the widest point the fabric hangs straight: it never tucks back in under a bulge.
  const FLANK = (55 * Math.PI) / 180;
  const isFlank = (j: number) => Math.abs(-aMax + (2 * aMax * j) / NV) >= FLANK;
  const halfDz = Math.abs(zBack - zFront) / NU / 2;
  for (let i = 0; i <= NU; i++) {
    const col = grid[i];
    for (const side of [1, -1]) {
      const order: number[] = [];
      for (let k = 0; k <= NV / 2; k++) order.push(side > 0 ? NV / 2 - k : NV / 2 + k); // ridge → hem
      for (let k = 1; k < order.length; k++) {
        if (!isFlank(order[k])) continue;
        const p = col[order[k]];
        const q = col[order[k - 1]];
        const n = Math.max(2, Math.ceil(p.distanceTo(q) / 0.01));
        let m = 0;
        for (let s = 0; s <= n; s++) {
          const y = q.y + ((p.y - q.y) * s) / n;
          const z = q.z + ((p.z - q.z) * s) / n;
          m = Math.max(m, width(y, z - halfDz, side), width(y, z, side), width(y, z + halfDz, side));
        }
        m += off;
        if (side * p.x < m) p.x = side * m;
        if (isFlank(order[k - 1]) && side * q.x < m) q.x = side * m;
      }
      for (let k = 1; k < order.length; k++) {
        const p = col[order[k]];
        const q = col[order[k - 1]];
        if (isFlank(order[k]) && side * p.x < side * q.x) p.x = q.x;
      }
    }
  }

  // Ease the silhouette across the shoulders and smooth the free edges too.
  // The width field includes fur tips, so allow a little of the clearance to relax.
  for (let pass = 0; pass < 5; pass++) {
    const prev = grid.map(col => col.map(p => p.clone()));
    for (let i = 0; i <= NU; i++) {
      for (let j = 0; j <= NV; j++) {
        const p = grid[i][j];
        const left = prev[Math.max(0, i - 1)][j];
        const right = prev[Math.min(NU, i + 1)][j];
        p.x += (left.x + right.x - 2 * p.x) * 0.25;
        p.y += (left.y + right.y - 2 * p.y) * 0.25;
        if (j > 0 && j < NV) {
          const avg = tmpV.copy(prev[i][j - 1]).lerp(prev[i][j + 1], 0.5);
          p.lerp(avg, 0.35);
        }
        const ray = rays[i][j];
        const gap = tmpV.copy(p).sub(ray.c).dot(ray.d) - ray.r;
        if (gap < -0.01) p.addScaledVector(ray.d, -gap - 0.01);
      }
    }
  }

  // Pin each binding close to the coat and ease into the looser middle.
  // The bottom row hangs below its ray, so fit it horizontally at hem height.
  for (let i = 0; i <= NU; i++) {
    const fit = 1 - smooth(0, 3, Math.min(i, NU - i));
    if (!fit) continue;
    for (let j = 0; j <= NV; j++) {
      const p = grid[i][j];
      const { c, d, r } = rays[i][j];
      if (j === 0 || j === NV) {
        const side = Math.sign(p.x);
        const edge = hit(new Vector3(side, p.y, p.z), new Vector3(-side, 0, 0));
        if (edge) p.x += (edge.point.x + side * 0.02 - p.x) * fit;
      } else {
        p.lerp(tmpV.copy(c).addScaledVector(d, r - off + (isFlank(j) ? 0.014 : 0.007)), fit);
      }
    }
  }

  const pos = new Float32Array((NU + 1) * (NV + 1) * 3);
  const uv = new Float32Array((NU + 1) * (NV + 1) * 2);
  for (let i = 0; i <= NU; i++) {
    for (let j = 0; j <= NV; j++) {
      const k = i * (NV + 1) + j;
      const p = grid[i][j];
      pos.set([p.x, p.y, p.z], k * 3);
      // Anchor the stripes and race number to height above the hem. Blend
      // back into the ridge at the top where the fabric bends over the hump.
      const row = Math.min(j, NV - j);
      const hemY = grid[i][j < NV / 2 ? 0 : NV].y;
      const height = (p.y - hemY) / (1.55 * (zFront - zBack));
      const blend = smooth(0.23, 0.5, row / NV);
      const v = Math.min(0.46, height) * (1 - blend) + (row / NV) * blend;
      uv.set([i / NU, j < NV / 2 ? 1 - v : v], k * 2);
    }
  }
  const idx: number[] = [];
  for (let i = 0; i < NU; i++) {
    for (let j = 0; j < NV; j++) {
      const a = i * (NV + 1) + j;
      const b = a + NV + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1); // outward-facing
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * aCover on the body: how far (geometry units) the coat vertex is pulled in along its normal because the
 * blanket covers it. Full depth well inside the cloth, easing to nothing 2 cm from its edges, so the coat
 * still meets the hem and the front and back edges where it shows.
 */
function coatTuck(mesh: SkinnedMesh, blanketWorld: BufferGeometry, zFront: number, zBack: number) {
  const bp = blanketWorld.attributes.position;
  const hemY = (i: number, side: number) => bp.getY(i * (BL_NV + 1) + (side > 0 ? 0 : BL_NV));
  const depth = COAT_TUCK / mesh.matrixWorld.getMaxScaleOnAxis();
  const count = mesh.geometry.attributes.position.count;
  const cover = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    mesh.getVertexPosition(i, tmpV).applyMatrix4(mesh.matrixWorld);
    const t = (tmpV.z - zFront) / (zBack - zFront);
    if (t <= 0 || t >= 1) continue;
    const fi = t * BL_NU;
    const i0 = Math.floor(fi);
    const f = fi - i0;
    const side = tmpV.x >= 0 ? 1 : -1;
    const hy = hemY(i0, side) * (1 - f) + hemY(Math.min(BL_NU, i0 + 1), side) * f;
    const d = Math.min(zFront - tmpV.z, tmpV.z - zBack, tmpV.y - hy);
    cover[i] = smooth(0.02, 0.07, d) * depth;
  }
  mesh.geometry.setAttribute('aCover', new BufferAttribute(cover, 1));
}

export function isSkinned(o: Object3D): o is SkinnedMesh {
  return (o as SkinnedMesh).isSkinnedMesh === true;
}
