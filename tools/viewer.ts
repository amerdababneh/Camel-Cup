/**
 * Dev-only asset lab: http://localhost:5173/tools/viewer.html
 *   ?mode=camel   rigged camel with live gait tuning
 *   ?mode=models&f=camel,fahad   raw GLBs side by side
 */
import { AmbientLight, Box3, Color, DirectionalLight, GridHelper, Group, HemisphereLight, Mesh, PerspectiveCamera, PlaneGeometry, MeshStandardMaterial, Scene, SRGBColorSpace, Vector3, WebGLRenderer, ACESFilmicToneMapping, PCFSoftShadowMap } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import GUI from 'three/addons/libs/lil-gui.module.min.js';
import { MODELS } from '../src/assets/manifest';
import { prepareCamel } from '../src/camel/CamelAsset';
import { GAIT, GltfCamel } from '../src/camel/GltfCamel';
import { Crowd, type CrowdSpot } from '../src/people/Crowd';
import { preparePerson } from '../src/people/PeopleAsset';

const q = new URLSearchParams(location.search);
const mode = q.get('mode') ?? 'camel';
const renderer = new WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.outputColorSpace = SRGBColorSpace;
renderer.toneMapping = ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);
const scene = new Scene();
scene.background = new Color('#9fb3c8');
const cam = new PerspectiveCamera(38, innerWidth / innerHeight, 0.05, 500);
cam.position.set(5.5, 2.2, 3.5);
const ctl = new OrbitControls(cam, renderer.domElement);
ctl.target.set(0, 1.2, 0);
scene.add(new HemisphereLight('#e8eef5', '#b07a50', 1.1), new AmbientLight('#ffffff', 0.2));
const sun = new DirectionalLight('#fff3df', 3);
sun.position.set(4, 7, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = sun.shadow.camera.bottom = -4;
sun.shadow.camera.right = sun.shadow.camera.top = 4;
scene.add(sun);
const floor = new Mesh(new PlaneGeometry(40, 40).rotateX(-Math.PI / 2), new MeshStandardMaterial({ color: '#c08a60', roughness: 1 }));
floor.receiveShadow = true;
scene.add(floor, new GridHelper(20, 20, '#5a3a20', '#8a5a3a'));
const info = document.getElementById('info')!;
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const gui = new GUI();
const w = window as unknown as Record<string, unknown>;
w.scene = scene;
w.cam = cam;
w.ctl = ctl;

let tick: (dt: number) => void = () => {};

if (mode === 'camel') {
  const gltf = await loader.loadAsync(MODELS.camel.url);
  const t0 = performance.now();
  const asset = (await prepareCamel(gltf))!;
  info.textContent = `prepared in ${(performance.now() - t0).toFixed(0)} ms · nose ${asset.nose.toFixed(2)} · length ${asset.length.toFixed(2)}`;
  const camel = new GltfCamel(asset, { number: 7, coat: '#c49264', cloth: '#d32f2f', accent: '#ffd54f' });
  scene.add(camel.root);
  w.camel = camel;
  w.asset = asset;
  const st = { speed: 12, effort: 0.9, timeScale: 1, follow: false };
  w.st = st;
  gui.add(st, 'speed', 0, 16, 0.1);
  gui.add(st, 'effort', 0, 1, 0.01);
  gui.add(st, 'timeScale', 0, 1, 0.01);
  gui.add(st, 'follow');
  gui.add({ urge: () => camel.urge() }, 'urge');
  const gf = gui.addFolder('Gait').close();
  for (const [k, v] of Object.entries(GAIT)) {
    if (Array.isArray(v)) {
      const pair = v as unknown as Record<string, number>;
      gf.add(pair, '0', -1, 3, 0.01).name(`${k}[pace]`);
      gf.add(pair, '1', -1, 3, 0.01).name(`${k}[gallop]`);
    } else gf.add(GAIT as unknown as Record<string, number>, k, -1, 20, 0.01);
  }
  tick = (dt) => {
    camel.update(dt * st.timeScale, st.speed, st.effort);
    if (st.follow) {
      camel.root.position.z += st.speed * dt * st.timeScale;
      ctl.target.set(0, 1.2, camel.root.position.z);
    }
  };
} else if (mode === 'crowd') {
  const t0 = performance.now();
  const [fa, om] = await Promise.all([loader.loadAsync(MODELS.fahad.url), loader.loadAsync(MODELS.omar.url)]);
  const people = [(await preparePerson(fa, 'fahad', 1.74))!, (await preparePerson(om, 'omar', 1.42))!];
  info.textContent = `people prepared in ${(performance.now() - t0).toFixed(0)} ms; LOD tris: ${people.map((p) => p.families.stand.lods.map((g) => g.index!.count / 3).join('/')).join(' · ')}`;
  const standSpots: CrowdSpot[] = [];
  const sitSpots: CrowdSpot[] = [];
  for (let i = 0; i < 8; i++) for (let j = 0; j < 4; j++) standSpots.push({ x: i * 0.8 - 3, y: 0, z: -j * 0.9, yaw: 0 });
  for (let i = 0; i < 8; i++) for (let j = 0; j < 3; j++) sitSpots.push({ x: i * 0.8 - 3, y: 0.45 + j * 0.5, z: -5 - j * 1.0, yaw: 0 });
  const uni = { uTime: { value: 0 }, uExcite: { value: 0.2 }, uLook: { value: new Vector3() } };
  const standing = new Crowd(people, 'stand', standSpots, { shadows: true, bounce: 1, uniforms: uni });
  const sitting = new Crowd(people, 'sit', sitSpots, { uniforms: uni });
  scene.add(standing.group, sitting.group);
  cam.position.set(0, 2.2, 6);
  ctl.target.set(0, 1, -2);
  const st = { excite: 0.8, lookX: 0, lookZ: 10, lod: 0 };
  w.st = st;
  gui.add(st, 'excite', 0, 1.4, 0.01);
  gui.add(st, 'lookX', -30, 30, 0.1);
  gui.add(st, 'lookZ', -30, 30, 0.1);
  gui.add(st, 'lod', 0, 2, 1);
  let time = 0;
  tick = (dt) => {
    time += dt;
    const fake = new Vector3(0, 0, [0, 30, 100][st.lod]);
    standing.update(time, st.excite, new Vector3(st.lookX, 0, st.lookZ), st.lod ? fake : cam.position, true);
    sitting.update(time, st.excite, new Vector3(st.lookX, 0, st.lookZ), st.lod ? fake : cam.position, true);
  };
} else {
  const files = (q.get('f') ?? 'camel').split(',') as (keyof typeof MODELS)[];
  let x = 0;
  for (const f of files) {
    const g = await loader.loadAsync(MODELS[f].url);
    const root = new Group();
    root.add(g.scene);
    root.position.x = x;
    x += 1.2;
    scene.add(root);
    const box = new Box3().setFromObject(g.scene, true);
    info.textContent += `${f}: size ${box.getSize(new Vector3()).toArray().map((v) => v.toFixed(3))}\n`;
  }
}

let last = performance.now();
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  tick(dt);
  ctl.update();
  renderer.render(scene, cam);
});
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  cam.aspect = innerWidth / innerHeight;
  cam.updateProjectionMatrix();
});
