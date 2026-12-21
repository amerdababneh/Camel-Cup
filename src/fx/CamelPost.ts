import { type Camera, CustomToneMapping, type Scene, ShaderChunk, type WebGLRenderer } from 'three';

/**
 * Broadcast-style grade, folded into tone mapping so it costs nothing extra: ACES, then a gentle
 * S-curve, a touch of saturation and warm highlights over slightly cool shadows (desert afternoon).
 *
 * This used to be an EffectComposer chain (HDR MSAA target → output pass → grade pass): three
 * full-screen passes plus a multisample resolve, which on integrated GPUs cost more than the whole
 * scene. Now the scene renders straight to the canvas (its own antialiasing) and every material
 * applies the grade as it writes its pixel. The vignette is a CSS overlay (see .vignette in base.css).
 */
const GRADE = /* glsl */ `
vec3 CustomToneMapping( vec3 color ) {
  vec3 c = ACESFilmicToneMapping( color );
  c = pow( max( c, 0.0 ), vec3( 1.0 / 2.2 ) ); // grade in display space, like the old pass did
  c = mix( c, c * c * ( 3.0 - 2.0 * c ), 0.22 );
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  c = mix( vec3( l ), c, 1.12 );
  c += vec3( 0.034, 0.012, -0.028 ) * smoothstep( 0.45, 1.0, l );
  c += vec3( -0.012, 0.002, 0.018 ) * ( 1.0 - smoothstep( 0.0, 0.42, l ) );
  return pow( clamp( c, 0.0, 1.0 ), vec3( 2.2 ) );
}`;

let installed = false;
function installGrade() {
  if (installed) return;
  installed = true;
  ShaderChunk.tonemapping_pars_fragment = ShaderChunk.tonemapping_pars_fragment.replace(
    'vec3 CustomToneMapping( vec3 color ) { return color; }',
    GRADE,
  );
}

/** Renders the frame: scene straight to the canvas with the graded tone mapping. */
export class CamelPost {
  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly scene: Scene,
    private readonly camera: Camera,
  ) {
    installGrade();
    renderer.toneMapping = CustomToneMapping;
  }

  setSize(_w: number, _h: number, _pixelRatio: number) {
    /* the canvas is sized by RenderSurface */
  }

  dispose() {
    /* nothing held */
  }

  render(_dt: number) {
    this.renderer.render(this.scene, this.camera);
  }
}
