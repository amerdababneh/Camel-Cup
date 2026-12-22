/** The browser half of tools/bake-models.cjs: prepare the models the way the game does and pack what comes out. */
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { recordGenerated } from '../src/assets/generatedCache';
import { MODELS, PEOPLE } from '../src/assets/manifest';
import { pack } from '../src/assets/pack';
import { prepareCamel } from '../src/camel/CamelAsset';
import { preparePerson } from '../src/people/PeopleAsset';

export async function bakeModels(): Promise<Uint8Array> {
  const made = recordGenerated();
  const loader = new GLTFLoader();
  await prepareCamel(await loader.loadAsync(MODELS.camel.url));
  for (const [key, height] of PEOPLE) await preparePerson(await loader.loadAsync(MODELS[key].url), key, height);
  return pack(made);
}
