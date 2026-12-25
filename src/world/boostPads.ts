import { AdditiveBlending, CanvasTexture, Color, CylinderGeometry, DoubleSide, Group, Mesh, PlaneGeometry, ShaderMaterial, SRGBColorSpace } from 'three';
import { latToX } from '../config';
import { RING_FRAG, RING_VERT } from '../menu/SelectFx';
import { BOOST, BOOST_LOGOS, boostLateral, type Boost } from '../race/boost';
import { surfaceMaterial, white } from './surfaceFx';
import { reliefMap } from './textures';

const PX = 512;
/** How long the logo takes to vanish once taken, seconds. */
const VANISH = 0.7;
/** Height of the column of light over the logo, metres. */
const SHINE_HEIGHT = 5;

/** A column of gold light: brightest at the sand, with slow streaks around it and bands that climb. */
const SHINE_FRAG = /* glsl */ `
uniform float uTime;
uniform float uAlpha;
uniform vec3 uGold;
varying vec2 vUv;
void main() {
  float fade = pow(1.0 - vUv.y, 1.6);
  float streaks = pow(0.5 + 0.5 * sin(vUv.x * 6.2831853 * 11.0 + uTime * 1.7), 5.0);
  float band = exp(-pow((fract(vUv.y * 1.6 - uTime * 0.7) - 0.5) / 0.09, 2.0));
  float a = fade * (0.34 + 0.3 * streaks + 0.45 * band);
  gl_FragColor = vec4(mix(uGold, vec3(1.0, 0.95, 0.75), band * 0.6), a * min(1.0, uAlpha));
}`;

/** The logo as paint on sand: round, its edge worn away, with grains of sand lying on it. */
function onSand(file: string) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PX;
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  const image = new Image();
  image.onload = () => {
    const c = canvas.getContext('2d')!;
    c.drawImage(image, 0, 0, PX, PX);
    for (let i = 0; i < 5000; i++) {
      c.fillStyle = `rgba(${Math.random() < 0.5 ? '219,165,116' : '176,124,80'},${0.25 + Math.random() * 0.5})`;
      const s = 1 + Math.random() * 3;
      c.fillRect(Math.random() * PX, Math.random() * PX, s, s);
    }
    c.globalCompositeOperation = 'destination-in';
    const fade = c.createRadialGradient(PX / 2, PX / 2, PX * 0.42, PX / 2, PX / 2, PX / 2);
    fade.addColorStop(0, 'rgba(0,0,0,0.92)');
    fade.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = fade;
    c.fillRect(0, 0, PX, PX);
    map.needsUpdate = true;
  };
  image.src = `${import.meta.env.BASE_URL}${file}`;
  return map;
}

/** The stamina logo, painted on the course with the selection's golden ring around it; its top is toward the finish. */
export function boostPad() {
  const group = new Group();
  const flat = (w: number, l: number) => new PlaneGeometry(w, l).rotateX(-Math.PI / 2).rotateY(Math.PI);
  const maps = BOOST_LOGOS.map(onSand);
  // lit, shaded and grained like the floor under it
  const face = surfaceMaterial(maps[0], { grain: 'grain', map: reliefMap(), scale: 0.45 }, 0.96);
  Object.assign(face, { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const logo = new Mesh(white(flat(BOOST.width, BOOST.length)), face);
  logo.position.y = 0.03;
  logo.receiveShadow = true;
  const glow = new ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uAlpha: { value: 1 }, uGold: { value: new Color(1.0, 0.72, 0.26) } },
    vertexShader: RING_VERT,
    fragmentShader: RING_FRAG,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -6,
  });
  // the ring shines at 0.74 of its half-width: just outside the paint
  const ring = new Mesh(flat(BOOST.width / 0.68, BOOST.length / 0.68), glow);
  ring.position.y = 0.035;
  ring.renderOrder = 1;
  // the column has its own strength: the camera rides through it, so it only fades as the ring flares
  const light = { uTime: glow.uniforms.uTime, uAlpha: { value: 1 }, uGold: glow.uniforms.uGold };
  const shine = new Mesh(
    new CylinderGeometry(1, 1, SHINE_HEIGHT, 48, 1, true).translate(0, SHINE_HEIGHT / 2, 0),
    new ShaderMaterial({ uniforms: light, vertexShader: RING_VERT, fragmentShader: SHINE_FRAG, transparent: true, depthWrite: false, side: DoubleSide }),
  );
  shine.scale.set(BOOST.width * 0.56, 1, BOOST.length * 0.56);
  shine.renderOrder = 2;
  group.add(logo, ring, shine);
  /** 0 while it lies there, 1 once it is gone. */
  let gone = 0;
  return {
    group,
    /** For a race of `distance` metres, with the finish line at z = 0. */
    place(boost: Boost, distance: number) {
      face.map = maps[boost.logo];
      group.position.set(latToX(boostLateral(boost)), 0, (BOOST.at - 1) * distance);
    },
    /** `taken`: this screen's rider has it, so it flares up and vanishes. */
    update(dt: number, taken: boolean) {
      glow.uniforms.uTime.value += dt;
      gone = taken ? Math.min(1, gone + dt / VANISH) : 0;
      const flare = Math.sin(gone * Math.PI);
      glow.uniforms.uAlpha.value = (1 - gone) * (1 + 2 * flare);
      face.opacity = 1 - gone;
      logo.scale.setScalar(1 + 0.6 * gone);
      ring.scale.setScalar(1 + 1.4 * gone);
      light.uAlpha.value = Math.max(0, 1 - 2.5 * gone);
      shine.scale.y = 1 + gone;
      logo.visible = ring.visible = shine.visible = gone < 1;
    },
  };
}
