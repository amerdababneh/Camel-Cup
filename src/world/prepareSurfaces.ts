import { cached, fetchPrepared, prebaked } from '../assets/generatedCache';
import { version } from '../../assets/surfaces/version.json';
import { fetchAhead, fetchFile } from '../util/fetchFile';
import { jobs, landVersion, surfaceVersion, type Generated, type Ground, type Picture, type PictureName, type Surfaces } from './surfaces';

/** What the build didn't bring, made on this device: off the main thread. */
async function generate<K extends keyof Generated>(key: K): Promise<Generated[K]> {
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
}

/** The shapes of the ground, the far ranges and the rocks. `simple`: coarser, for slow phones. */
export function prepareLand(simple: boolean) {
  const job = simple ? 'land-low' : 'land';
  return prebaked(`${job}/shapes`, landVersion, () => generate(job));
}

const preparing = new Map<string, Promise<unknown>>();
/** The pictures one job makes together, made once. */
function prepare<K extends keyof Generated>(key: K): Promise<Generated[K]> {
  let making = preparing.get(key) as Promise<Generated[K]> | undefined;
  if (!making) preparing.set(key, (making = cached(key, surfaceVersion, () => generate(key))));
  return making;
}

// Painted by tools/bake-surfaces.cjs, the ground's colours also at half the size (`-low`).
const tiles = import.meta.glob<string>('../../assets/surfaces/*.webp', { eager: true, query: '?url', import: 'default' });
const fileOf = (name: PictureName, half: boolean) => tiles[`../../assets/surfaces/${name}${half ? '-low' : ''}.webp`];

// On slower links, painting the full-size pictures here can finish before their 3 MB would arrive.
const { connection } = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } };
const limited = !!connection && (connection.saveData || (connection.effectiveType ?? '4g') !== '4g');
const useFiles = (half: boolean) => version === surfaceVersion && (half || !limited);

// Safari before 17 can't turn a bitmap the right way up (the same check as three's GLTFLoader)
const oldSafari = Number(/^((?!chrome|android).)*safari/i.test(navigator.userAgent) && navigator.userAgent.match(/Version\/(\d+)/)?.[1]) || Infinity;
const bitmaps = typeof createImageBitmap === 'function' && oldSafari >= 17;

/** Each picture: its size, and how to make it on this device when its file can't be used. */
const PICTURES: Record<PictureName, [size: number, make: () => Promise<Picture>]> = {
  track: [1024, async () => (await prepare('track')).map],
  relief: [1024, async () => (await prepare('track')).normalMap],
  sand: [512, async () => (await prepare('landscape')).sand],
  sandNormal: [512, async () => (await prepare('landscape')).sandNormal],
  berm: [512, async () => (await prepare('landscape')).berm],
  grain: [512, async () => (await prepare('asphalt')).grain],
  left: [1024, async () => (await prepare('asphalt')).roads[0]],
  right: [1024, async () => (await prepare('asphalt')).roads[1]],
};

/** A picture ready to upload: decoded and turned the right way up off the main thread, where a big one takes a phone half a second. */
async function open(src: string, size: number): Promise<Picture> {
  let image: ImageBitmap | HTMLImageElement;
  if (bitmaps) {
    image = await createImageBitmap(await fetchFile(src), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  } else {
    image = new Image();
    image.src = src;
    await image.decode();
  }
  if (image.width !== size || image.height !== size) throw new Error('Unexpected tile dimensions');
  return image;
}

/** `half`: at half the size, a quarter of the graphics memory. */
async function picture(name: PictureName, half = false): Promise<Picture> {
  const [size, make] = PICTURES[name];
  if (useFiles(half)) {
    try {
      return await open(fileOf(name, half), half ? size / 2 : size);
    } catch (error) {
      console.warn('Falling back to a generated texture', name, error);
    }
  }
  return make();
}

const GROUND = ['track', 'sand', 'berm', 'left', 'right'] as const;
const RELIEF = ['relief', 'sandNormal', 'grain'] as const;

/** Starts the downloads of what `prepareSurfaces` (and `prepareRelief`) will open. */
export function fetchSurfaces(simple: boolean, relief: boolean): Promise<Blob>[] {
  const pictures = useFiles(simple) ? [...GROUND, ...(relief ? RELIEF : [])] : [];
  return [fetchPrepared(simple ? 'land-low' : 'land'), ...(bitmaps ? pictures : []).map((name) => fetchAhead(fileOf(name, simple)))];
}

/** The ground's pictures. `half`: at half the size, for slow phones. */
export async function prepareGround(half: boolean): Promise<Ground> {
  const [track, sand, berm, left, right] = await Promise.all(GROUND.map((name) => picture(name, half)));
  return { track, sand, berm, left, right };
}

/** `simple`: smaller pictures and coarser shapes, for slow phones. */
export async function prepareSurfaces(simple: boolean): Promise<Surfaces> {
  const [land, ground] = await Promise.all([prepareLand(simple), prepareGround(simple)]);
  return { land, ...ground };
}

/** The ground's relief: fetched when a quality first shows it. */
let relief: Promise<Record<'track' | 'sand' | 'grain', Picture>> | undefined;
export const prepareRelief = () => relief ??= Promise.all(RELIEF.map((name) => picture(name)))
  .then(([track, sand, grain]) => ({ track, sand, grain }));
