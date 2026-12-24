import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  FrontSide,
  InstancedBufferAttribute,
  InstancedMesh,
  type InterleavedBufferAttribute,
  Material,
  Matrix3,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  SkinnedMesh,
  type Texture,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Plain-coloured parts drawn together. A bench, a sign post and a jockey's saddle differ only in colour and finish, so
 * those are kept per vertex (`color`, and `aRM`: roughness, metalness, glow) and one material draws them all: a whole
 * grandstand is one draw call instead of one per part. Draw calls are what a phone's processor spends a frame on.
 */
export type Finish = [roughness: number, metalness: number, glow: number];

let shared: MeshStandardMaterial | undefined;
/** The one material of everything painted. */
export function paintedMaterial(): MeshStandardMaterial {
  if (shared) return shared;
  return (shared = finishes(new MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 })));
}

/** Many copies of one painted shape. They carry a tint (white here) because the tinted ones do: one shader for both. */
export function paintedCopies(geo: BufferGeometry, n: number): InstancedMesh {
  const copies = new InstancedMesh(geo, paintedMaterial(), n);
  copies.instanceColor = whiteTints(n);
  return copies;
}

export const whiteTints = (n: number) => new InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);

const pictures = new WeakMap<Texture, MeshStandardMaterial>();
/** The one material of everything that shows this picture. Its finish is per corner as well, so every picture shares one shader. */
export function pictureMaterial(map: Texture): MeshStandardMaterial {
  let m = pictures.get(map);
  if (!m) pictures.set(map, (m = finishes(new MeshStandardMaterial({ map, roughness: 1, metalness: 0 }))));
  return m;
}

/** Gives a shape the same finish all over, for `pictureMaterial` and `paintedMaterial`. */
export function finish(geo: BufferGeometry, look: Finish): BufferGeometry {
  const rm = new Float32Array(geo.attributes.position.count * 3);
  for (let i = 0; i < rm.length; i++) rm[i] = look[i % 3];
  return geo.setAttribute('aRM', new BufferAttribute(rm, 3));
}

/** Makes a material take its roughness, metalness and glow from each corner's `aRM`. */
export function finishes<T extends MeshStandardMaterial>(m: T): T {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute vec3 aRM;\nvarying vec3 vRM;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRM = aRM;');
    sh.fragmentShader = 'varying vec3 vRM;\n' + sh.fragmentShader
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vRM.x;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vRM.y;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vRM.z;');
  };
  m.customProgramCacheKey = () => 'painted';
  return m;
}

const c0 = new Color();
const c1 = new Color();
const im = new Matrix4();
const full = new Matrix4();

/** A copy of `geo` in the painted form, moved by `m`: indexed, with only position, normal, colour and finish. */
export function paint(geo: BufferGeometry, m: Matrix4, color: Color, finish: Finish, twoSided = false, group?: Range): BufferGeometry {
  const { position, normal, color: tint } = geo.attributes;
  const n = position.count;
  const col = new Float32Array(n * 3);
  const rm = new Float32Array(n * 3);
  for (let i = 0, k = 0; i < n; i++, k += 3) {
    col[k] = tint ? color.r * tint.getX(i) : color.r;
    col[k + 1] = tint ? color.g * tint.getY(i) : color.g;
    col[k + 2] = tint ? color.b * tint.getZ(i) : color.b;
    rm[k] = finish[0];
    rm[k + 1] = finish[1];
    rm[k + 2] = finish[2];
  }
  const index = triangles(geo, m.determinant() < 0, group);
  const g = new BufferGeometry()
    .setAttribute('position', movedPoints(position, m))
    .setAttribute('normal', movedNormals(normal, m))
    .setAttribute('color', new BufferAttribute(col, 3))
    .setAttribute('aRM', new BufferAttribute(rm, 3))
    .setIndex(index);
  if (!twoSided) return g;
  // seen from both sides: the same triangles again, facing the other way
  const back = g.clone().setIndex(flip(index.clone()));
  const facing = back.attributes.normal.array;
  for (let i = 0; i < facing.length; i++) facing[i] *= -1;
  return mergeGeometries([g, back])!;
}

