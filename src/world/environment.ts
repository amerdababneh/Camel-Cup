import {
  BackSide,
  Color,
  DirectionalLight,
  Fog,
  HemisphereLight,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PMREMGenerator,
  Scene,
  ShaderChunk,
  SphereGeometry,
  Vector3,
  WebGLRenderer,
  type Mesh as MeshT,
  type Texture,
} from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { COURSE } from '../config';
import { QUALITY, type Quality, type QualityPreset } from '../settings';
import { BAKE_LAYER } from '../util/InstanceField';

export interface Environment {
  sky: Sky;
  sun: DirectionalLight;
  sunDir: Vector3;
  /** Keep the shadow box centred on the action, sized to the shot. */
  update(time: number, focus: Vector3, radius: number): void;
  /** Put these objects' shadows in the baked static map (and keep them out of the live one). */
  markStatic(objects: Object3D[]): void;
  /** Render the static shadow map (once, after the world is built; again after a Graphics change). */
  bake(): void;
  /** Live Graphics change: live shadow map and sky light. */
  setQuality(q: QualityPreset): void;
}

/**
 * Late-afternoon light: the sun stands ahead of the field, over the stands side, low enough that long
 * shadows run back toward the chase camera and the sun sits in the top left of its frame (clear of the HUD
 * bars on wide screens), where the High lens flare catches it.
 */
const SUN_ELEVATION = 17;
const SUN_AZIMUTH = 30;

/** Objects whose shadows are baked live on this layer only (the main cameras enable it too). */
export const STATIC_LAYER = 1;
/** The live shadow camera's extra layer: any layer besides 0 makes three use the shadow camera's own layers. */
const DYNAMIC_SHADOW_LAYER = 3;
/** A layer nothing is on: the live shadow map draws nothing (Low). */
const EMPTY_LAYER = 31;

/**
 * Two shadow maps for one sun. Light 0 is the sun with the live map (moving things); light 1 is a black,
 * zero-intensity light carrying the baked static map. This patch multiplies the sun's light by the baked
 * map too, and skips the pointless shadow lookup for the black light.
 */
function installBakedShadowChunk() {
  const chunk = ShaderChunk.lights_fragment_begin;
  if (chunk.includes('bakedShadow')) return;
  const start = chunk.indexOf('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )');
  const end = chunk.indexOf('#pragma unroll_loop_end', start);
  let dir = chunk.slice(start, end);
  dir = dir.replace(
    'DirectionalLight directionalLight;',
    `DirectionalLight directionalLight;
	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1
	float bakedShadow = receiveShadow ? getShadow( directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowMapSize, directionalLightShadows[ 1 ].shadowIntensity, directionalLightShadows[ 1 ].shadowBias, directionalLightShadows[ 1 ].shadowRadius, vDirectionalShadowCoord[ 1 ] ) : 1.0;
	#else
	float bakedShadow = 1.0;
	#endif`,
  );
  dir = dir.replace(
    '#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )',
    '#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS ) && ( UNROLLED_LOOP_INDEX != 1 )',
  );
  dir = dir.replace(
    'RE_Direct( directLight,',
    `#if UNROLLED_LOOP_INDEX == 0
		directLight.color *= bakedShadow;
		#endif
		RE_Direct( directLight,`,
  );
  ShaderChunk.lights_fragment_begin = chunk.slice(0, start) + dir + chunk.slice(end);
}

/**
 * Image-based light from a cloudless copy of the sky over warm sand. The sun disc and its bright
 * halo are left out: the sun is the shadow-casting light, and leaving it in the environment too
 * lights the shadowed side as well and washes the shadows out.
 */
