import {
  CapsuleGeometry,
  Color,
  DirectionalLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { VENUE } from '../config';
import { Crowd, pickThobe, type CrowdSpot, type CrowdUniforms } from '../people/Crowd';
import type { PersonAsset } from '../people/PeopleAsset';
import { Performers } from '../people/Performers';
import { QUALITY, type Quality } from '../settings';
import { Z0, Z1, buildSurfaces, distanceSigns, finishGantry, hoardings, rails, startGate } from './course';
import { buildEnvironment, type Environment } from './environment';
import { billboards } from './billboards';
import { farRanges } from './ranges';
import { buildGround, mountains } from './terrain';
import { buildVegetation } from './vegetation';
import { buildVenue, performerSpots, planterSpots } from './venue';
import { SURFACE_UNIFORMS, setNormalMaps } from './surfaceFx';
import type { Surfaces } from './surfaces';

export interface WorldAssets {
  surfaces: Promise<Surfaces>;
  people: PersonAsset[];
  palm: GLTF | null;
  bushLarge: GLTF | null;
  bushes: GLTF | null;
  rifle: GLTF | null;
}

export interface World {
  sun: DirectionalLight;
  env: Environment;
  /** Big-screen face; Game puts the live feed on it. */
  screen: Mesh<PlaneGeometry, MeshBasicMaterial>;
  /** Shared by every crowd: time, excitement, where heads turn. */
  crowd: CrowdUniforms;
  /** Render the baked static shadows (call once the world is in place). */
  bakeShadows(): void;
  /** Live Graphics change. */
  setQuality(quality: Quality): void;
  /** Move the start gantry and booms to the start line of the chosen distance. */
  setStart(z: number): void;
  openBarrier(): void;
  resetBarrier(): void;
  /**
   * @param focus centre of the action (shadow box, heads turn toward it)
   * @param excite 0..1 crowd excitement
   * @param shadowRadius half-size of the sun's shadow box for this shot
   * @param cam camera position (crowd level of detail)
   */
  update(dt: number, time: number, focus: Vector3, excite: number, shadowRadius: number, cam: Vector3): void;
}

export async function buildWorld(
  scene: Scene, renderer: WebGLRenderer, assets: WorldAssets, quality: Quality, dancers: boolean,
  checkpoint: (fraction: number) => Promise<void>,
): Promise<World> {
  await checkpoint(0.84);
  const q = QUALITY[quality];
  const env = buildEnvironment(scene, renderer, quality);

  // ground, course, roads; berms only where nothing is built beside the road
  const statics: Object3D[] = [];
  const add = (...objs: Object3D[]) => {
    scene.add(...objs);
    statics.push(...objs);
  };
  await checkpoint(0.85);
  add(...rails(), finishGantry(), ...hoardings(), ...distanceSigns());
  const gate = startGate();
  scene.add(gate.group);

  // stands, majlis, apron, screen, roadside billboards
  await checkpoint(0.87);
  const venue = buildVenue(q.crowdDensity);
  add(venue.root, ...billboards());

  // palms, scrub, gardens, acacias
  const veg = buildVegetation(assets, planterSpots(), q.scenery);
  add(...veg.objects);

  // spectators: seated in the stands, standing on the apron, at the majlis and around the car park
  const crowd: CrowdUniforms = { uTime: { value: 0 }, uExcite: { value: 0.2 }, uLook: { value: new Vector3() } };
  const crowds: Crowd[] = [];
  if (assets.people.length) {
    crowds.push(new Crowd(assets.people, 'sit', venue.seats, { uniforms: crowd }));
    crowds.push(new Crowd(assets.people, 'stand', venue.standing, { uniforms: crowd, shadows: true, bounce: 0.1 }));
    crowds.forEach((c) => add(c.group));
  } else {
    add(capsuleCrowd([...venue.seats, ...venue.standing]));
  }
  // everything above stands still: its shadows go in the baked map (the start gate, the razfa troupe,
  // camels and cars stay in the live one)
  await checkpoint(0.89);
  const surfaces = await assets.surfaces;
  add(...mountains(surfaces.rocks), ...farRanges(surfaces.terrain.ranges, quality === 'low' ? 0.6 : 1));
  add(buildGround(surfaces), ...buildSurfaces(surfaces, {
    left: [[Z0, VENUE.area.z0 - 4], [VENUE.area.z1 + 4, Z1]],
    right: [[Z0, VENUE.screen.z - 14], [VENUE.park.z1 + 12, Z1]],
  }));
  await checkpoint(0.91);
  env.markStatic(statics);
  setNormalMaps(q.normalMaps);
  SURFACE_UNIFORMS.uMirage.value = q.effects ? 1 : 0;

  let excite = 0.2;
  // razfa troupe with rifles in front of the majlis
  // (low quality keeps the front line and the soloists)
  const spots = performerSpots().filter((s) => q.crowdDensity > 0.5 || s.role === 'solo' || s.row === 0);
  const troupe = dancers && assets.people.length ? new Performers(assets.people[0], assets.rifle, spots) : null;
  if (troupe) scene.add(troupe.group);

  return {
    sun: env.sun,
    env,
    screen: venue.screen,
    crowd,
    bakeShadows() {
      env.bake();
    },
    setQuality(quality) {
      const p = QUALITY[quality];
      env.setQuality(p);
      setNormalMaps(p.normalMaps);
      SURFACE_UNIFORMS.uMirage.value = p.effects ? 1 : 0;
    },
    setStart(z) {
      gate.group.position.z = z;
    },
    openBarrier() {
      gate.open();
    },
    resetBarrier() {
      gate.reset();
    },
    update(dt, time, focus, target, radius, cam) {
      env.update(time, focus, radius);
      gate.update(dt);
      venue.wind.value = time;
      veg.time.value = time;
      SURFACE_UNIFORMS.uMirageTime.value = time;
      excite += (target - excite) * Math.min(1, dt * 2);
      for (const c of crowds) c.update(time, excite, focus, cam);
      troupe?.update(time, excite, cam, focus);
    },
  };
}

/** Only used when the person GLBs failed to load: simple robed figures so the venue isn't empty. */
function capsuleCrowd(spots: CrowdSpot[]): Object3D {
  const root = new Object3D();
  const bodies = new InstancedMesh(new CapsuleGeometry(0.21, 0.62, 2, 8), new MeshStandardMaterial({ roughness: 0.85 }), spots.length);
  const heads = new InstancedMesh(new CapsuleGeometry(0.13, 0.08, 2, 8), new MeshStandardMaterial({ roughness: 0.8 }), spots.length);
  const m = new Matrix4();
  const p = new Vector3();
  const s = new Vector3(1, 1, 1);
  const qt = new Quaternion();
  const c = new Color();
  spots.forEach((sp, i) => {
    m.compose(p.set(sp.x, sp.y + 0.52, sp.z), qt, s);
    bodies.setMatrixAt(i, m);
    bodies.setColorAt(i, pickThobe());
    m.compose(p.set(sp.x, sp.y + 1.2, sp.z), qt, s);
    heads.setMatrixAt(i, m);
    heads.setColorAt(i, c.set(Math.random() < 0.5 ? '#f6f4ef' : '#c63a33'));
  });
  bodies.castShadow = heads.castShadow = true;
  root.add(bodies, heads);
  return root;
}
