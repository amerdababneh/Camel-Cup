import type { Scene, WebGLRenderer } from 'three';
import { lang, tr } from '../i18n/locale';
import { AssetLibrary } from '../assets/AssetLibrary';
import { prepareCamel } from '../camel/CamelAsset';
import { GltfCamel } from '../camel/GltfCamel';
import { ProceduralCamel } from '../camel/ProceduralCamel';
import type { CamelLook, CamelView } from '../camel/types';
import { CarFleet } from '../cars/CarFleet';
import { CARS } from '../config';
import { preparePerson, type PersonAsset } from '../people/PeopleAsset';
import { QUALITY, type Quality } from '../settings';
import { buildWorld, type World } from '../world/World';

export type ProgressFn = (fraction: number, label: string) => void;

export interface Content {
  world: World;
  fleet: CarFleet;
  /** Builds one runner's camel: the rigged GLB if it loaded, otherwise the procedural fallback. */
  makeCamel: (look: CamelLook) => CamelView;
}

const PEOPLE = [
  ['fahad', 1.74],
  ['omar', 1.42],
] as const;

/** Let the loading screen paint between heavy steps. */
export const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));

/** Load the models, prepare them and build the venue and the cars. */
export async function loadContent(renderer: WebGLRenderer, scene: Scene, quality: Quality, progress: ProgressFn): Promise<Content> {
  const lib = await AssetLibrary.load(renderer, (f, label) => progress(f * 0.7, tr('Loading {0}', lang() === 'ar' ? tr(label) : label.toLowerCase())));

  progress(0.72, tr('Saddling the camels'));
  await nextFrame();
  const camelGltf = lib.get('camel');
  const camelAsset = camelGltf ? prepareCamel(camelGltf) : null;
  if (!camelAsset) console.warn('[camel] using the procedural camel');

  progress(0.78, tr('Dressing the crowd'));
  await nextFrame();
  const people: PersonAsset[] = [];
  for (const [key, height] of PEOPLE) {
    const g = lib.get(key);
    const p = g ? await preparePerson(g, key, height) : null;
    if (p) people.push(p);
  }

  progress(0.88, tr('Building the venue'));
  await nextFrame();
  const world = buildWorld(
    scene,
    renderer,
    { people, palm: lib.get('datePalm'), bushLarge: lib.get('bushLarge'), bushes: lib.get('bushes'), rifle: lib.get('rifle') },
    quality,
  );

  progress(0.93, tr('Parking the cars'));
  await nextFrame();
  const fleet = new CarFleet(people, Math.round(CARS.parked * QUALITY[quality].parkedCars));

  return {
    world,
    fleet,
    makeCamel: (look) => (camelAsset ? new GltfCamel(camelAsset, look) : new ProceduralCamel(look)),
  };
}
