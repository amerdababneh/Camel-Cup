import {
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Euler,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshDepthMaterial,
  MeshStandardMaterial,
  Quaternion,
  RGBADepthPacking,
  Vector3,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import type { Family, PersonAsset } from './PeopleAsset';

export type Behaviour = 'clap' | 'cheer' | 'wave' | 'calm';

export interface CrowdSpot {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Optional: which person model (index into the assets list). */
  model?: number;
  scale?: number;
}

/** Thobe colours seen at Gulf races: mostly white, then creams, greys, browns and the odd dark winter thobe. */
const THOBES: [string, number][] = [
  ['#ffffff', 0.42], ['#f3ece0', 0.12], ['#e6dccb', 0.08], ['#d8cdb8', 0.06], ['#c9c5bd', 0.06], ['#b5b9bd', 0.04],
  ['#a99b86', 0.05], ['#8d7b65', 0.05], ['#6e5a48', 0.04], ['#4b4f56', 0.03], ['#2f3238', 0.03], ['#9aa7b5', 0.02],
];
const BEHAVIOURS: Behaviour[] = ['clap', 'cheer', 'wave', 'calm'];

export function pickThobe(r = Math.random()): Color {
  for (const [c, w] of THOBES) if ((r -= w) <= 0) return new Color(c);
  return new Color(THOBES[0][0]);
}

export interface CrowdUniforms {
  uTime: { value: number };
  uExcite: { value: number };
  uLook: { value: Vector3 };
}

/** Distances (m) at which a spectator switches to the next lower level of detail. */
const LOD_DIST = [14, 40];

/** The same corners under a geometry of their own, to hang other attributes on: nothing is copied or uploaded twice. */
function shareGeometry(geo: BufferGeometry): BufferGeometry {
  const g = new BufferGeometry().setIndex(geo.index);
  for (const [name, a] of Object.entries(geo.attributes)) g.setAttribute(name, a);
  g.boundingSphere = geo.boundingSphere;
  return g;
}

interface Bucket {
  mesh: InstancedMesh;
  cloth: InstancedBufferAttribute;
  info: InstancedBufferAttribute;
}

interface Group3 {
  asset: PersonAsset;
  family: Family;
  lods: Bucket[];
  /** Instance data in world placement order. */
  matrices: Matrix4[];
  cloth: Color[];
  info: [number, number, number, number][];
  pos: Vector3[];
}

const _m = new Matrix4();
const _q = new Quaternion();
const _e = new Euler();
const _s = new Vector3();
const _p = new Vector3();

/**
 * Instanced spectators built from the person GLBs. Every person gets their own thobe colour, a
 * red shemagh or a plain white ghutra, and a behaviour (clap / cheer / wave / calm) whose intensity
 * follows the race excitement. Heads turn to follow the leader. Three LODs, re-bucketed by camera
 * distance.
 */
export class Crowd {
  readonly group = new Group();
  readonly uniforms: CrowdUniforms;
  private readonly sets: Group3[] = [];
  private readonly lastCam = new Vector3(1e9, 0, 0);
  private readonly bounce: number;
  /** Metres at which spectators stop being drawn. */
  private readonly until: number;
  /** Spot index (constructor order) → [set, index within the set]. */
  private readonly slots: [number, number][] = [];

  constructor(
    assets: PersonAsset[],
    family: Family,
    spots: CrowdSpot[],
    opts: { shadows?: boolean; bounce?: number; uniforms?: CrowdUniforms; behaviours?: Behaviour[]; until?: number } = {},
  ) {
    this.uniforms = opts.uniforms ?? { uTime: { value: 0 }, uExcite: { value: 0.2 }, uLook: { value: new Vector3() } };
    this.bounce = opts.bounce ?? 0;
    this.until = opts.until ?? Infinity;
    const behaviours = opts.behaviours ?? BEHAVIOURS;
    const per = assets.map(() => [] as CrowdSpot[]);
    const perIdx = assets.map(() => [] as number[]);
    spots.forEach((s, i) => {
      const a = (s.model ?? (Math.random() < 0.78 ? 0 : 1)) % assets.length;
      per[a].push(s);
      perIdx[a].push(i);
    });
    assets.forEach((asset, ai) => {
      const list = per[ai];
      if (!list.length) return;
      const fam = asset.families[family];
      const set: Group3 = { asset, family, lods: [], matrices: [], cloth: [], info: [], pos: [] };
      perIdx[ai].forEach((spot, k) => (this.slots[spot] = [this.sets.length, k]));
      for (const s of list) {
        const sc = (s.scale ?? 1) * (0.94 + Math.random() * 0.1);
        _q.setFromEuler(_e.set(0, s.yaw, 0));
        _m.compose(_p.set(s.x, s.y + fam.lift * sc, s.z), _q, _s.set(sc, sc, sc));
        set.matrices.push(_m.clone());
        set.pos.push(new Vector3(s.x, s.y, s.z));
        set.cloth.push(pickThobe());
        const b = behaviours[(Math.random() * behaviours.length) | 0];
        set.info.push([Math.random(), Math.random() < 0.55 ? 0 : 1, BEHAVIOURS.indexOf(b), Math.random()]);
      }
      const material = this.material(asset, fam.pivot);
      const depth = opts.shadows ? this.depthMaterial(fam.pivot) : undefined;
      fam.lods.forEach((geo, li) => {
        const n = list.length;
        const mesh = new InstancedMesh(geo, material, n);
        const cloth = new InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(DynamicDrawUsage);
        const info = new InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(DynamicDrawUsage);
        mesh.geometry = shareGeometry(geo); // instanced attributes are per mesh
        mesh.geometry.setAttribute('aCloth', cloth);
        mesh.geometry.setAttribute('aInfo', info);
        mesh.instanceMatrix.setUsage(DynamicDrawUsage);
        mesh.castShadow = !!opts.shadows;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        mesh.count = 0;
        if (mesh.castShadow) mesh.customDepthMaterial = depth;
        this.group.add(mesh);
        set.lods.push({ mesh, cloth, info });
      });
      this.sets.push(set);
    });
    // with no camera yet, put everyone in the cheapest LOD
    this.rebucket(new Vector3(1e6, 0, 0), true);
  }

  /** Material shared by one person model's LOD meshes: their texture + clothing tint + pose blending. */
  private material(asset: PersonAsset, pivot: Vector3): MeshStandardMaterial {
    const m = new MeshStandardMaterial({
      map: asset.map,
      normalMap: asset.normalMap,
      roughnessMap: asset.roughnessMap,
      roughness: 0.9,
      metalness: 0,
    });
    m.onBeforeCompile = (sh) => this.inject(sh, pivot, true);
    m.customProgramCacheKey = () => 'crowd-v1';
    return m;
  }

  private depthMaterial(pivot: Vector3): MeshDepthMaterial {
    const m = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
    m.onBeforeCompile = (sh) => this.inject(sh, pivot, false);
    m.customProgramCacheKey = () => 'crowd-depth-v1';
    return m;
  }

  private inject(sh: WebGLProgramParametersWithUniforms, pivot: Vector3, colour: boolean) {
    sh.uniforms.uTime = this.uniforms.uTime;
    sh.uniforms.uExcite = this.uniforms.uExcite;
    sh.uniforms.uLook = this.uniforms.uLook;
    sh.uniforms.uPivot = { value: pivot };
    sh.uniforms.uBounce = { value: this.bounce };
    sh.vertexShader =
      /* glsl */ `
      uniform float uTime;
      uniform float uExcite;
      uniform vec3 uLook;
      uniform vec3 uPivot;
      uniform float uBounce;
      attribute vec3 aD1;
      attribute vec3 aD2;
      attribute vec3 aD3;
      attribute vec2 aMask;
      attribute vec3 aCloth;
      attribute vec4 aInfo; // seed, plain ghutra, behaviour, phase
      varying vec3 vCloth;
      varying float vBody;
      varying float vGhutra;
      float crowdAct() {
        float ex = clamp(uExcite, 0.0, 1.4);
        return smoothstep(aInfo.x * 0.8, aInfo.x * 0.8 + 0.3, ex);
      }
      vec3 crowdWeights(float act) {
        float t = uTime * (0.9 + aInfo.w * 0.3) + aInfo.w * 40.0;
        float b = aInfo.z;
        if (b < 0.5) { float c = 0.5 + 0.5 * sin(t * 11.0); return vec3(1.0 - c, 0.0, c) * act; }            // clap
        if (b < 1.5) { float k = 0.62 + 0.38 * sin(t * 4.6); return vec3(1.0 - k, k, 0.0) * act; }          // cheer, fist-pump
        if (b < 2.5) { float k = 0.55 + 0.45 * sin(t * 3.1); return vec3(k * 0.6, (1.0 - k) * 0.8, 0.0) * act; } // wave
        return vec3(0.25 * act, 0.0, 0.0);                                                                      // calm
      }
      float crowdTurn(float act) {
        vec3 ip = vec3(instanceMatrix[3]);
        vec3 fwd = normalize(vec3(instanceMatrix[2]));
        vec3 to = uLook - ip;
        to.y = 0.0;
        float a = atan(fwd.z * to.x - fwd.x * to.z, dot(fwd.xz, to.xz));
        float idle = 0.25 * sin(uTime * 0.31 + aInfo.w * 30.0);
        return clamp(a, -1.15, 1.15) * (0.55 + 0.45 * act) + idle * (1.0 - act);
      }
      vec3 crowdRotY(vec3 p, float a) {
        float c = cos(a), s = sin(a);
        return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z);
      }
      ` + sh.vertexShader;
    sh.vertexShader = sh.vertexShader.replace(
      '#include <begin_vertex>',
      /* glsl */ `
      float cAct = crowdAct();
      vec3 cw = crowdWeights(cAct);
      vec3 transformed = vec3(position) + aD1 * cw.x + aD2 * cw.y + aD3 * cw.z;
      float cTurn = crowdTurn(cAct) * aMask.y;
      transformed = uPivot + crowdRotY(transformed - uPivot, cTurn);
      float hop = max(0.0, sin(uTime * (6.5 + aInfo.w * 2.0) + aInfo.w * 17.0));
      transformed.y += uBounce * cAct * hop * hop * 0.09 * step(0.5, aInfo.z) * step(aInfo.z, 1.5);
      #ifdef USE_ALPHAHASH
        vPosition = vec3( position );
      #endif
      `,
    );
    if (colour) {
      sh.vertexShader = sh.vertexShader.replace(
        '#include <beginnormal_vertex>',
        /* glsl */ `
        vec3 objectNormal = crowdRotY(vec3(normal), crowdTurn(crowdAct()) * aMask.y);
        #ifdef USE_TANGENT
          vec3 objectTangent = vec3( tangent.xyz );
        #endif
        vCloth = aCloth;
        vBody = aMask.x;
        vGhutra = aInfo.y;
        `,
      );
      sh.fragmentShader =
        /* glsl */ `
        varying vec3 vCloth;
        varying float vBody;
        varying float vGhutra;
        ` +
        sh.fragmentShader.replace(
          '#include <map_fragment>',
          /* glsl */ `
          #include <map_fragment>
          {
            vec3 c = diffuseColor.rgb;
            float mx = max(c.r, max(c.g, c.b));
            float mn = min(c.r, min(c.g, c.b));
            float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
            // white cloth: bright and unsaturated (the thobe and the white checks of the shemagh)
            float white = smoothstep(0.32, 0.62, mn) * (1.0 - smoothstep(0.08, 0.22, mx - mn));
            // shemagh red is pinkish (blue above green); skin is orange (green above blue)
            float red = smoothstep(0.1, 0.28, c.r - c.g) * smoothstep(-0.01, 0.04, c.b - c.g);
            vec3 outc = mix(c, vec3(0.86), red * vGhutra);
            outc = mix(outc, vCloth * (0.25 + 0.85 * lum), white * vBody);
            diffuseColor.rgb = outc;
          }
          `,
        );
    }
  }

  /** Spectators near the camera get the detailed mesh; distant ones the simplified ones. */
  private rebucket(cam: Vector3, force = false) {
    if (!force && cam.distanceToSquared(this.lastCam) < 1.5 * 1.5) return;
    this.lastCam.copy(cam);
    const d0 = LOD_DIST[0] * LOD_DIST[0];
    const d1 = LOD_DIST[1] * LOD_DIST[1];
    const d2 = this.until * this.until;
    for (const set of this.sets) {
      const counts = set.lods.map(() => 0);
      set.matrices.forEach((m, i) => {
        const p = set.pos[i];
        const dx = p.x - cam.x;
        const dy = p.y - cam.y;
        const dz = p.z - cam.z;
        const d = dx * dx + dy * dy + dz * dz;
        if (d > d2) return;
        const li = Math.min(set.lods.length - 1, d < d0 ? 0 : d < d1 ? 1 : 2);
        const b = set.lods[li];
        const k = counts[li]++;
        b.mesh.setMatrixAt(k, m);
        const c = set.cloth[i];
        b.cloth.setXYZ(k, c.r, c.g, c.b);
        const inf = set.info[i];
        b.info.setXYZW(k, inf[0], inf[1], inf[2], inf[3]);
      });
      set.lods.forEach((b, li) => {
        b.mesh.count = counts[li];
        b.mesh.visible = counts[li] > 0;
        if (!counts[li]) return;
        b.mesh.instanceMatrix.needsUpdate = true;
        b.cloth.needsUpdate = true;
        b.info.needsUpdate = true;
      });
    }
  }

  /** One person in each level of detail, wherever the camera is: for handing them all to the graphics chip before the race. */
  sample() {
    for (const set of this.sets) for (const { mesh } of set.lods) {
      mesh.count = Math.min(1, set.matrices.length);
      mesh.visible = true;
    }
    this.lastCam.set(1e9, 0, 0); // the next update sorts again
  }

  /** Moves the spectator placed at spots[i] (dynamic crowds, e.g. supporters riding in pickups). Feet at the matrix origin. */
  setMatrix(i: number, m: Matrix4) {
    const slot = this.slots[i];
    if (!slot) return;
    const set = this.sets[slot[0]];
    set.matrices[slot[1]].copy(m);
    set.pos[slot[1]].setFromMatrixPosition(m);
  }

  get size(): number {
    return this.sets.reduce((n, s) => n + s.matrices.length, 0);
  }

  update(time: number, excite: number, look: Vector3, cam: Vector3, dynamic = false) {
    this.uniforms.uTime.value = time;
    this.uniforms.uExcite.value = excite;
    this.uniforms.uLook.value.copy(look);
    this.rebucket(cam, dynamic);
  }
}
