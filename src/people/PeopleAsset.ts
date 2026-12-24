import { Box3, BufferAttribute, type BufferGeometry, DoubleSide, Group, MeshStandardMaterial, Object3D, Vector3, type Texture } from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { SimplifyModifier } from 'three/addons/modifiers/SimplifyModifier.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { prebaked } from '../assets/generatedCache';
import { MODELS, type ModelKey } from '../assets/manifest';
import { plainShape, shapeOf } from '../assets/plainShape';
import { aimBone, bakePose, boneInfluence, findNode, findSkinnedMesh } from '../assets/skinning';
import { finish, finishes } from '../util/painted';
import { white } from '../world/surfaceFx';

/** Bodies are posed with target directions (model space, character faces +Z, its left is +X). */
export type Dir = [number, number, number];
export type Pose = Partial<Record<Limb, Dir>>;
export type Limb = 'lArm' | 'lFore' | 'rArm' | 'rFore' | 'lThigh' | 'lShin' | 'rThigh' | 'rShin' | 'spine';

/** Mixamo joints (three strips the colon: "mixamorig:LeftArm" → "mixamorigLeftArm"). */
const LIMBS: Record<Limb, [RegExp, RegExp]> = {
  lArm: [/LeftArm$/, /LeftForeArm$/],
  lFore: [/LeftForeArm$/, /LeftHand$/],
  rArm: [/RightArm$/, /RightForeArm$/],
  rFore: [/RightForeArm$/, /RightHand$/],
  lThigh: [/LeftUpLeg$/, /LeftLeg$/],
  lShin: [/LeftLeg$/, /LeftFoot$/],
  rThigh: [/RightUpLeg$/, /RightLeg$/],
  rShin: [/RightLeg$/, /RightFoot$/],
  spine: [/Spine$/, /Neck$/],
};
const ORDER: Limb[] = ['spine', 'lThigh', 'lShin', 'rThigh', 'rShin', 'lArm', 'lFore', 'rArm', 'rFore'];

/** Left-side directions; the right side is mirrored. */
const ARMS = {
  relaxed: { arm: [0.16, -1, 0.02], fore: [0.06, -1, 0.2] },
  front: { arm: [0.26, -0.72, 0.5], fore: [-0.32, 0.5, 0.8] }, // hands up in front, apart
  clap: { arm: [0.2, -0.7, 0.55], fore: [-0.78, 0.4, 0.5] }, // hands together at the chest
  cheer: { arm: [0.5, 0.86, 0.12], fore: [0.18, 1, 0.12] }, // both arms up
  knees: { arm: [0.12, -0.9, 0.35], fore: [0.02, -0.35, 1] }, // seated, hands on thighs
  rail: { arm: [0.3, -0.45, 0.75], fore: [-0.05, -0.05, 1] }, // holding a roll bar in front
} satisfies Record<string, { arm: Dir; fore: Dir }>;
const SIT_LEGS: Pose = { lThigh: [0.12, -0.04, 1], lShin: [0.03, -1, 0.06], rThigh: [-0.12, -0.04, 1], rShin: [-0.03, -1, 0.06] };

const arms = (k: keyof typeof ARMS): Pose => {
  const a = ARMS[k];
  return { lArm: a.arm, lFore: a.fore, rArm: [-a.arm[0], a.arm[1], a.arm[2]], rFore: [-a.fore[0], a.fore[1], a.fore[2]] };
};

export type Family = 'stand' | 'sit' | 'ride';
/** Base pose, then three blend targets the vertex shader mixes in: hands-front, cheer, clap. */
const FAMILIES: Record<Family, Pose[]> = {
  stand: [arms('relaxed'), arms('front'), arms('cheer'), arms('clap')],
  sit: [{ ...SIT_LEGS, ...arms('knees') }, { ...SIT_LEGS, ...arms('front') }, { ...SIT_LEGS, ...arms('cheer') }, { ...SIT_LEGS, ...arms('clap') }],
  ride: [arms('rail'), arms('front'), arms('cheer'), arms('clap')],
};

/** Triangle budget per LOD as a fraction of the original. */
export const LOD_RATIOS = [1, 0.36, 0.1];

export interface PersonLods {
  /** LOD 0..2 geometries with position/normal/uv, aD1..aD3 (pose deltas) and aMask (body, head). */
  lods: BufferGeometry[];
  /** Neck pivot (model space) the head turns around. */
  pivot: Vector3;
  /** Lift so the bottom of the pose sits on y = 0 (sitting: the seat contact). */
  lift: number;
}

export interface PersonAsset {
  name: string;
  height: number;
  map: Texture | null;
  normalMap: Texture | null;
  roughnessMap: Texture | null;
  families: Record<Family, PersonLods>;
  /** Normalised, skinned template for the few animated performers (rest pose, faces +Z, feet at 0). */
  template: Group;
}

/**
 * Bakes a rigged person GLB into posed, instancing-ready geometry: per pose family a base pose plus
 * three arm-pose deltas, at three levels of detail. `simple`: no relief or gloss pictures, for slow phones.
 */
