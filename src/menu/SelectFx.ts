/**
 * The selection stage's shine: a key light on the chosen camel's near side (the sun is behind it, so that side
 * is otherwise in shade), a golden ring glowing on the sand at its feet that slides to each newly chosen camel,
 * and gold sparkles drifting up around it.
 *
 * The light stays in the scene at all times, at zero outside the menu: adding or hiding a light would change
 * the light count and recompile every material in the scene.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  Group,
  Mesh,
  PlaneGeometry,
  Points,
  ShaderMaterial,
  Vector3,
  type PerspectiveCamera,
} from 'three';
import type { CamelView } from '../camel/types';

const GOLD = new Color(1.0, 0.72, 0.26);
/** Width of the ring decal, metres: its bright ring sits at 0.74 of the half-width (about 1.3 m out). */
const RING_SIZE = 3.6;
const SPARKS = 70;
const KEY = 2.4;

export const RING_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

export const RING_FRAG = /* glsl */ `
uniform float uTime;
uniform float uAlpha;
uniform vec3 uGold;
varying vec2 vUv;
void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  float a = atan(p.y, p.x);
  float pool = exp(-r * r * 4.0) * 0.2;
  float ring = exp(-pow((r - 0.74) / 0.026, 2.0)) * (0.95 + 0.3 * sin(uTime * 2.4));
  float dash = smoothstep(0.35, 0.9, sin(a * 14.0 - uTime * 1.1)) * exp(-pow((r - 0.86) / 0.016, 2.0)) * 0.6;
  float w = fract(uTime * 0.4);
  float ripple = exp(-pow((r - mix(0.3, 0.98, w)) / 0.035, 2.0)) * (1.0 - w) * 0.45;
  float v = (pool + ring + dash + ripple) * uAlpha * (1.0 - smoothstep(0.95, 1.0, r));
  gl_FragColor = vec4(uGold * v, 1.0);
}`;

const SPARK_VERT = /* glsl */ `
attribute vec4 aSeed; // x and z around the camel (m), phase, rise speed (m/s)
uniform float uTime;
uniform float uScale;
uniform float uAlpha;
varying float vA;
varying float vCore;
void main() {
  float h = 3.0;
  float t = fract(aSeed.z + uTime * aSeed.w / h);
  vec3 p = vec3(
    aSeed.x + sin(uTime * 0.7 + aSeed.z * 20.0) * 0.1,
    0.15 + t * h,
    aSeed.y + cos(uTime * 0.6 + aSeed.z * 13.0) * 0.1);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float twinkle = 0.5 + 0.5 * sin(uTime * (2.5 + aSeed.w * 9.0) + aSeed.z * 40.0);
  vA = smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(0.55, 1.0, t)) * twinkle * uAlpha;
  vCore = twinkle;
  gl_PointSize = uScale * (0.2 + 0.18 * fract(aSeed.z * 7.0)) / max(0.1, -mv.z);
}`;

const SPARK_FRAG = /* glsl */ `
uniform vec3 uGold;
varying float vA;
varying float vCore;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float d = length(q);
  float core = exp(-d * d * 160.0);
  // a four-point star: thin bright arms along x and y
  float arms = (exp(-abs(q.x) * 60.0) * exp(-abs(q.y) * 9.0) + exp(-abs(q.y) * 60.0) * exp(-abs(q.x) * 9.0)) * vCore;
  float v = (core + arms * 0.8) * vA;
  if (v < 0.01) discard;
  gl_FragColor = vec4(mix(uGold, vec3(1.0, 0.97, 0.9), core) * v, 1.0);
}`;

const _r = new Vector3();
const _c = new Vector3();

export class SelectFx {
  /** Lives in the scene root (see above); the ring and sparkles live in the showcase's group. */
  readonly light = new DirectionalLight('#fff0dc', 0);
  readonly group = new Group();
  private readonly ring: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly sparks: Points<BufferGeometry, ShaderMaterial>;
  private readonly at = new Vector3();
  private placed = false;
  private time = 0;
  private alpha = 0;
  /** Sparkle burst when the choice changes, 1 → 0. */
  private burst = 0;
  private on = false;

