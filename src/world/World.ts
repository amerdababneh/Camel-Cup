import {
  CapsuleGeometry,
  Color,
  DirectionalLight,
  InstancedMesh,
  Matrix4,
  Group,
  type Mesh,
  MeshStandardMaterial,
  Object3D,
  type PerspectiveCamera,
  Quaternion,
  Vector3,
} from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { VENUE } from '../config';
import { BAKE_LAYER, shadowOnly } from '../util/InstanceField';
import { mergeStill } from '../util/painted';
import { Crowd, pickThobe, type CrowdSpot, type CrowdUniforms } from '../people/Crowd';
import type { PersonAsset } from '../people/PeopleAsset';
import { Performers } from '../people/Performers';
import { QUALITY, type Quality } from '../settings';
import { Z0, Z1, buildSurfaces, distanceSigns, finishGantry, finishLine, hoardings, rails, startGate } from './course';
import type { Environment } from './environment';
import { billboards } from './billboards';
import { farRanges } from './ranges';
import { buildGround, mountains } from './terrain';
import { buildVegetation } from './vegetation';
import { buildVenue, performerSpots, planterSpots } from './venue';
import { setNormalMaps } from './surfaceFx';
import { prepareGround } from './prepareSurfaces';
import type { Surfaces } from './surfaces';
import { repaintGround } from './textures';

export interface WorldAssets {
  surfaces: Promise<Surfaces>;
  people: PersonAsset[];
  palm: GLTF | null;
  bushLarge: GLTF | null;
  bushes: GLTF | null;
  rifle: GLTF | null;
}

export interface World {
  /** Everything but the light and the sky. Hidden until the game shows it. */
  root: Group;
  sun: DirectionalLight;
  env: Environment;
  /** Big-screen face; Game puts the live feed on it. */
  screen: Mesh;
  /** Shared by every crowd: time, excitement, where heads turn. */
  crowd: CrowdUniforms;
  /** Render the baked static shadows (call once the world is in place). */
  bakeShadows(): void;
  /** Calls `draw` with one of everything on show, wherever the camera is: one hidden picture that hands it all to the graphics chip. */
  sample(draw: () => void): void;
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
   * @param camera decides how much detail everything is drawn in
   */
  update(dt: number, time: number, focus: Vector3, excite: number, shadowRadius: number, camera: PerspectiveCamera): void;
}

/** `checkpoint` is awaited between the steps, with what the step before it built. */
export async function buildWorld(
  env: Environment, assets: WorldAssets, quality: Quality, dancers: boolean,
  checkpoint: (fraction: number, built: Object3D[]) => Promise<void>,
): Promise<World> {
  const q = QUALITY[quality];
  const root = new Group();
  root.visible = false;
  let built = 0;
  const step = (fraction: number) => {
    const fresh = root.children.slice(built);
    built = root.children.length;
    return checkpoint(fraction, fresh);
  };
  const statics: Object3D[] = [];
  const add = (...objs: Object3D[]) => {
    root.add(...objs);
    statics.push(...objs);
  };
  await step(0.85);
  const { objects: railObjects, posts } = rails();
  const still = new Group(); // built from many small parts, merged below
  still.add(...railObjects, finishGantry(), finishLine(), ...hoardings(), ...distanceSigns());
  const gate = startGate();
  root.add(gate.group);

  // stands, majlis, apron, screen, roadside billboards
  await step(0.86);
  const venue = buildVenue(q.crowdDensity);
  still.add(venue.root, ...billboards());
  mergeStill(still, (o) => o === venue.screen || o.layers.isEnabled(BAKE_LAYER));
  add(still);

  // palms, scrub, gardens, acacias
  await step(0.87);
  const veg = buildVegetation(assets, planterSpots(), q.scenery, q.view);
  const fields = [posts, ...veg.fields];
  add(...fields.map((f) => f.group), ...veg.shadows);

  // spectators: seated in the stands, standing on the apron, at the majlis and around the car park
  const crowd: CrowdUniforms = { uTime: { value: 0 }, uExcite: { value: 0.2 }, uLook: { value: new Vector3() } };
  const crowds: Crowd[] = [];
  await step(0.88);
  if (assets.people.length) {
    const until = q.view * 1.7;
    crowds.push(new Crowd(assets.people, 'sit', venue.seats, { uniforms: crowd, until }));
    crowds.push(new Crowd(assets.people, 'stand', venue.standing, { uniforms: crowd, bounce: 0.1, until }));
    crowds.forEach((c) => add(c.group));
    add(...shadowOnly(venue.standing.map(({ x, y, z }) => ({ matrix: new Matrix4().makeTranslation(x, y, z) })),
      [new CapsuleGeometry(0.24, 1.2, 1, 6).translate(0, 0.84, 0)]));
  } else {
    add(capsuleCrowd([...venue.seats, ...venue.standing]));
  }
  // everything above stands still: its shadows go in the baked map (the start gate, the razfa troupe,
  // camels and cars stay in the live one)
  await step(0.89);
  // ground, course, roads; berms only where nothing is built beside the road
  const surfaces = await assets.surfaces;
  const simple = quality === 'low';
  add(...mountains(surfaces.land, simple), ...farRanges(surfaces.land, simple));
  add(buildGround(surfaces, simple), ...buildSurfaces(surfaces, {
    left: [[Z0, VENUE.area.z0 - 4], [VENUE.area.z1 + 4, Z1]],
    right: [[Z0, VENUE.screen.z - 14], [VENUE.park.z1 + 12, Z1]],
  }));
  await setNormalMaps(q.normalMaps);
  await step(0.91);
  env.markStatic(statics);

  let excite = 0.2;
  let coarse = simple;
  // razfa troupe with rifles in front of the majlis
  const troupe = dancers && assets.people.length ? new Performers(assets.people[0], assets.rifle, performerSpots(), Math.min(260, q.view)) : null;
  if (troupe) root.add(troupe.group);
  await step(0.92);

  return {
    root,
    sun: env.sun,
    env,
    screen: venue.screen,
    crowd,
    bakeShadows() {
      env.bake();
    },
    sample(draw) {
      const culled: Object3D[] = [];
      root.traverse((o) => {
        if (!o.frustumCulled) return;
        o.frustumCulled = false;
        culled.push(o);
      });
      for (const f of fields) f.sample();
      for (const c of crowds) c.sample();
      if (troupe) troupe.group.visible = true;
      draw();
      for (const o of culled) o.frustumCulled = true;
    },
    setQuality(quality) {
      const p = QUALITY[quality];
      env.setQuality(p);
      void setNormalMaps(p.normalMaps);
      if (coarse && quality !== 'low') {
        coarse = false;
        void prepareGround(false).then(repaintGround);
      }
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
    update(dt, time, focus, target, radius, camera) {
      const cam = camera.position;
      env.update(time, focus, radius);
      for (const f of fields) f.update(camera);
      gate.update(dt);
      venue.wind.value = time;
      veg.time.value = time;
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
