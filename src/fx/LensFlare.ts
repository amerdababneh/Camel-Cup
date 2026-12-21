/**
 * High quality's sun effects, drawn over the finished frame in screen space: a warm glow, a slowly turning
 * starburst of sun rays, an anamorphic streak and a chain of coloured lens ghosts, plus a pale summer haze
 * that lifts the horizon and the sky around the sun. Real lenses flare even when the sun is just outside the
 * frame, so this fades out over a margin beyond the edges instead of cutting off.
 *
 * When the sun is in frame an occlusion query on a small quad at the sun tells whether anything (stands,
 * palms, a camel's head) covers it; the answer arrives a frame or two later and the flare fades with it.
 */
import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  Mesh,
  MeshBasicMaterial,
  NormalBlending,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  type PerspectiveCamera,
  type WebGLRenderer,
} from 'three';

type Draw = (g: CanvasRenderingContext2D, s: number) => void;

function tex(size: number, draw: Draw): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, size, size);
  draw(g, size);
  return new CanvasTexture(c);
}

const radial = (stops: [number, string][]): Draw => (g, s) => {
  const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  for (const [k, c] of stops) r.addColorStop(k, c);
  g.fillStyle = r;
  g.fillRect(0, 0, s, s);
};

/** Thin spikes of random length out from the centre: the sun's rays. */
const starburst: Draw = (g, s) => {
  const c = s / 2;
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2 + (Math.random() - 0.5) * 0.06;
    const len = c * (0.35 + Math.random() * 0.65) * (i % 4 === 0 ? 1 : 0.7);
    const w = 0.006 + Math.random() * 0.012;
    const grad = g.createLinearGradient(c, c, c + Math.cos(a) * len, c + Math.sin(a) * len);
    grad.addColorStop(0, `rgba(255,255,255,${0.5 + Math.random() * 0.4})`);
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(c + Math.cos(a - w) * 2, c + Math.sin(a - w) * 2);
    g.lineTo(c + Math.cos(a) * len, c + Math.sin(a) * len);
    g.lineTo(c + Math.cos(a + w) * 2, c + Math.sin(a + w) * 2);
    g.fill();
  }
  radial([[0, 'rgba(255,255,255,0.9)'], [0.08, 'rgba(255,255,255,0.35)'], [0.3, 'rgba(255,255,255,0)']])(g, s);
};

const hexagon: Draw = (g, s) => {
  g.fillStyle = 'rgba(255,255,255,0.55)';
  g.shadowColor = '#fff';
  g.shadowBlur = s * 0.06;
  g.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const x = s / 2 + Math.cos(a) * s * 0.36;
    const y = s / 2 + Math.sin(a) * s * 0.36;
    if (i) g.lineTo(x, y);
    else g.moveTo(x, y);
  }
  g.closePath();
  g.fill();
};

const VERT = /* glsl */ `
uniform vec2 uPos;
uniform vec2 uScale;
uniform float uRot;
uniform float uAspect;
varying vec2 vUv;
void main() {
  vUv = uv;
  float c = cos( uRot ), s = sin( uRot );
  vec2 p = mat2( c, s, -s, c ) * position.xy * uScale;
  gl_Position = vec4( uPos + vec2( p.x / uAspect, p.y ), 0.0, 1.0 );
}`;

const FRAG = /* glsl */ `
uniform sampler2D map;
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  gl_FragColor = vec4( texture2D( map, vUv ).rgb * uColor * uOpacity, 1.0 );
}`;

const HAZE_VERT = /* glsl */ `
varying vec2 vNdc;
void main() {
  vNdc = position.xy;
  gl_Position = vec4( position.xy, 0.0, 1.0 );
}`;

const HAZE_FRAG = /* glsl */ `
uniform float uHorizon;
uniform vec2 uSun;
uniform float uSunVis;
uniform float uAspect;
uniform vec3 uHaze;
varying vec2 vNdc;
void main() {
  float d = vNdc.y - uHorizon;
  float band = exp( -abs( d ) * ( d > 0.0 ? 3.5 : 2.2 ) );
  float sun = exp( -length( ( vNdc - uSun ) * vec2( uAspect, 1.0 ) ) * 1.5 ) * uSunVis;
  gl_FragColor = vec4( uHaze, clamp( 0.008 + 0.034 * band + 0.1 * sun, 0.0, 0.3 ) );
}`;

