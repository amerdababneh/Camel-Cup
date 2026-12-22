import { cached } from '../assets/generatedCache';
import { version } from '../../assets/surfaces/version.json';
import { jobs, surfaceVersion, type Generated, type Surfaces } from './surfaces';

function prepare<K extends keyof Generated>(key: K) {
  return cached<Generated[K]>(key, surfaceVersion, async () => {
    let worker: Worker | undefined;
    try {
      worker = new Worker(new URL('./surfaces.worker.ts', import.meta.url), { type: 'module' });
      const task = worker;
      return await new Promise<Generated[K]>((resolve, reject) => {
        task.onmessage = e => resolve(e.data);
        task.onerror = task.onmessageerror = reject;
        task.postMessage(key);
      });
    } catch (error) {
      console.warn('Generating surfaces locally', key, error);
      return jobs[key]() as Generated[K];
    } finally {
      worker?.terminate();
    }
  });
}

// The baked files are lossless and receive content-hashed URLs in production.
const tiles = import.meta.glob<string>('../../assets/surfaces/*.webp', { eager: true, query: '?url', import: 'default' });

// Safari before 17 can't turn a bitmap the right way up (the same check as three's GLTFLoader)
const oldSafari = Number(/^((?!chrome|android).)*safari/i.test(navigator.userAgent) && navigator.userAgent.match(/Version\/(\d+)/)?.[1]) || Infinity;
const bitmaps = typeof createImageBitmap === 'function' && oldSafari >= 17;

/** A tile ready to upload: decoded and turned the right way up off the main thread, where a big one takes a phone half a second. */
async function tile(name: string, size: number): Promise<ImageBitmap | HTMLImageElement> {
  const src = tiles['../../assets/surfaces/' + name + '.webp'];
  let image: ImageBitmap | HTMLImageElement;
  if (bitmaps) {
    const file = await fetch(src);
    if (!file.ok) throw new Error(`HTTP ${file.status}`);
    image = await createImageBitmap(await file.blob(), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  } else {
    image = new Image();
    image.src = src;
    await image.decode();
  }
  if (image.width !== size || image.height !== size) throw new Error('Unexpected tile dimensions');
  return image;
}

async function loadTiles<K extends Exclude<keyof Generated, 'terrain' | 'rocks'>>(key: K, load: () => Promise<Surfaces[K]>): Promise<Surfaces[K]> {
  // On slower links, generating locally can finish before 5 MB of tiles would arrive.
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } };
  const limited = connection?.saveData || (connection?.effectiveType && connection.effectiveType !== '4g');
  if (!limited && version === surfaceVersion) {
    try {
      return await load();
    } catch (error) {
      console.warn('Falling back to generated textures', key, error);
    }
  }
  return prepare(key);
}

export async function prepareSurfaces(): Promise<Surfaces> {
  const [terrain, rocks, track, landscape, asphalt] = await Promise.all([
    prepare('terrain'),
    prepare('rocks'),
    loadTiles('track', async () => {
      const [map, normalMap] = await Promise.all([tile('track', 1024), tile('relief', 1024)]);
      return { map, normalMap };
    }),
    loadTiles('landscape', async () => {
      const [sand, sandNormal, berm] = await Promise.all([tile('sand', 512), tile('sandNormal', 512), tile('berm', 512)]);
      return { sand, sandNormal, berm };
    }),
    loadTiles('asphalt', async () => {
      const [grain, left, right] = await Promise.all([tile('grain', 512), tile('left', 1024), tile('right', 1024)]);
      return { grain, roads: [left, right] };
    }),
  ]);
  return { terrain, rocks, track, landscape, asphalt };
}
