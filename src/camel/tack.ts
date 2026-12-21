import {
  BoxGeometry,
  CanvasTexture,
  CylinderGeometry,
  Group,
  Material,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/**
 * Saddle-blanket texture. Canvas x runs front → back along the camel, canvas y runs from the left
 * hem, over the spine, to the right hem; the number is painted on both flanks, mirrored so it reads
 * the right way round from each side.
 */
export function blanketTexture(num: number, cloth: string, accent: string, seatU = 0.55): CanvasTexture {
  const W = 512;
  const H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = cloth;
  g.fillRect(0, 0, W, H);
  // woven texture: fine cross-hatching
  g.globalAlpha = 0.025;
  g.strokeStyle = '#000';
  g.lineWidth = 1;
  for (let i = 0; i < W; i += 4) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i, H);
    g.stroke();
  }
  g.globalAlpha = 0.015;
  g.strokeStyle = '#fff';
  for (let j = 0; j < H; j += 4) {
    g.beginPath();
    g.moveTo(0, j);
    g.lineTo(W, j);
    g.stroke();
  }
  g.globalAlpha = 1;
  // hems: a broad accent band and a thin pinstripe, plus front/back binding
  g.fillStyle = accent;
  g.fillRect(0, 0, W, 26);
  g.fillRect(0, H - 26, W, 26);
  g.fillRect(0, 36, W, 6);
  g.fillRect(0, H - 42, W, 6);
  g.fillRect(0, 0, 14, H);
  g.fillRect(W - 14, 0, 14, H);
  // (no pattern along the spine: folded over the narrow ridge of the hump, small motifs there split into
  // half-shapes on each side and read as broken geometry)
  // girth strap under the robot's saddle, running down both flanks
  const gx = seatU * W;
  g.fillStyle = '#3b2616';
  g.fillRect(gx - 13, 0, 26, H);
  g.fillStyle = accent;
  g.fillRect(gx - 13, 0, 4, H);
  g.fillRect(gx + 9, 0, 4, H);
  // number roundels on both flanks
  const roundel = (cy: number, sx: number, sy: number) => {
    g.save();
    g.translate(W * 0.425, cy);
    g.scale(sx, sy);
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.ellipse(0, 0, 62, 40, 0, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = 8;
    g.strokeStyle = accent;
    g.stroke();
    g.fillStyle = '#121212';
    g.font = 'bold 76px "Barlow Condensed", Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.scale(1, 0.65);
    g.fillText(String(num), 0, 5, 107);
    g.restore();
  };
  roundel(H * 0.18, 1, -1); // left flank: canvas y grows toward the spine, so flip vertically
  roundel(H * 0.82, -1, 1); // right flank: front is toward canvas x = 0, so flip horizontally
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const geo = {
  box: new BoxGeometry(1, 1, 1),
  ball: new SphereGeometry(1, 14, 10),
  rbox: new RoundedBoxGeometry(1, 1, 1, 3, 0.18),
  cyl: new CylinderGeometry(1, 1, 1, 10),
  torus: new TorusGeometry(1, 0.09, 6, 28),
};

export interface Jockey {
  group: Group;
  /** Whip pivot: rotate about X. */
  whip: Group;
  materials: Material[];
}

/**
 * Robot jockey on a small saddle, as used in Gulf racing: a friendly two-block robot. A white rounded body
 * with a panel in the owner's colours and a glowing eye strip, a smaller head block in silks with a pale visor
 * and glowing eyes, a ball-topped stick and a thin radio aerial, and a motorised whip arm.
 */
export function buildJockey(cloth: string, accent: string): Jockey {
  const root = new Group();
  // built at nominal size, then shown larger and raised so it stands clear of the saddle cloth
  const group = new Group();
  group.scale.setScalar(1.5);
  group.position.y = 0.005;
  root.add(group);
  const silk = new MeshStandardMaterial({ color: cloth, roughness: 0.3 });
  const trim = new MeshStandardMaterial({ color: accent, roughness: 0.34 });
  const shell = new MeshStandardMaterial({ color: '#f1f2f4', roughness: 0.2 });
  const visor = new MeshStandardMaterial({ color: '#d9dde2', roughness: 0.12, metalness: 0.2 });
  const glow = new MeshStandardMaterial({ color: '#8ff7ff', emissive: '#3fe6ff', emissiveIntensity: 1.8, roughness: 0.2 });
  const dark = new MeshStandardMaterial({ color: '#1d1d1f', roughness: 0.5, metalness: 0.3 });
  const leather = new MeshStandardMaterial({ color: '#4a2f1d', roughness: 0.8 });
  const metal = new MeshStandardMaterial({ color: '#b8bcc2', roughness: 0.3, metalness: 0.9 });
  const add = (g: BufferGeometry, m: Material, p: [number, number, number], s: [number, number, number], r: [number, number, number] = [0, 0, 0]) => {
    const mesh = new Mesh(g, m);
    mesh.position.set(...p);
    mesh.scale.set(...s);
    mesh.rotation.set(...r);
    mesh.castShadow = true;
    group.add(mesh);
    return mesh;
  };
  add(geo.ball, leather, [0, 0.02, 0], [0.24, 0.07, 0.23]); // saddle cushion, sits into the blanket
  add(geo.box, trim, [0, 0.07, 0], [0.4, 0.014, 0.07]); // girth strap over the cushion
  add(geo.box, dark, [0, 0.09, -0.01], [0.17, 0.05, 0.18]); // motor housing
  // body block: white shell, coloured panels front and back, glowing eye strip on the front
  add(geo.rbox, shell, [0, 0.18, 0], [0.25, 0.16, 0.21]);
  add(geo.rbox, silk, [0.035, 0.18, 0.1], [0.15, 0.12, 0.03]);
  add(geo.rbox, silk, [0, 0.18, -0.1], [0.2, 0.12, 0.03]);
  add(geo.box, glow, [-0.075, 0.19, 0.106], [0.055, 0.018, 0.01]);
  add(geo.box, trim, [0, 0.105, 0], [0.255, 0.018, 0.215]); // accent band at the base
  // head block: silks, pale visor, glowing eyes
  add(geo.rbox, silk, [0.01, 0.335, -0.02], [0.2, 0.13, 0.16]);
  add(geo.rbox, visor, [0.01, 0.335, 0.06], [0.15, 0.075, 0.02]);
  add(geo.box, glow, [0.01, 0.34, 0.072], [0.07, 0.016, 0.008]);
  add(geo.box, trim, [0.01, 0.405, -0.02], [0.12, 0.012, 0.1]); // accent stripe on the crown
  // ball-topped stick at the front corner, thin radio aerial behind
  add(geo.cyl, dark, [-0.085, 0.37, 0.06], [0.012, 0.36, 0.012]);
  add(geo.ball, shell, [-0.085, 0.565, 0.06], [0.035, 0.035, 0.035]);
  add(geo.cyl, dark, [0.07, 0.56, -0.08], [0.004, 0.32, 0.004]);
  add(geo.ball, dark, [0.07, 0.72, -0.08], [0.01, 0.01, 0.01]);
  // the saddle cushion and girth stay at true size, under the camel's cloth
  const [cushion, girth] = group.children;
  root.add(cushion, girth);
  const whip = new Group();
  whip.position.set(-0.15, 0.26, 0.0);
  const rod = new Mesh(geo.cyl, dark);
  rod.scale.set(0.007, 0.58, 0.007);
  rod.position.y = 0.26;
  rod.castShadow = true;
  const hub = new Mesh(geo.cyl, metal);
  hub.scale.set(0.03, 0.03, 0.03);
  hub.rotation.z = Math.PI / 2;
  whip.add(rod, hub);
  group.add(whip);
  return { group: root, whip, materials: [silk, trim, shell, visor, glow, dark, leather, metal] };
}

/**
 * Noseband, crown strap and cheek pieces in the accent colour, plus tassels. Built in model
 * coordinates (rings around the head at the given centres).
 */
export function buildHalter(accent: string, nose: Vector3, noseR: [number, number], crown: Vector3, crownR: [number, number]) {
  const group = new Group();
  const mat = new MeshStandardMaterial({ color: accent, roughness: 0.6 });
  const tassel = new MeshStandardMaterial({ color: accent, roughness: 0.95 });
  const ring = (c: Vector3, r: [number, number]) => {
    const m = new Mesh(geo.torus, mat);
    m.position.copy(c);
    m.scale.set(r[0], r[1], 0.12);
    m.castShadow = true;
    group.add(m);
  };
  ring(nose, noseR);
  ring(crown, crownR);
  for (const sx of [1, -1]) {
    const a = new Vector3(noseR[0] * sx, nose.y, nose.z);
    const b = new Vector3(crownR[0] * 0.95 * sx, crown.y - crownR[1] * 0.25, crown.z);
    const strap = new Mesh(geo.cyl, mat);
    strap.position.copy(a).lerp(b, 0.5);
    strap.scale.set(0.009, a.distanceTo(b), 0.009);
    strap.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), b.clone().sub(a).normalize());
    const t = new Mesh(geo.ball, tassel);
    t.position.set(b.x * 1.08, b.y - 0.07, b.z + 0.02);
    t.scale.set(0.03, 0.075, 0.03);
    group.add(strap, t);
  }
  const pom = new Mesh(geo.ball, tassel);
  pom.position.set(0, crown.y + crownR[1] + 0.02, crown.z);
  pom.scale.setScalar(0.04);
  group.add(pom);
  return { group, materials: [mat, tassel] };
}