type Points = BufferAttribute | InterleavedBufferAttribute;
interface Range {
  start: number;
  count: number;
}

function movedPoints(from: Points, { elements: e }: Matrix4): BufferAttribute {
  const out = new Float32Array(from.count * 3);
  for (let i = 0, k = 0; k < out.length; i++, k += 3) {
    const x = from.getX(i);
    const y = from.getY(i);
    const z = from.getZ(i);
    out[k] = e[0] * x + e[4] * y + e[8] * z + e[12];
    out[k + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
    out[k + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
  }
  return new BufferAttribute(out, 3);
}

const nm = new Matrix3();
function movedNormals(from: Points, m: Matrix4): BufferAttribute {
  const e = nm.getNormalMatrix(m).elements;
  const out = new Float32Array(from.count * 3);
  for (let i = 0, k = 0; k < out.length; i++, k += 3) {
    const x = from.getX(i);
    const y = from.getY(i);
    const z = from.getZ(i);
    const nx = e[0] * x + e[3] * y + e[6] * z;
    const ny = e[1] * x + e[4] * y + e[7] * z;
    const nz = e[2] * x + e[5] * y + e[8] * z;
    const l = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
    out[k] = nx * l;
    out[k + 1] = ny * l;
    out[k + 2] = nz * l;
  }
  return new BufferAttribute(out, 3);
}

/** The triangles of `geo` (or of one of its groups) as an index of their own. */
function triangles(geo: BufferGeometry, mirrored: boolean, group?: Range): BufferAttribute {
  const from = geo.index?.array;
  const start = group?.start ?? 0;
  const out = new Uint32Array(group?.count ?? from?.length ?? geo.attributes.position.count);
  for (let i = 0; i < out.length; i++) out[i] = from ? from[start + i] : start + i;
  const index = new BufferAttribute(out, 1);
  return mirrored ? flip(index) : index;
}

/** Turns every triangle around, in place. */
function flip(index: BufferAttribute): BufferAttribute {
  const a = index.array;
  for (let i = 0; i < a.length; i += 3) [a[i + 1], a[i + 2]] = [a[i + 2], a[i + 1]];
  return index;
}

const plainHook = Material.prototype.onBeforeCompile;
/** A material the painted one can stand in for: one colour, no pictures, no shader of its own. */
function isPlain(m: Material): m is MeshStandardMaterial {
  const s = m as MeshStandardMaterial;
  return s.isMeshStandardMaterial && !s.map && !s.normalMap && !s.emissiveMap && !s.transparent && !s.alphaTest && s.onBeforeCompile === plainHook;
}

/** A material the picture one can stand in for: one picture in its own colours, perhaps glowing a little, no shader of its own. */
function isPicture(m: Material): m is MeshStandardMaterial {
  const s = m as MeshStandardMaterial;
  return s.isMeshStandardMaterial && !!s.map && (!s.emissiveMap || s.emissiveMap === s.map) && !s.normalMap && !s.roughnessMap && !s.vertexColors
    && !s.transparent && !s.alphaTest && s.side === FrontSide && s.color.getHex() === 0xffffff && s.onBeforeCompile === plainHook;
}

interface Part {
  mesh: Mesh;
  /** Where it stands under the root (one per instance). */
  at: Matrix4[];
  tints: Color[] | null;
  material: Material;
  group?: Range;
}

/**
 * Merges the still meshes under `root`, in place: every plain-coloured one (each instance of an instanced one too) into
 * one painted mesh, those showing a picture into one mesh per picture, and the rest into one mesh per material. Leave
 * out what moves by itself or changes: `skip` keeps an object, and everything in it, as it is.
 */
export function mergeStill(root: Object3D, skip: (o: Object3D) => boolean = () => false) {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const sets = new Map<string, Part[]>();
  const partsOf = new Map<Mesh, number>();
  const visit = (o: Object3D) => {
    if (skip(o)) return;
    const mesh = o as Mesh;
    if (mesh.isMesh && !(o as SkinnedMesh).isSkinnedMesh) {
      const many = (o as InstancedMesh).isInstancedMesh ? (o as InstancedMesh) : null;
      const mats = [mesh.material].flat() as Material[];
      if (!many || mats.every((m) => isPlain(m) || isPicture(m))) {
        const local = full.multiplyMatrices(toRoot, mesh.matrixWorld);
        const at = many ? Array.from({ length: many.count }, (_, i) => local.clone().multiply((many.getMatrixAt(i, im), im))) : [local.clone()];
        const tints = many?.instanceColor ? at.map((_, i) => (many.getColorAt(i, c1), c1.clone())) : null;
        const groups = Array.isArray(mesh.material) ? mesh.geometry.groups : [undefined];
        partsOf.set(mesh, groups.length);
        for (const group of groups) {
          const material = mats[group?.materialIndex ?? 0];
          const kind = isPlain(material) ? 'painted' : isPicture(material) ? material.map!.uuid : material.uuid;
          const key = `${kind} ${+mesh.castShadow}${+mesh.receiveShadow}`;
          let list = sets.get(key);
          if (!list) sets.set(key, (list = []));
          list.push({ mesh, at, tints, material, group });
        }
      }
    }
    for (const child of o.children) visit(child);
  };
  visit(root);
  const gone = new Set<Mesh>();
  const out: Mesh[] = [];
  for (const list of sets.values()) {
    const { material, mesh: first } = list[0];
    const plain = isPlain(material);
    const picture = !plain && isPicture(material);
    if (!plain && !picture && list.length === 1 && partsOf.get(first) === 1) continue; // nothing to share its draw call with
    const geos = list.flatMap(({ mesh, at, tints, material: m, group }) => at.map((mx, i) => {
      const s = m as MeshStandardMaterial;
      if (plain) return painted(mesh.geometry, s, mx, tints?.[i], group);
      const g = textured(mesh.geometry, mx, group);
      return picture ? finish(g, [s.roughness, s.metalness, s.emissiveMap ? s.emissiveIntensity : 0]) : g;
    }));
    const merged = new Mesh(mergeGeometries(geos)!, plain ? paintedMaterial() : picture ? pictureMaterial(material.map!) : material);
    merged.name = plain ? 'painted' : picture ? 'picture' : 'merged';
    merged.castShadow = first.castShadow;
    merged.receiveShadow = first.receiveShadow;
    out.push(merged);
    for (const part of list) gone.add(part.mesh);
  }
  for (const m of gone) {
    if (m.children.length) m.parent?.add(...m.children);
    m.removeFromParent();
  }
  if (out.length) root.add(...out);
}

function painted(geo: BufferGeometry, mat: MeshStandardMaterial, m: Matrix4, tint?: Color, group?: Part['group']) {
  c0.copy(mat.color);
  if (tint) c0.multiply(tint);
  // a lit part shows the light it gives off
  const lit = mat.emissive.r + mat.emissive.g + mat.emissive.b > 0;
  if (lit && mat.emissiveIntensity > 1) c0.copy(mat.emissive);
  return paint(mat.flatShading ? flat(geo) : geo, m, c0, [mat.roughness, mat.metalness, lit ? mat.emissiveIntensity : 0], mat.side === DoubleSide, group);
}

/** A copy with only position, normal and picture coordinates, moved by `m`. */
function textured(geo: BufferGeometry, m: Matrix4, group?: Range) {
  const { position, normal, uv, color } = geo.attributes;
  const g = new BufferGeometry().setAttribute('position', movedPoints(position, m)).setIndex(triangles(geo, false, group));
  if (normal) g.setAttribute('normal', movedNormals(normal, m));
  if (uv) g.setAttribute('uv', uv.clone());
  if (color) g.setAttribute('color', color.clone());
  return g;
}

function flat(geo: BufferGeometry) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.computeVertexNormals();
  return g;
}
