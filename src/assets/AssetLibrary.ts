import { BufferAttribute, type Mesh, type Object3D } from 'three';
import { GLTFLoader, type GLTF, type GLTFLoaderPlugin, type GLTFParser } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { fetchFile } from '../util/fetchFile';
import { MODELS, type ModelKey } from './manifest';

/** The files pack vertices in 16 and 8 bits; the code that fits, poses and merges the models works on plain floats. */
function floats(root: Object3D) {
  const made = new Map<unknown, BufferAttribute>();
  root.traverse((o) => {
    const geo = (o as Mesh).geometry;
    if (!geo) return;
    for (const name of ['position', 'normal', 'uv']) {
      const a = geo.attributes[name];
      if (!a || a.array instanceof Float32Array) continue;
      let f = made.get(a);
      if (!f) {
        f = new BufferAttribute(new Float32Array(a.count * a.itemSize), a.itemSize);
        for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) f.setComponent(i, k, a.getComponent(i, k));
        made.set(a, f);
      }
      geo.setAttribute(name, f);
    }
  });
}

/** Leaves a model's relief and gloss pictures packed: Low draws only the colours, so there is no need to decode the rest. */
function coloursOnly(parser: GLTFParser): GLTFLoaderPlugin {
  return {
    name: 'colours-only',
    beforeRoot() {
      for (const m of parser.json.materials ?? []) {
        delete m.normalTexture;
        delete m.occlusionTexture;
        delete m.pbrMetallicRoughness?.metallicRoughnessTexture;
      }
      return null;
    },
  };
}

/**
 * Opens the models of the manifest, as tools/shrink-models.mjs packs them. One that fails is logged and comes back as
 * null, so each system can fall back to its procedural version instead of the whole game failing.
 */
export class AssetLibrary {
  private readonly loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

  /** `simple`: colours only. */
  constructor(simple = false) {
    if (simple) this.loader.register(coloursOnly);
  }

  async open(key: ModelKey): Promise<GLTF | null> {
    const { url, label } = MODELS[key];
    try {
      const gltf = await this.loader.parseAsync(await (await fetchFile(url)).arrayBuffer(), '');
      floats(gltf.scene);
      return gltf;
    } catch (err) {
      console.warn(`[assets] could not load ${url} — falling back to procedural ${label.toLowerCase()}`, err);
      return null;
    }
  }
}
