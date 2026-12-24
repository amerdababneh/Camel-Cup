/**
 * Contact shadows: where a camel meets the sand. The sun's shadow falls away to one side, so on its own a
 * camel looks set on the ground rather than standing in it; real sand darkens right under the body and
 * around each hoof. This draws a faint oval under the body and a small soft spot under every hoof, dark
 * while the hoof is planted and fading as it lifts. On Low, which has no live shadow map, broad ovals under
 * camels and cars stand in for it. One instanced mesh, one draw call, every quality.
 */
import {
  Color,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
  Vector3,
} from 'three';
import type { CamelView } from '../camel/types';

/** Height of the spots: just over the racing surface (which sits at 0.02). */
const Y = 0.032;

const VERT = /* glsl */ `
attribute float aStrength;
varying vec2 vUv;
varying float vStrength;
#include <fog_pars_vertex>
void main() {
  vUv = uv;
  vStrength = aStrength;
  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
varying vec2 vUv;
varying float vStrength;
#include <fog_pars_fragment>
void main() {
  float d = length(vUv - 0.5) * 2.0;
  float a = 1.0 - smoothstep(0.0, 1.0, d);
  a *= sqrt(a) * vStrength;
  // a negative strength: a broad oval, dark most of the way out
  if (vStrength < 0.0) a = max(0.0, min(1.0 - 0.4545 * d, 1.6667 * (1.0 - d))) * -vStrength;
  gl_FragColor = vec4(uColor, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
  #ifdef USE_FOG
    gl_FragColor.a *= 1.0 - fogFactor; // fade into the haze rather than turning into haze-coloured patches
  #endif
}`;

export class ContactShadows {
  readonly mesh: InstancedMesh;
  private readonly strength: InstancedBufferAttribute;
  private n = 0;
  private readonly m = new Matrix4();
  private readonly p = new Vector3();
  private readonly q = new Quaternion();
  private readonly s = new Vector3();
  private readonly up = new Vector3(0, 1, 0);
  private readonly w = new Vector3();
  private readonly c = new Vector3();

  constructor(private readonly max = 200) {
    const geo = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.strength = new InstancedBufferAttribute(new Float32Array(max), 1);
    this.strength.setUsage(DynamicDrawUsage);
    geo.setAttribute('aStrength', this.strength);
    const mat = new ShaderMaterial({
      uniforms: UniformsUtils.merge([UniformsLib.fog, { uColor: { value: new Color('#2b170a') } }]),
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      fog: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    this.mesh = new InstancedMesh(geo, mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1; // under the dust, which is drawn later
    this.mesh.count = 0;
  }

  /** Start a frame's spots. */
  begin() {
    this.n = 0;
  }

  /** Low: a broad oval in place of a shadow, `w` × `l` metres. */
  oval(x: number, z: number, yaw: number, w: number, l: number) {
    this.put(x, z, yaw, w, l, -0.42);
  }

  /** The spots of one camel. `broad`: with Low's oval instead of the faint one under a real shadow. */
  add(view: CamelView, broad: boolean) {
    const root = view.root;
    if (!root.visible || !root.parent?.visible) return;
    root.updateWorldMatrix(true, false);
    const mw = root.matrixWorld;
    const e = mw.elements;
    const yaw = Math.atan2(e[8], e[10]);
    if (broad) this.oval(e[12], e[14], yaw, 1.5, 3.4);
    else {
      // centred between the four feet (the camel's origin sits nearer the front legs)
      const feet = view.feet;
      this.c.set(0, 0, 0);
      for (const f of feet) this.c.add(f);
      if (feet.length) this.c.divideScalar(feet.length);
      this.c.y = 0;
      this.w.copy(this.c).applyMatrix4(mw);
      this.put(this.w.x, this.w.z, yaw, 1.3, 2.5, 0.3);
    }
    for (const f of view.feet) {
      const h = Math.max(0, f.y);
      const k = 1 - Math.min(1, h / 0.3); // planted: dark; lifting: fainter and wider
      if (k <= 0) continue;
      this.w.copy(f).applyMatrix4(mw);
      const size = 0.6 + h * 1.2;
      this.put(this.w.x, this.w.z, yaw, size, size * 1.2, 0.7 * k);
    }
  }

  /** Finish the frame's spots. */
  end() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.strength.needsUpdate = true;
  }

  private put(x: number, z: number, yaw: number, w: number, l: number, strength: number) {
    if (this.n >= this.max) return;
    this.q.setFromAxisAngle(this.up, yaw);
    this.mesh.setMatrixAt(this.n, this.m.compose(this.p.set(x, Y, z), this.q, this.s.set(w, 1, l)));
    this.strength.setX(this.n, strength);
    this.n++;
  }
}
