/** The browser half of tools/bake-models.cjs: prepare the models the way the game does and pack what comes out, a file per group. */
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import type { BufferGeometry } from 'three';
import { AssetLibrary } from '../src/assets/AssetLibrary';
import { recordGenerated } from '../src/assets/generatedCache';
import { PEOPLE } from '../src/assets/manifest';
import { pack } from '../src/assets/pack';
import { plainShape } from '../src/assets/plainShape';
import { prepareCamel } from '../src/camel/CamelAsset';
import { CAR_VERSION, makeCars, prepareCars } from '../src/cars/prepareCars';
import { preparePerson } from '../src/people/PeopleAsset';
import { prepareLand } from '../src/world/prepareSurfaces';

export async function bakeModels(): Promise<Record<string, Uint8Array>> {
  const made = recordGenerated();
  const lib = new AssetLibrary();
  await prepareCamel((await lib.open('camel'))!);
  for (const [key, height] of PEOPLE) await preparePerson((await lib.open(key))!, key, height);
  await prepareLand(false);
  await prepareLand(true);
  await prepareCars(false);
  await MeshoptSimplifier.ready;
  made['cars-low/shapes'] = { version: CAR_VERSION, value: makeCars((geo) => plainShape(fewer(geo, 0.4))) };
  const groups: Record<string, Record<string, unknown>> = {};
  for (const [key, value] of Object.entries(made)) (groups[key.split('/')[0]] ??= {})[key] = value;
  return Object.fromEntries(Object.entries(groups).map(([group, values]) => [group, pack(values)]));
}

/** The same shape in about `share` of its triangles, as far as that doesn't show: colours and creases stay where they are. */
function fewer(geo: BufferGeometry, share: number): BufferGeometry {
  const { position, normal, color, aRM } = geo.attributes;
  const n = position.count;
  const extra = new Float32Array(n * 9);
  for (let i = 0; i < n; i++) {
    for (const [k, a] of [normal, color, aRM].entries()) extra.set([a.getX(i), a.getY(i), a.getZ(i)], i * 9 + k * 3);
  }
  const all = Uint32Array.from(geo.index!.array);
  const target = Math.floor((all.length * share) / 3) * 3;
  const weights = [0.3, 0.3, 0.3, 1, 1, 1, 0.5, 0.5, 0.5];
  const [index] = MeshoptSimplifier.simplifyWithAttributes(all, position.array as Float32Array, 3, extra, 9, weights, null, target, 0.02, []);
  // keep only the corners still in use
  const [remap, used] = MeshoptSimplifier.compactMesh(index);
  const out = geo.clone();
  for (const [name, a] of Object.entries(geo.attributes)) {
    const kept = new Float32Array(used * a.itemSize);
    for (let i = 0; i < n; i++) if (remap[i] !== 0xffffffff) for (let c = 0; c < a.itemSize; c++) kept[remap[i] * a.itemSize + c] = a.getComponent(i, c);
    out.setAttribute(name, new (a.constructor as typeof import('three').BufferAttribute)(kept, a.itemSize));
  }
  out.setIndex(Array.from(index));
  console.info(`car part: ${all.length / 3} -> ${index.length / 3} triangles, ${n} -> ${used} corners`);
  return out;
}