  constructor() {
    this.light.castShadow = false;
    const ringMat = new ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uAlpha: { value: 0 }, uGold: { value: GOLD } },
      vertexShader: RING_VERT,
      fragmentShader: RING_FRAG,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -6,
    });
    this.ring = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), ringMat);
    this.ring.scale.setScalar(RING_SIZE);
    this.ring.position.y = 0.035;
    this.ring.renderOrder = 1;
    this.ring.frustumCulled = false;

    const seeds = new Float32Array(SPARKS * 4);
    for (let i = 0; i < SPARKS; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 0.55 + Math.random() * 1.2;
      seeds[i * 4] = Math.cos(a) * r;
      seeds[i * 4 + 1] = Math.sin(a) * r;
      seeds[i * 4 + 2] = Math.random();
      seeds[i * 4 + 3] = 0.22 + Math.random() * 0.35;
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(SPARKS * 3), 3));
    geo.setAttribute('aSeed', new BufferAttribute(seeds, 4));
    this.sparks = new Points(
      geo,
      new ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uScale: { value: 800 }, uAlpha: { value: 0 }, uGold: { value: GOLD } },
        vertexShader: SPARK_VERT,
        fragmentShader: SPARK_FRAG,
        blending: AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.sparks.frustumCulled = false;
    this.sparks.renderOrder = 3;
    this.group.add(this.ring, this.sparks);
  }

  /** The stage is up (`on`) or gone: off drops the key light at once, so it never lights the race. */
  show(on: boolean) {
    this.on = on;
    if (!on) {
      this.light.intensity = 0;
      this.alpha = 0;
      this.placed = false;
    }
  }

  /** A new camel was chosen: the ring slides over to it and the sparkles flare. */
  changed() {
    this.burst = 1;
  }

  /** Where a camel stands: between its four feet (its origin sits nearer the front legs). */
  private centre(view: CamelView, out: Vector3) {
    out.set(0, 0, 0);
    for (const f of view.feet) out.add(f);
    if (view.feet.length) out.divideScalar(view.feet.length);
    out.y = 0;
    view.root.updateWorldMatrix(true, false);
    return out.applyMatrix4(view.root.matrixWorld);
  }

  update(dt: number, view: CamelView | undefined, camera: PerspectiveCamera, heightPx: number) {
    if (!this.on || !view) return;
    this.time += dt;
    this.centre(view, _c);
    if (!this.placed) {
      this.at.copy(_c);
      this.placed = true;
    }
    this.at.lerp(_c, 1 - Math.exp(-6 * dt));
    this.ring.position.set(this.at.x, 0.035, this.at.z);
    this.sparks.position.set(this.at.x, 0, this.at.z);
    this.alpha += (1 - this.alpha) * (1 - Math.exp(-3 * dt));
    this.burst = Math.max(0, this.burst - dt * 1.4);

    const ru = this.ring.material.uniforms;
    ru.uTime.value = this.time;
    ru.uAlpha.value = this.alpha * (1 + 0.6 * this.burst);
    const su = this.sparks.material.uniforms;
    su.uTime.value = this.time;
    su.uAlpha.value = this.alpha * (1 + 1.5 * this.burst);
    su.uScale.value = heightPx / (2 * Math.tan((camera.fov * Math.PI) / 360));

    // key light from over the camera's right shoulder onto the camel's chest
    _r.setFromMatrixColumn(camera.matrixWorld, 0);
    this.light.position.copy(camera.position).addScaledVector(_r, 3.5).add(_c.set(0, 3, 0));
    this.light.target.position.set(this.at.x, 1.2, this.at.z);
    this.light.target.updateMatrixWorld();
    this.light.intensity = KEY * this.alpha;
  }
}
