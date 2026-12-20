import { BufferAttribute, BufferGeometry, Color, Points, ShaderMaterial } from 'three';

/** Pooled dust kicked up by hooves: one draw call, soft round sprites that grow and fade. */
export class Dust {
  readonly points: Points;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly age: Float32Array;
  private readonly life: Float32Array;
  private readonly size: Float32Array;
  private readonly geo = new BufferGeometry();
  private readonly mat: ShaderMaterial;
  private next = 0;

  constructor(private readonly max = 1400) {
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.age = new Float32Array(max).fill(1);
    this.life = new Float32Array(max).fill(1);
    this.size = new Float32Array(max);
    this.geo.setAttribute('position', new BufferAttribute(this.pos, 3));
    this.geo.setAttribute('aAge', new BufferAttribute(this.age, 1));
    this.geo.setAttribute('aSize', new BufferAttribute(this.size, 1));
    this.mat = new ShaderMaterial({
      uniforms: {
        uColor: { value: new Color('#c9a682') },
        uScale: { value: 800 },
        uOpacity: { value: 0.16 },
      },
      vertexShader: /* glsl */ `
        attribute float aAge;
        attribute float aSize;
        uniform float uScale;
        varying float vAge;
        varying float vDepth;
        void main() {
          vAge = aAge;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vDepth = -mv.z;
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aAge >= 1.0 ? 0.0 : min(220.0, aSize * (0.6 + aAge * 2.2) * uScale / max(0.1, -mv.z));
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying float vAge;
        varying float vDepth;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          // fade puffs right in front of the lens so the chase camera isn't fogged over
          float nearFade = smoothstep(2.5, 9.0, vDepth);
          float a = smoothstep(0.5, 0.05, d) * (1.0 - vAge) * smoothstep(0.0, 0.08, vAge) * uOpacity * nearFade;
          if (a < 0.004) discard;
          gl_FragColor = vec4(uColor * (0.85 + 0.25 * (1.0 - d)), a);
        }`,
      transparent: true,
      depthWrite: false,
    });
    this.points = new Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
  }

  /** Pixel scale so sprite sizes are in metres. */
  setViewport(heightPx: number, fovDeg: number) {
    this.mat.uniforms.uScale.value = heightPx / (2 * Math.tan((fovDeg * Math.PI) / 360));
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number) {
    const i = this.next;
    this.next = (this.next + 1) % this.max;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.age[i] = 0;
    this.life[i] = life;
    this.size[i] = size;
  }

  update(dt: number) {
    const drag = Math.exp(-2.2 * dt);
    for (let i = 0; i < this.max; i++) {
      if (this.age[i] >= 1) continue;
      this.age[i] = Math.min(1, this.age[i] + dt / this.life[i]);
      const k = i * 3;
      this.vel[k] *= drag;
      this.vel[k + 1] = this.vel[k + 1] * drag - 0.35 * dt;
      this.vel[k + 2] *= drag;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] = Math.max(0.05, this.pos[k + 1] + this.vel[k + 1] * dt);
      this.pos[k + 2] += this.vel[k + 2] * dt;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aAge.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
  }

  clear() {
    this.age.fill(1);
  }
}
