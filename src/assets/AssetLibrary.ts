import type { WebGLRenderer } from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MODELS, type ModelKey } from './manifest';

export type ProgressFn = (fraction: number, label: string) => void;

const BASE = import.meta.env.BASE_URL;

/**
 * Loads every model in the manifest in parallel. Files that fail are logged and come back as null,
 * so each system can fall back to its procedural version instead of the whole game failing.
 * Compressed exports (Draco, meshopt, KTX2) are supported, using the decoders copied to public/decoders by `npm install`.
 */
export class AssetLibrary {
  private readonly models = new Map<ModelKey, GLTF | null>();

  private constructor() {}

  static async load(renderer: WebGLRenderer, onProgress: ProgressFn, onCamel: (model: GLTF | null) => Promise<void>): Promise<AssetLibrary> {
    const lib = new AssetLibrary();
    const loader = new GLTFLoader()
      .setDRACOLoader(new DRACOLoader().setDecoderPath(BASE + 'decoders/draco/'))
      .setKTX2Loader(new KTX2Loader().setTranscoderPath(BASE + 'decoders/basis/').detectSupport(renderer))
      .setMeshoptDecoder(MeshoptDecoder);

    const keys = Object.keys(MODELS) as ModelKey[];
    const loaded = new Map<ModelKey, number>();
    const totals = new Map<ModelKey, number>(keys.map((k) => [k, MODELS[k].bytes]));
    let label = MODELS[keys[0]].label;
    const report = () => {
      let a = 0;
      let b = 0;
      for (const k of keys) {
        a += Math.min(loaded.get(k) ?? 0, totals.get(k)!);
        b += totals.get(k)!;
      }
      onProgress(b > 0 ? a / b : 1, label);
    };

    await Promise.all(
      keys.map(async (key) => {
        const entry = MODELS[key];
        try {
          const gltf = await loader.loadAsync(entry.url, (e) => {
            if (e.total > 0) totals.set(key, e.total);
            loaded.set(key, e.loaded);
            label = entry.label;
            report();
          });
          lib.models.set(key, gltf);
        } catch (err) {
          console.warn(`[assets] could not load ${entry.url} — falling back to procedural ${entry.label.toLowerCase()}`, err);
          lib.models.set(key, null);
        }
        if (key === 'camel') await onCamel(lib.get(key));
        loaded.set(key, totals.get(key)!);
        report();
      }),
    );
    return lib;
  }

  /** The loaded glTF, or null if the file was missing or broken. */
  get(key: ModelKey): GLTF | null {
    return this.models.get(key) ?? null;
  }
}
