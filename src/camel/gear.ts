import {
  Bone,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Matrix4,
  MeshStandardMaterial,
  Object3D,
  Skeleton,
  SkinnedMesh,
  type Texture,
  type Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { finishes, paint } from '../util/painted';
import type { CamelAsset } from './CamelAsset';
import { blanketTexture, buildHalter, buildJockey, CLOTH_U, PLAIN_UV } from './tack';
import type { CamelLook } from './types';

interface Gear {
  geometry: BufferGeometry;
  /** Where the whip turns. */
  pivot: Vector3;
  map: Texture;
  material: MeshStandardMaterial;
  users: number;
}

/** A camel stands in the line-up and in the race: both copies wear the same gear. */
const wardrobe = new Map<CamelLook, Gear>();

/**
 * Everything a camel wears, as one mesh: the saddle blanket bends with the body; the robot jockey, the halter and the
 * whip each follow a single bone. One draw call instead of two dozen. Returns the whip's bone (rotate it about X).
 */
export function dress(asset: CamelAsset, look: CamelLook, coat: SkinnedMesh, bones: Map<string, Bone>): { whip: Object3D; dispose(): void } {
  const seat = bones.get(asset.jockey.bone)!;
  // the whip turns about its own bone, on a mount where the jockey sits
  const mount = new Object3D();
  asset.jockey.local.decompose(mount.position, mount.quaternion, mount.scale);
  const whip = new Bone();
  mount.add(whip);
  seat.add(mount);
  const { bones: own, boneInverses } = coat.skeleton;
  const skeleton = new Skeleton([...own, whip], [...boneInverses, new Matrix4()]);
  coat.bind(skeleton, coat.bindMatrix);

  let gear = wardrobe.get(look);
  if (!gear) wardrobe.set(look, (gear = make(asset, look, skeleton)));
  gear.users++;
  whip.position.copy(gear.pivot);

  const mesh = new SkinnedMesh(gear.geometry, gear.material);
  mesh.position.copy(coat.position);
  mesh.quaternion.copy(coat.quaternion);
  mesh.scale.copy(coat.scale);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.renderOrder = 1; // after the coat, so the bias decides ties
  coat.parent!.add(mesh);
  mesh.bind(skeleton, coat.bindMatrix);
  return {
    whip,
    dispose() {
      if (--gear.users) return;
      wardrobe.delete(look);
      // only the colours are its own: the shape goes on being worn
      for (const name in gear.geometry.attributes) if (name !== 'color') gear.geometry.deleteAttribute(name);
      gear.geometry.setIndex(null).dispose();
      gear.map.dispose();
      gear.material.dispose();
    },
  };
}

function make(asset: CamelAsset, look: CamelLook, skeleton: Skeleton): Gear {
  const { shape, pivot, cloth, accent } = (pattern ??= cut(asset, skeleton));
  const geometry = new BufferGeometry().setIndex(shape.index);
  for (const [name, a] of Object.entries(shape.attributes)) geometry.setAttribute(name, a);
  const color = shape.attributes.color.clone();
  for (const [corners, tint] of [[cloth, look.cloth], [accent, look.accent]] as const) {
    const { r, g, b } = new Color(tint);
    for (const i of corners) color.setXYZ(i, r, g, b);
  }
  geometry.setAttribute('color', color);
  const map = blanketTexture(look.number, look.cloth, look.accent, asset.seatU);
  // the blanket hugs the coat within a few millimetres: a depth bias keeps the coat from poking through it
  const material = finishes(new MeshStandardMaterial({
    map, vertexColors: true, roughness: 1, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  }));
  return { geometry, pivot, map, material, users: 0 };
}

/** What a camel wears, before it is coloured: every camel's has the same shape. */
interface Pattern {
  shape: BufferGeometry;
  pivot: Vector3;
  /** The corners in the owner's colours. */
  cloth: number[];
  accent: number[];
}
let pattern: Pattern | undefined;

function cut(asset: CamelAsset, skeleton: Skeleton): Pattern {
  const { bones, boneInverses } = skeleton;
  const find = (name: string) => bones.findIndex((b) => b.name === name);
  /** Rigid part: `at` puts it in the bone's frame; stored where the skeleton's rest pose brings it back there. */
  const follow = (geo: BufferGeometry, bone: number, at: Matrix4) => {
    const n = geo.attributes.position.count;
    geo.applyMatrix4(boneInverses[bone].clone().invert().multiply(at));
    const index = new Uint16Array(n * 4);
    const weight = new Float32Array(n * 4);
    const uv = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      index[i * 4] = bone;
      weight[i * 4] = 1;
      uv.set(PLAIN_UV, i * 2);
    }
    geo.setAttribute('uv', new BufferAttribute(uv, 2));
    geo.setAttribute('skinIndex', new BufferAttribute(index, 4));
    geo.setAttribute('skinWeight', new BufferAttribute(weight, 4));
    return geo;
  };
  const cloth = paint(asset.blanket, new Matrix4(), new Color(1, 1, 1), [0.6, 0, 0]);
  const uv = asset.blanket.attributes.uv.clone();
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * CLOTH_U);
  cloth.setAttribute('uv', uv);
  cloth.setAttribute('skinIndex', asset.blanket.attributes.skinIndex);
  cloth.setAttribute('skinWeight', asset.blanket.attributes.skinWeight);

  // two colours nothing else has stand for the owner's
  const [silk, trim] = ['#010203', '#030201'];
  const jockey = buildJockey(silk, trim);
  const h = asset.halter;
  const shape = mergeGeometries([
    cloth,
    follow(jockey.body, find(asset.jockey.bone), asset.jockey.local),
    follow(jockey.whip, bones.length - 1, new Matrix4()),
    follow(buildHalter(trim, h.nose, h.noseR, h.crown, h.crownR), find(h.bone), h.boneInv),
  ])!;
  const { array } = shape.attributes.color;
  const wearing = (color: string) => {
    const own = new Float32Array(new Color(color).toArray());
    return Array.from({ length: array.length / 3 }, (_, i) => i).filter((i) => own.every((v, c) => array[i * 3 + c] === v));
  };
  return { shape, pivot: jockey.pivot, cloth: wearing(silk), accent: wearing(trim) };
}
