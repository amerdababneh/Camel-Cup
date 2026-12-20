import { BufferAttribute, BufferGeometry, Color, Euler, Material, Matrix4, Mesh, Object3D, Quaternion, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _p = new Vector3();
const _s = new Vector3();
const _q = new Quaternion();
const _e = new Euler();
const _d = new Vector3();
const UP = new Vector3(0, 1, 0);

/** Matrix from position, XYZ rotation (radians) and scale. */
export function mtx(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): Matrix4 {
  return new Matrix4().compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
}

/** Matrix that stretches a unit-height, centred, +Y geometry between two points. */
export function between(a: Vector3, b: Vector3, sx: number, sz = sx): Matrix4 {
  _d.subVectors(b, a);
  const len = _d.length();
  _q.setFromUnitVectors(UP, _d.normalize());
  return new Matrix4().compose(_p.copy(a).lerp(b, 0.5), _q, _s.set(sx, len, sz));
}

/** Copy of `geo` reduced to position/normal/uv, non-indexed, transformed, optionally vertex-coloured. */
export function bake(geo: BufferGeometry, m: Matrix4, color?: string | Color): BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const name of Object.keys(g.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
  }
  g.clearGroups();
  g.applyMatrix4(m);
  if (color !== undefined) {
    const c = color instanceof Color ? color : new Color(color);
    const n = g.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new BufferAttribute(arr, 3));
  }
  return g;
}

export function merge(list: BufferGeometry[]): BufferGeometry {
  const out = mergeGeometries(list, false);
  if (!out) throw new Error('mergeGeometries failed (attribute mismatch)');
  list.forEach((g) => g.dispose());
  return out;
}

/** Collects primitives per material and merges each set into one mesh: one draw call per material per rigid part. */
export class Parts {
  private readonly sets = new Map<Material, BufferGeometry[]>();

  add(geo: BufferGeometry, mat: Material, m: Matrix4): this {
    const list = this.sets.get(mat) ?? [];
    list.push(bake(geo, m));
    this.sets.set(mat, list);
    return this;
  }

  /** Adds one mesh per material to `parent`; returns the new meshes. */
  build(parent: Object3D, shadows = true): Mesh[] {
    const out: Mesh[] = [];
    for (const [mat, list] of this.sets) {
      const mesh = new Mesh(merge(list), mat);
      mesh.castShadow = mesh.receiveShadow = shadows;
      parent.add(mesh);
      out.push(mesh);
    }
    this.sets.clear();
    return out;
  }
}

export function smoothstep(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
