/** The ground's material: the desert, the course and the roads. */
import { BufferAttribute, type BufferGeometry, MeshStandardMaterial, type Texture } from 'three';
import { prepareRelief } from './prepareSurfaces';
import { fill } from './textures';

type Grain = 'track' | 'sand' | 'grain';
interface Relief {
  grain: Grain;
  map: Texture;
  /** How deep it is. */
  scale: number;
}
const reliefs: (Relief & { mat: MeshStandardMaterial })[] = [];
let relieved = false;

/** The grain's relief on the ground, the course and the roads. Its pictures are fetched when it is first shown: never on Low. */
export async function setNormalMaps(on: boolean) {
  relieved = on;
  if (on) {
    const pictures = await prepareRelief();
    if (!relieved) return; // off again meanwhile
    for (const { map, grain } of reliefs) if (!map.image) fill(map, pictures[grain]);
  }
  for (const { mat, map } of reliefs) {
    const want = on ? map : null;
    if (mat.normalMap === want) continue;
    mat.normalMap = want;
    mat.needsUpdate = true;
  }
}

/** How much of the low sun and the sky the ground throws back at a flat angle: all of it would turn the far end of the course white. */
const SHINE = 0.2;

/**
 * The desert, the course and the roads share one shader: a picture, tinted per corner (`white` for no tint), with
 * the grain's relief (once `setNormalMaps` turns it on).
 */
export function surfaceMaterial(map: Texture, relief: Relief, roughness: number): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ map, vertexColors: true, roughness });
  mat.normalScale.setScalar(relief.scale);
  reliefs.push({ ...relief, mat });
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <lights_physical_fragment>',
      `#include <lights_physical_fragment>
      material.specularF90 = ${SHINE};
      material.specularColor *= ${SHINE};`,
    );
  };
  mat.customProgramCacheKey = () => 'surface';
  return mat;
}

/** No tint. */
export const white = (geo: BufferGeometry) => geo.setAttribute('color', new BufferAttribute(new Float32Array(geo.attributes.position.count * 3).fill(1), 3));