function skyLight(renderer: WebGLRenderer, sky: Sky): Texture {
  const scene = new Scene();
  sky.material.uniforms.showSunDisc.value = 0;
  sky.material.uniforms.mieCoefficient.value = 0.0015;
  scene.add(sky);
  // the lower half is sunlit sand, as bright as the sand really is: its warm bounce lights the shaded
  // sides and bellies of camels, people and cars, which otherwise take only the sky's cool light and
  // look cut out and pasted onto the ground
  const ground = new Mesh(
    new SphereGeometry(40, 32, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
    new MeshBasicMaterial({ color: new Color('#d2a07a').multiplyScalar(2.3), side: BackSide }),
  );
  ground.position.y = -1;
  scene.add(ground);
  const pmrem = new PMREMGenerator(renderer);
  const { texture } = pmrem.fromScene(scene, 0.02);
  pmrem.dispose();
  return texture;
}

export function buildEnvironment(scene: Scene, renderer: WebGLRenderer, quality: Quality): Environment {
  const sunDir = new Vector3().setFromSphericalCoords(1, MathUtils.degToRad(90 - SUN_ELEVATION), MathUtils.degToRad(SUN_AZIMUTH));
  const makeSky = (clouds: number) => {
    const sky = new Sky();
    sky.scale.setScalar(15000);
    const u = sky.material.uniforms;
    u.turbidity.value = 2.7;
    u.rayleigh.value = 2.2;
    u.mieCoefficient.value = 0.0028;
    u.mieDirectionalG.value = 0.82;
    u.sunPosition.value.copy(sunDir);
    if (u.cloudCoverage) u.cloudCoverage.value = clouds;
    if (u.cloudDensity) u.cloudDensity.value = 0.28;
    return sky;
  };
  const sky = makeSky(0.08);
  scene.add(sky);
  let envMap: Texture | null = null; // made when a quality first asks for it: Low never does
  scene.environmentIntensity = 0.2;

  // haze: desert dust, the red of the mountains it lies in front of. A paler one turns the far view white
  scene.fog = new Fog(new Color('#b5714a'), 500, 6000);

  // fill kept low against the sun so shadows stay dense, as under a clear desert sky
  const hemi = new HemisphereLight('#d7e3ee', '#b87a52', 0.24);
  hemi.groundColor.set('#cf9a6a').multiplyScalar(1.8); // the sand's bounce, stronger than the sky's fill
  scene.add(hemi);
  installBakedShadowChunk();
  const sun = new DirectionalLight('#ffdab0', 7.6);
  sun.castShadow = true;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 900;
  sun.shadow.bias = -0.00035;
  sun.shadow.normalBias = 0.035;
  scene.add(sun, sun.target);
  let shadowR = 0;

  // the baked map: one long box over the whole course and venue, aligned with the course in light space
  const baked = new DirectionalLight('#000000', 0);
  baked.castShadow = true;
  baked.shadow.autoUpdate = false;
  baked.shadow.camera.layers.set(STATIC_LAYER);
  baked.shadow.camera.layers.enable(BAKE_LAYER);
  baked.shadow.normalBias = 0.12;
  baked.shadow.bias = -0.00004;
  const zMid = (COURSE.zMin + COURSE.zMax) / 2;
  const centre = new Vector3(0, 0, zMid);
  baked.target.position.copy(centre);
  baked.position.copy(centre).addScaledVector(sunDir, 2000);
  const bc = baked.shadow.camera;
  const along = new Vector3(0, 0, 1);
  bc.up.copy(along).addScaledVector(sunDir, -along.dot(sunDir)).normalize();
  bc.position.copy(baked.position);
  bc.lookAt(centre);
  bc.updateMatrixWorld();
  const inv = bc.matrixWorld.clone().invert();
  const lo = new Vector3(Infinity, Infinity, Infinity);
  const hi = new Vector3(-Infinity, -Infinity, -Infinity);
  for (const x of [-80, 80]) {
    for (const y of [0, 24]) {
      for (const z of [COURSE.zMin - 10, COURSE.zMax + 10]) {
        const p = new Vector3(x, y, z).applyMatrix4(inv);
        lo.min(p);
        hi.max(p);
      }
    }
  }
  bc.left = lo.x;
  bc.right = hi.x;
  bc.bottom = lo.y;
  bc.top = hi.y;
  bc.near = Math.max(1, -hi.z - 20);
  bc.far = -lo.z + 20;
  bc.updateProjectionMatrix();
  scene.add(baked, baked.target);
  const maxTex = renderer.capabilities.maxTextureSize;

  const setMapSize = (light: DirectionalLight, w: number, h: number) => {
    if (light.shadow.mapSize.x === w && light.shadow.mapSize.y === h) return;
    light.shadow.mapSize.set(w, h);
    light.shadow.map?.dispose();
    light.shadow.map = null;
  };

  const env: Environment = {
    sky,
    sun,
    sunDir,
    markStatic(objects) {
      for (const root of objects) {
        root.traverse((o) => {
          if ((o as MeshT).isMesh && o.castShadow && !o.layers.isEnabled(BAKE_LAYER)) o.layers.set(STATIC_LAYER);
        });
      }
    },
    bake() {
      baked.shadow.needsUpdate = true;
    },
    setQuality(q) {
      // live map: camels, jockeys and cars only; none on Low (blob shadows under them instead)
      if (q.shadowMap > 0) {
        setMapSize(sun, q.shadowMap, q.shadowMap);
        sun.shadow.camera.layers.set(0);
        sun.shadow.camera.layers.enable(DYNAMIC_SHADOW_LAYER);
        sun.shadow.autoUpdate = true;
      } else {
        setMapSize(sun, 16, 16);
        sun.shadow.camera.layers.set(EMPTY_LAYER);
        sun.shadow.autoUpdate = false;
        sun.shadow.needsUpdate = true; // one empty render: an unrendered map would read as full shadow
      }
      sun.shadow.radius = q.shadowSoftness;
      baked.shadow.radius = q.shadowSoftness + 1;
      const along = Math.min(maxTex, q.bakedMap);
      setMapSize(baked, Math.min(maxTex, along / 8), along);
      baked.shadow.needsUpdate = true;
      // Low: no image-based sky light (cheaper shading), a brighter flat fill instead
      scene.environment = q.skyLight ? (envMap ??= skyLight(renderer, makeSky(0))) : null;
      hemi.intensity = q.skyLight ? 0.24 : 0.62;
    },
    update(time, focus, radius) {
      sun.target.position.copy(focus);
      sun.position.copy(focus).addScaledVector(sunDir, 450);
      sun.target.updateMatrixWorld();
      if (radius !== shadowR) {
        shadowR = radius;
        const sc = sun.shadow.camera;
        sc.left = sc.bottom = -radius;
        sc.right = sc.top = radius;
        sc.updateProjectionMatrix();
      }
      const u = sky.material.uniforms;
      if (u.time) u.time.value = time;
    },
  };
  env.setQuality(QUALITY[quality]);
  return env;
}
