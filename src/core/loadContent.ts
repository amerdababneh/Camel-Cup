import type { Object3D } from 'three';
import { lang, tr } from '../i18n/locale';
import { AssetLibrary } from '../assets/AssetLibrary';
import { fetchPrepared } from '../assets/generatedCache';
import { MODELS, PEOPLE, type ModelKey } from '../assets/manifest';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { prepareCamel } from '../camel/CamelAsset';
import { GltfCamel } from '../camel/GltfCamel';
import { ProceduralCamel } from '../camel/ProceduralCamel';
import type { CamelLook, CamelView } from '../camel/types';
import { CarFleet } from '../cars/CarFleet';
import { prepareCars } from '../cars/prepareCars';
import { CARS } from '../config';
import { preparePerson, type PersonAsset } from '../people/PeopleAsset';
import { QUALITY, type Quality } from '../settings';
import type { Environment } from '../world/environment';
import { fetchAhead } from '../util/fetchFile';
import { fetchSurfaces, prepareRelief, prepareSurfaces } from '../world/prepareSurfaces';
import { buildWorld, type World } from '../world/World';

export type ProgressFn = (fraction: number, label: string) => void;

type CamelFactory = (look: CamelLook) => CamelView;

export interface Content {
  world: World;
  fleet: CarFleet;
}

export interface LoadOptions {
  env: Environment;
  quality: Quality;
  /** A rider's phone, which leaves out the dancers at the finish: it shows the race from the track, and the time to load it matters more. */
  phone: boolean;
  progress: ProgressFn;
  /** Awaited between the heavy steps. */
  pause(): Promise<void>;
  /** The camel is ready to be shown, well before everything else. */
  onLineup(makeCamel: CamelFactory): Promise<void>;
  /** The camels stand and every file has arrived: the network is free for the sounds. */
  onFetched(): void;
  /** A part of the world is built: its shaders can start compiling while the next one is made. */
  onBuilt(part: Object3D): void;
}

/** Load the models, prepare them and build the venue and the cars. */
export async function loadContent({ env, quality, phone, progress, pause, onLineup, onFetched, onBuilt }: LoadOptions): Promise<Content> {
  const simple = quality === 'low';
  const lib = new AssetLibrary(simple);
  const keys = (Object.keys(MODELS) as ModelKey[]).filter((k) => !phone || k !== 'rifle');
  const total = keys.reduce((n, k) => n + MODELS[k].bytes, 0);
  const models: Partial<Record<ModelKey, GLTF | null>> = {};
  let bytes = 0;
  const open = async (key: ModelKey) => {
    models[key] = await lib.open(key);
    const { label } = MODELS[key];
    progress((0.7 * (bytes += MODELS[key].bytes)) / total, tr('Loading {0}', lang() === 'ar' ? tr(label) : label.toLowerCase()));
  };

  // the camel by itself first: it is what the player is waiting to see. The rest follows right behind it, and is opened once the camels stand there.
  const rest = keys.filter((k) => k !== 'camel');
  const { normalMaps } = QUALITY[quality];
  const fetched = fetchAhead(MODELS.camel.url).catch(() => {}).then(() => Promise.allSettled([
    ...rest.map((k) => fetchAhead(MODELS[k].url)), fetchPrepared('people'), fetchPrepared(simple ? 'cars-low' : 'cars'), ...fetchSurfaces(simple, normalMaps),
  ]));
  await open('camel');
  await pause();
  const camel = models.camel ? await prepareCamel(models.camel, simple) : null;
  if (!camel) console.warn('[camel] using the procedural camel');
  await pause();
  await onLineup(look => camel ? new GltfCamel(camel, look) : new ProceduralCamel(look));
  void fetched.then(onFetched);

  const surfaces = prepareSurfaces(simple);
  const cars = prepareCars(simple);
  if (normalMaps) void prepareRelief();
  await Promise.all(rest.map(open));
  const people: PersonAsset[] = [];
  for (const [i, [key, height]] of PEOPLE.entries()) {
    progress(0.78 + i * 0.03, tr('Dressing the crowd'));
    await pause();
    const g = models[key];
    const p = g ? await preparePerson(g, key, height, simple) : null;
    if (p) people.push(p);
  }

  const world = await buildWorld(
    env,
    { surfaces, people, palm: models.datePalm ?? null, bushLarge: models.bushLarge ?? null, bushes: models.bushes ?? null, rifle: models.rifle ?? null },
    quality,
    !phone,
    async (fraction, built) => {
      progress(fraction, tr('Building the venue'));
      built.forEach(onBuilt);
      await pause();
    },
  );

  progress(0.93, tr('Parking the cars'));
  await pause();
  const fleet = new CarFleet(await cars, people, Math.round(CARS.parked * QUALITY[quality].parkedCars));
  world.root.add(fleet.group);
  onBuilt(fleet.group);
  await pause();

  return { world, fleet };
}