interface Element {
  mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  /** Position along the axis from the sun (1) through the centre (0) and beyond (negative). */
  t: number;
  size: [number, number];
  opacity: number;
  spin: number;
}

export class LensFlare {
  readonly scene = new Scene();
  readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  /** Small quad at the sun in the main scene, used only for the occlusion query. */
  readonly occluder: Mesh;
  private enabled = false;
  private readonly elements: Element[] = [];
  private readonly haze: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly gl: WebGL2RenderingContext;
  private readonly query: WebGLQuery | null;
  private queryOpen = false;
  private queryPending = false;
  private occludedTarget = 0;
  private vis = 0;
  private readonly ndc = new Vector3();
  private readonly tmp = new Vector3();
  private readonly fwd = new Vector3();
  private readonly sunScreen = new Vector2();

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly mainCamera: PerspectiveCamera,
  ) {
    this.gl = renderer.getContext() as WebGL2RenderingContext;
    this.query = this.gl.createQuery();
    const quad = new PlaneGeometry(2, 2);
    const glow = tex(128, radial([[0, 'rgba(255,255,255,1)'], [0.2, 'rgba(255,240,215,0.45)'], [0.55, 'rgba(255,220,180,0.1)'], [1, 'rgba(0,0,0,0)']]));
    const rays = tex(512, starburst);
    const streak = tex(128, radial([[0, 'rgba(255,255,255,1)'], [0.4, 'rgba(255,255,255,0.25)'], [1, 'rgba(0,0,0,0)']]));
    const ring = tex(128, radial([[0, 'rgba(0,0,0,0)'], [0.7, 'rgba(0,0,0,0)'], [0.84, 'rgba(255,255,255,0.7)'], [0.92, 'rgba(255,255,255,0.15)'], [1, 'rgba(0,0,0,0)']]));
    const disc = tex(128, radial([[0, 'rgba(255,255,255,0.6)'], [0.75, 'rgba(255,255,255,0.45)'], [1, 'rgba(0,0,0,0)']]));
    const hex = tex(128, hexagon);
    const add = (map: CanvasTexture, color: string, t: number, size: [number, number], opacity: number, spin = 0) => {
      const mat = new ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        uniforms: {
          map: { value: map },
          uColor: { value: new Color(color) },
          uOpacity: { value: 0 },
          uPos: { value: new Vector2() },
          uScale: { value: new Vector2(size[0], size[1]) },
          uRot: { value: 0 },
          uAspect: { value: 1 },
        },
        blending: AdditiveBlending,
        depthTest: false,
        depthWrite: false,
        transparent: true,
      });
      const mesh = new Mesh(quad, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      this.scene.add(mesh);
      this.elements.push({ mesh, t, size, opacity, spin });
    };
    add(glow, '#ffd9a6', 1, [1.4, 1.4], 1.1);
    add(glow, '#fff6e8', 1, [0.3, 0.3], 1.7); // hot core
    add(rays, '#fff0d8', 1, [2.8, 2.8], 1.4, 0.35);
    add(streak, '#ffe6c8', 1, [4.4, 0.06], 1.0);
    add(disc, '#ffc77a', 0.62, [0.07, 0.07], 0.45);
    add(ring, '#9fe0d0', 0.3, [0.18, 0.18], 0.36);
    add(hex, '#c7a6ff', -0.18, [0.13, 0.13], 0.32);
    add(disc, '#8fd1ff', -0.42, [0.08, 0.08], 0.36);
    add(hex, '#ffb070', -0.7, [0.28, 0.28], 0.26);
    add(ring, '#ffd48a', -1.05, [0.5, 0.5], 0.2);

    this.haze = new Mesh(
      quad,
      new ShaderMaterial({
        vertexShader: HAZE_VERT,
        fragmentShader: HAZE_FRAG,
        uniforms: {
          uHorizon: { value: 0 },
          uSun: { value: new Vector2(9, 9) },
          uSunVis: { value: 0 },
          uAspect: { value: 1 },
          uHaze: { value: new Color(1.0, 0.84, 0.64) },
        },
        blending: NormalBlending,
        depthTest: false,
        depthWrite: false,
        transparent: true,
      }),
    );
    this.haze.frustumCulled = false;
    this.haze.renderOrder = 1;
    this.scene.add(this.haze);

    this.occluder = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ colorWrite: false, depthWrite: false, transparent: true, fog: false }));
    this.occluder.frustumCulled = false;
    this.occluder.renderOrder = 1e6;
    this.occluder.visible = false;
    this.occluder.onBeforeRender = (r, _s, cam) => {
      if (!this.query || cam !== this.mainCamera || r.getRenderTarget() || this.queryPending) return;
      this.gl.beginQuery(this.gl.ANY_SAMPLES_PASSED_CONSERVATIVE, this.query);
      this.queryOpen = true;
    };
    this.occluder.onAfterRender = () => {
      if (!this.queryOpen) return;
      this.gl.endQuery(this.gl.ANY_SAMPLES_PASSED_CONSERVATIVE);
      this.queryOpen = false;
      this.queryPending = true;
    };
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    this.occluder.visible = on;
    if (!on) this.vis = 0;
  }

  /** Place the elements for this frame. `sunDir` points toward the sun. */
  update(dt: number, sunDir: Vector3) {
    if (!this.enabled) return;
    const cam = this.mainCamera;
    // last query's answer, if it has arrived
    if (this.queryPending && this.query && this.gl.getQueryParameter(this.query, this.gl.QUERY_RESULT_AVAILABLE)) {
      this.occludedTarget = this.gl.getQueryParameter(this.query, this.gl.QUERY_RESULT) ? 0 : 1;
      this.queryPending = false;
    }
    // occluder: a quad well inside the sky box, facing the camera
    const D = 6000;
    this.occluder.position.copy(cam.position).addScaledVector(sunDir, D);
    this.occluder.scale.setScalar(D * 0.012);
    this.occluder.quaternion.copy(cam.quaternion);

    cam.getWorldDirection(this.fwd);
    const facing = this.fwd.dot(sunDir);
    this.ndc.copy(cam.position).addScaledVector(sunDir, D).project(cam);
    const behind = facing <= 0.05;
    const off = Math.max(Math.abs(this.ndc.x) - 1, Math.abs(this.ndc.y) - 1, 0);
    const onScreen = off === 0 && !behind;
    const visTarget = behind ? 0 : (onScreen ? 1 - this.occludedTarget : 1) * (1 - smooth(0.05, 1.15, off));
    this.vis += (visTarget - this.vis) * Math.min(1, dt * 8);

    const aspect = cam.aspect;
    this.sunScreen.set(this.ndc.x, this.ndc.y);
    // haze: horizon height straight ahead, and the sun's glow in the air
    this.tmp.set(this.fwd.x, 0, this.fwd.z).normalize().multiplyScalar(5000).add(cam.position).project(cam);
    const hu = this.haze.material.uniforms;
    hu.uHorizon.value = this.tmp.y;
    hu.uAspect.value = aspect;
    hu.uSun.value.copy(this.sunScreen);
    hu.uSunVis.value = behind ? 0 : Math.max(0, 1 - off * 0.6);

    const show = this.vis > 0.01;
    const centreK = 1 - Math.min(1, this.sunScreen.length()) * 0.4;
    const yaw = Math.atan2(this.fwd.x, this.fwd.z);
    for (const e of this.elements) {
      e.mesh.visible = show;
      if (!show) continue;
      const u = e.mesh.material.uniforms;
      u.uPos.value.set(this.sunScreen.x * e.t, this.sunScreen.y * e.t);
      u.uAspect.value = aspect;
      u.uRot.value = e.spin * yaw;
      u.uOpacity.value = e.opacity * this.vis * (e.t === 1 ? 1 : centreK);
    }
  }

  /** Draw over the frame already on the canvas. */
  render() {
    if (!this.enabled) return;
    const r = this.renderer;
    const auto = r.autoClear;
    r.autoClear = false;
    r.render(this.scene, this.camera);
    r.autoClear = auto;
  }
}

function smooth(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
