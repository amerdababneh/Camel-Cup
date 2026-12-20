import {
  Bone,
  BufferAttribute,
  BufferGeometry,
  Matrix4,
  Mesh,
  Object3D,
  Quaternion,
  SkinnedMesh,
  Vector3,
  Vector4,
} from 'three';

const _v = new Vector3();
const _n = new Vector3();
const _m = new Matrix4();
const _sum = new Matrix4();
const _sw = new Vector4();
const _si = new Vector4();
const _q = new Quaternion();
const _q2 = new Quaternion();
const _a = new Vector3();
const _b = new Vector3();

/** Finds the first descendant whose (sanitised) name matches. */
export function findNode<T extends Object3D = Object3D>(root: Object3D, re: RegExp): T | null {
  let hit: Object3D | null = null;
  root.traverse((o) => {
    if (!hit && re.test(o.name)) hit = o;
  });
  return hit as T | null;
}

export function findSkinnedMesh(root: Object3D): SkinnedMesh | null {
  let hit: SkinnedMesh | null = null;
  root.traverse((o) => {
    if (!hit && (o as SkinnedMesh).isSkinnedMesh) hit = o as SkinnedMesh;
  });
  return hit;
}

/**
 * Runs the skinning on the CPU: positions and normals of `mesh` in its current pose, expressed in the
 * space of `space` (usually the normalised model root). Keeps uv; drops skin attributes.
 */
export function bakePose(mesh: SkinnedMesh, space: Object3D): BufferGeometry {
  space.updateMatrixWorld(true);
  mesh.skeleton.update();
  const src = mesh.geometry;
  const pos = src.attributes.position;
  const nrm = src.attributes.normal;
  const si = src.attributes.skinIndex as BufferAttribute;
  const sw = src.attributes.skinWeight as BufferAttribute;
  const n = pos.count;
  const outP = new Float32Array(n * 3);
  const outN = new Float32Array(n * 3);
  const bones = mesh.skeleton.boneMatrices!;
  // world = mesh.matrixWorld · bindMatrixInverse · Σ w·bone · bindMatrix; then into `space`
  const toSpace = new Matrix4().copy(space.matrixWorld).invert().multiply(mesh.matrixWorld).multiply(mesh.bindMatrixInverse);
  for (let i = 0; i < n; i++) {
    _si.fromBufferAttribute(si, i);
    _sw.fromBufferAttribute(sw, i);
    _sum.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
    for (let k = 0; k < 4; k++) {
      const w = _sw.getComponent(k);
      if (w === 0) continue;
      _m.fromArray(bones, _si.getComponent(k) * 16);
      for (let e = 0; e < 16; e++) _sum.elements[e] += _m.elements[e] * w;
    }
    _sum.premultiply(toSpace).multiply(mesh.bindMatrix);
    _v.fromBufferAttribute(pos, i).applyMatrix4(_sum);
    outP.set([_v.x, _v.y, _v.z], i * 3);
    _n.fromBufferAttribute(nrm, i).transformDirection(_sum);
    outN.set([_n.x, _n.y, _n.z], i * 3);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(outP, 3));
  g.setAttribute('normal', new BufferAttribute(outN, 3));
  if (src.attributes.uv) g.setAttribute('uv', src.attributes.uv.clone());
  if (src.index) g.setIndex(src.index.clone());
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

/**
 * Gives `geo` (positions in the skinned mesh's local/bind space) skin attributes copied from the
 * nearest vertex of `mesh`, so it deforms with the same skeleton.
 */
export function transferSkinWeights(geo: BufferGeometry, mesh: SkinnedMesh) {
  const src = mesh.geometry;
  const sp = src.attributes.position;
  const ssi = src.attributes.skinIndex;
  const ssw = src.attributes.skinWeight;
  const tp = geo.attributes.position;
  const si = new Uint16Array(tp.count * 4);
  const sw = new Float32Array(tp.count * 4);
  for (let i = 0; i < tp.count; i++) {
    _v.fromBufferAttribute(tp, i);
    let best = 0;
    let bd = Infinity;
    for (let j = 0; j < sp.count; j++) {
      const dx = sp.getX(j) - _v.x;
      const dy = sp.getY(j) - _v.y;
      const dz = sp.getZ(j) - _v.z;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < bd) {
        bd = d;
        best = j;
      }
    }
    for (let k = 0; k < 4; k++) {
      si[i * 4 + k] = ssi.getComponent(best, k);
      sw[i * 4 + k] = ssw.getComponent(best, k);
    }
  }
  geo.setAttribute('skinIndex', new BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new BufferAttribute(sw, 4));
}

/** Per-vertex sum of the skin weights of the given bones (0..1). */
export function boneInfluence(mesh: SkinnedMesh, bones: (Bone | null)[]): Float32Array {
  const idx = new Set<number>();
  for (const b of bones) {
    if (!b) continue;
    const i = mesh.skeleton.bones.indexOf(b);
    if (i >= 0) idx.add(i);
  }
  const g = mesh.geometry;
  const si = g.attributes.skinIndex;
  const sw = g.attributes.skinWeight;
  const out = new Float32Array(si.count);
  for (let i = 0; i < si.count; i++) {
    let s = 0;
    for (let k = 0; k < 4; k++) if (idx.has(si.getComponent(i, k))) s += sw.getComponent(i, k);
    out[i] = Math.min(1, s);
  }
  return out;
}

/**
 * Rotates `bone` so the segment from it to `child` points along `dirWorld` (world space),
 * using the shortest rotation. Parents must already be posed.
 */
export function aimBone(bone: Object3D, child: Object3D, dirWorld: Vector3) {
  bone.updateWorldMatrix(true, true);
  bone.getWorldPosition(_a);
  child.getWorldPosition(_b);
  const cur = _b.sub(_a).normalize();
  const want = _a.copy(dirWorld).normalize();
  _q.setFromUnitVectors(cur, want); // world-space delta
  const parentQ = bone.parent ? bone.parent.getWorldQuaternion(_q2) : _q2.identity();
  // local' = parent⁻¹ · delta · parent · local
  const pInv = parentQ.clone().invert();
  bone.quaternion.premultiply(pInv.multiply(_q).multiply(parentQ));
  bone.updateWorldMatrix(false, true);
}

/** A model-space axis expressed in the frame of `node`'s parent (for rotating `node` about it). */
export function axisInParent(node: Object3D, space: Object3D, axis: Vector3): Vector3 {
  space.updateWorldMatrix(true, true);
  const pq = node.parent ? node.parent.getWorldQuaternion(new Quaternion()) : new Quaternion();
  const sq = space.getWorldQuaternion(new Quaternion());
  // axis in world = sq·axis; then into parent frame
  return axis.clone().applyQuaternion(sq).applyQuaternion(pq.invert()).normalize();
}

/** Disposes geometries and materials of every mesh under `root`. */
export function disposeTree(root: Object3D) {
  root.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    m.geometry.dispose();
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    mats.forEach((x) => x.dispose());
  });
}
