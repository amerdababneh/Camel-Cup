import type { Scene, WebGLRenderer } from 'three';
import { lang, tr } from '../i18n/locale';
import { AssetLibrary } from '../assets/AssetLibrary';
import { MODELS, PEOPLE, type ModelKey } from '../assets/manifest';
import { prepareCamel } from '../camel/CamelAsset';
import { GltfCamel } from '../camel/GltfCamel';
import { ProceduralCamel } from '../camel/ProceduralCamel';
import type { CamelLook, CamelView } from '../camel/types';
import { CarFleet } from '../cars/CarFleet';
import { CARS } from '../config';
import { preparePerson, type PersonAsset } from '../people/PeopleAsset';
import { QUALITY, type Quality } from '../settings';
import { prepareSurfaces } from '../world/prepareSurfaces';
import { buildWorld, type World } from '../world/World';

export type ProgressFn = (fraction: number, label: string) => void;

type CamelFactory = (look: CamelLook) => CamelView;

export interface Content {
  world: World;
  fleet: CarFleet;
}

/** Let the loading screen paint between heavy steps. */
export const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));

/**
 * Load the models, prepare them and build the venue and the cars. `phone`: a rider's phone, which leaves out the
 * dancers at the finish: it shows the race from the track, and the time to load it matters more.
 * `pause` is awaited between the heavy steps.
 */
export async function loadContent(
  renderer: WebGLRenderer, scene: Scene, quality: Quality, phone: boolean, progress: ProgressFn, pause: () => Promise<void>,
  onLineup: (makeCamel: CamelFactory) => void,
): Promise<Content> {
  // Request the camel first. Its selection stage does not depend on the venue GLBs.
  const models = AssetLibrary.load(renderer, (Object.keys(MODELS) as ModelKey[]).filter((k) => !phone || k !== 'rifle'),
    (f, label) => progress(f * 0.7, tr('Loading {0}', lang() === 'ar' ? tr(label) : label.toLowerCase())),
    async gltf => {
      await pause();
      const camel = gltf ? await prepareCamel(gltf) : null;
      if (!camel) console.warn('[camel] using the procedural camel');
      await pause();
      onLineup(look => camel ? new GltfCamel(camel, look) : new ProceduralCamel(look));
    },
  );
  const surfaces = prepareSurfaces();
  const lib = await models;
  const people: PersonAsset[] = [];
  for (const [i, [key, height]] of PEOPLE.entries()) {
    progress(0.78 + i * 0.03, tr('Dressing the crowd'));
    await pause();
    const g = lib.get(key);
    const p = g ? await preparePerson(g, key, height) : null;
    if (p) people.push(p);
  }

  const world = await buildWorld(
    scene,
    renderer,
    { surfaces, people, palm: lib.get('datePalm'), bushLarge: lib.get('bushLarge'), bushes: lib.get('bushes'), rifle: lib.get('rifle') },
    quality,
    !phone,
    async fraction => {
      progress(fraction, tr('Building the venue'));
      await pause();
    },
  );

  progress(0.93, tr('Parking the cars'));
  await pause();
  const fleet = new CarFleet(people, Math.round(CARS.parked * QUALITY[quality].parkedCars));

  return { world, fleet };
}