export async function preparePerson(gltf: GLTF, name: string, height: number, simple = false): Promise<PersonAsset | null> {
  const src = findSkinnedMesh(gltf.scene);
  if (!src) return null;
  const template = new Group();
  const fit = new Group();
  fit.add(gltf.scene);
  template.add(fit);
  template.updateMatrixWorld(true);
  const facts = [3, MODELS[name as ModelKey]?.bytes, name, height, src.geometry.attributes.position.count];
  const fitted = await prebaked('people/fit-' + name, JSON.stringify(facts), async () => {
    const box = new Box3().setFromObject(template, true);
    fit.scale.setScalar(height / Math.max(1e-6, box.max.y - box.min.y));
    template.updateMatrixWorld(true);
    box.setFromObject(template, true);
    const c = box.getCenter(new Vector3());
    return { scale: fit.scale.x, position: [-c.x, -box.min.y, -c.z] };
  });
  fit.scale.setScalar(fitted.scale);
  fit.position.fromArray(fitted.position);
  template.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    o.castShadow = o.receiveShadow = true;
    o.frustumCulled = false;
  });

  const mat = src.material as MeshStandardMaterial;
  const simplifier = new SimplifyModifier();
  const families = {} as Record<Family, PersonLods>;

  for (const fam of Object.keys(FAMILIES) as Family[]) {
    const version = JSON.stringify([facts, FAMILIES[fam], LOD_RATIOS]);
    const data = await prebaked('people/' + name + '-' + fam, version, () => bakeFamily(template, height, fam, simplifier));
    families[fam] = {
      pivot: new Vector3().fromArray(data.pivot),
      lift: data.lift,
      lods: data.lods.map((lod) => {
        const g = shapeOf(lod);
        g.computeBoundingSphere();
        return g;
      }),
    };
  }

  // the dancers then share the shader of what the camels wear (see camel/gear)
  if (simple) {
    src.material = finishes(new MeshStandardMaterial({ map: mat.map, vertexColors: true, roughness: 1, side: DoubleSide }));
    finish(white(src.geometry), [0.9, 0, 0]);
  }
  return {
    name,
    height,
    map: mat.map,
    normalMap: simple ? null : mat.normalMap,
    roughnessMap: simple ? null : mat.roughnessMap,
    families,
    template,
  };
}

// Cache only packed vertex data. The skeleton, materials and live instances stay per scene.
async function bakeFamily(template: Group, height: number, fam: Family, simplifier: SimplifyModifier) {
  const geos: BufferGeometry[] = [];
  let pivot = new Vector3();
  let mask: Float32Array | null = null;
  for (const pose of FAMILIES[fam]) {
    const rig = cloneSkinned(template) as Group;
    rig.updateMatrixWorld(true);
    const mesh = findSkinnedMesh(rig)!;
    applyPose(rig, pose);
    geos.push(bakePose(mesh, rig));
    if (!mask) {
      const head = boneInfluence(mesh, [findNode(rig, /Head$/), findNode(rig, /HeadTop_End$/)]);
      const neck = boneInfluence(mesh, [findNode(rig, /Neck$/)]);
      const chest = boneInfluence(mesh, [findNode(rig, /Spine2$/)]);
      mask = new Float32Array(head.length * 2);
      for (let i = 0; i < head.length; i++) {
        mask[i * 2] = 1 - Math.min(1, head[i] + neck[i]); // where the clothing tint may apply
        mask[i * 2 + 1] = Math.min(1, head[i] + 0.65 * neck[i] + 0.2 * chest[i]); // follows the head turn
      }
      const nk = findNode(rig, /Neck$/);
      if (nk) pivot = nk.getWorldPosition(new Vector3());
    }
  }
  const [base, ...targets] = geos;
  const bp = base.attributes.position;
  targets.forEach((t, k) => {
    const tp = t.attributes.position;
    const d = new Float32Array(bp.count * 3);
    for (let i = 0; i < bp.count; i++) {
      d[i * 3] = tp.getX(i) - bp.getX(i);
      d[i * 3 + 1] = tp.getY(i) - bp.getY(i);
      d[i * 3 + 2] = tp.getZ(i) - bp.getZ(i);
    }
    base.setAttribute(`aD${k + 1}`, new BufferAttribute(d, 3));
    t.dispose();
  });
  base.setAttribute('aMask', new BufferAttribute(mask!, 2));

  // seat contact: lowest point of the pose (sitting: under the thighs, ignoring the hanging feet)
  let lift = 0;
  if (fam === 'sit') {
    let minY = Infinity;
    for (let i = 0; i < bp.count; i++) if (bp.getZ(i) < 0.05 && bp.getY(i) > height * 0.15) minY = Math.min(minY, bp.getY(i));
    lift = -minY;
  } else {
    let minY = Infinity;
    for (let i = 0; i < bp.count; i++) minY = Math.min(minY, bp.getY(i));
    lift = -minY;
  }

  const lods = [base];
  for (const r of LOD_RATIOS.slice(1)) {
    const g = await simplifier.modify(base, Math.floor(base.attributes.position.count * (1 - r)));
    g.computeBoundingSphere();
    lods.push(g);
  }
  return {
    pivot: pivot.toArray(),
    lift,
    lods: lods.map(plainShape),
  };
}

/** Aims the rig's limbs along the given model-space directions (character faces +Z, its left is +X). */
export function applyPose(rig: Object3D, pose: Pose) {
  for (const limb of ORDER) {
    const dir = pose[limb];
    if (!dir) continue;
    const [a, b] = LIMBS[limb];
    const bone = findNode(rig, a);
    const child = findNode(rig, b);
    if (bone && child) aimBone(bone, child, new Vector3(...dir));
  }
}

/** Poses a skinned clone for the animated performers (same directions as the baked poses). */
export function posePerformer(rig: Object3D, armsKey: keyof typeof ARMS) {
  applyPose(rig, arms(armsKey));
}

export { ARMS };
