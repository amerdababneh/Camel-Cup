/**
 * Quality hooks on the ground materials: their normal maps (off on Low) and, on High, a heat mirage — at
 * grazing angles far down the course the hot track and roads take on a faint, shimmering sheen of the sky.
 */
import { Color, type MeshStandardMaterial, type Texture } from 'three';

export const SURFACE_UNIFORMS = {
  uMirage: { value: 0 },
  uMirageTime: { value: 0 },
  uMirageColor: { value: new Color(0.62, 0.78, 1.0) }, // the sky reflected in the hot ground (linear)
};

const normalMapped: { mat: MeshStandardMaterial; map: Texture }[] = [];

/** Remember a ground material's normal map so Low can drop it. */
export function registerNormalMap(mat: MeshStandardMaterial) {
  if (mat.normalMap) normalMapped.push({ mat, map: mat.normalMap });
}

export function setNormalMaps(on: boolean) {
  for (const { mat, map } of normalMapped) {
    const want = on ? map : null;
    if (mat.normalMap === want) continue;
    mat.normalMap = want;
    mat.needsUpdate = true;
  }
}

/** Add the heat mirage to a ground material (strength follows SURFACE_UNIFORMS.uMirage: 0 on Low and Medium). */
export function addMirage(mat: MeshStandardMaterial) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, SURFACE_UNIFORMS);
    sh.fragmentShader =
      'uniform float uMirage;\nuniform float uMirageTime;\nuniform vec3 uMirageColor;\n' +
      sh.fragmentShader.replace(
        '#include <opaque_fragment>',
        `if ( uMirage > 0.0 ) {
          float mDist = length( vViewPosition );
          float graze = 1.0 - abs( dot( normalize( vViewPosition ), normalize( vNormal ) ) );
          float band = smoothstep( 70.0, 240.0, mDist ) * ( 1.0 - smoothstep( 500.0, 1100.0, mDist ) );
          float shimmer = 0.5 + 0.5 * sin( gl_FragCoord.y * 0.8 + uMirageTime * 7.0 + sin( gl_FragCoord.x * 0.013 + uMirageTime * 1.3 ) * 3.0 );
          float m = uMirage * band * pow( graze, 7.0 ) * ( 0.6 + 0.4 * shimmer );
          outgoingLight = mix( outgoingLight, uMirageColor, clamp( m * 0.6, 0.0, 0.28 ) );
        }
        #include <opaque_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => 'mirage';
}
