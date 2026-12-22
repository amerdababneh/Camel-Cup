import bakedUrl from '../../assets/generated/models.bin?url';
import { unpack } from './pack';

/** Best-effort storage. A blocked database or full disk must never prevent a race. */
let opening: Promise<IDBDatabase> | undefined;
function database() {
  return opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('hajin-generated', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('assets');
    request.onerror = request.onblocked = () => reject(new Error('Cache unavailable'));
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

interface Made {
  version: string;
  value: unknown;
}

let baked: Promise<Record<string, Made | undefined>> | undefined;
/** Everything tools/bake-models.cjs prepared ahead of time, by key. */
function bakedModels() {
  return baked ??= fetch(bakedUrl)
    .then(r => {
      if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
      return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    })
    .then(b => unpack(b) as Record<string, Made>)
    .catch((error): Record<string, undefined> => {
      console.warn('Preparing the models on this device', error);
      return {};
    });
}

let record: Record<string, Made> | undefined;
/** For the baking tool: make everything afresh from now on, and keep it in the object returned. */
export const recordGenerated = () => (record = {});

/** A value the build brought ready-made; prepared on this device (and kept, see `cached`) when that one is out of date. */
export async function prebaked<T>(key: string, version: string, generate: () => Promise<T>): Promise<T> {
  if (record) {
    const value = await generate();
    record[key] = { version, value };
    return value;
  }
  const made = (await bakedModels())[key];
  return made?.version === version ? (made.value as T) : cached(key, version, generate);
}

export async function cached<T>(key: string, version: string, generate: () => Promise<T>): Promise<T> {
  const read = async () => {
    const db = await database();
    return new Promise<T | undefined>((resolve, reject) => {
      const req = db.transaction('assets').objectStore('assets').get(key);
      req.onsuccess = () => resolve(req.result?.version === version ? req.result.value : undefined);
      req.onerror = () => reject(req.error);
    });
  };
  const hit = await Promise.race([
    read().catch(() => undefined),
    new Promise<undefined>(resolve => setTimeout(resolve, 1200)),
  ]);
  if (hit !== undefined) return hit;
  const value = await generate();
  // One slot per asset, replacing obsolete versions. Don't wait for disk writes.
  void database().then(db => {
    db.transaction('assets', 'readwrite').objectStore('assets').put({ version, value }, key);
  }).catch(() => {});
  return value;
}
