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
  g.globalAlpha = 0.06;
  g.strokeStyle = '#000';
  g.lineWidth = 1;
  for (let i = 0; i < W; i += 4) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i, H);
    g.stroke();
  }
  g.globalAlpha = 0.04;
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
    g.translate(W * 0.47, cy);
    g.scale(sx, sy);
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.ellipse(0, 0, 70, 62, 0, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = 8;
    g.strokeStyle = accent;
    g.stroke();
    g.fillStyle = '#121212';
    g.font = 'bold 92px "Barlow Condensed", Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(num), 0, 6);
    g.restore();
  };
  roundel(H * 0.15, 1, -1); // left flank: canvas y grows toward the spine, so flip vertically
  roundel(H * 0.85, -1, 1); // right flank: front is toward canvas x = 0, so flip horizontally
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const geo = {
  box: new BoxGeometry(1, 1, 1),
  ball: new SphereGeometry(1, 14, 10),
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
 * Robot jockey on a small saddle, as used in Gulf racing since 2005: a remote-controlled box with
 * a cap, silks in the owner's colours, an antenna, and a motorised whip arm.
 */
export function buildJockey(cloth: string, accent: string): Jockey {
  const group = new Group();
  const silk = new MeshStandardMaterial({ color: cloth, roughness: 0.55 });
  const trim = new MeshStandardMaterial({ color: accent, roughness: 0.45 });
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
  add(geo.box, dark, [0, 0.1, -0.02], [0.16, 0.08, 0.2]); // motor housing
  add(geo.box, silk, [0, 0.25, 0], [0.19, 0.24, 0.13]); // body in silks
  add(geo.box, trim, [0, 0.27, 0.0], [0.195, 0.05, 0.135]); // silks band
  add(geo.cyl, silk, [0.12, 0.33, 0.02], [0.03, 0.12, 0.03], [0, 0, Math.PI / 2]); // shoulders
  add(geo.cyl, silk, [-0.12, 0.33, 0.02], [0.03, 0.12, 0.03], [0, 0, Math.PI / 2]);
  add(geo.ball, trim, [0, 0.43, 0.01], [0.075, 0.07, 0.08]); // cap
  add(geo.box, trim, [0, 0.415, 0.08], [0.1, 0.012, 0.06]); // peak
  add(geo.cyl, dark, [-0.05, 0.47, -0.05], [0.004, 0.32, 0.004]); // antenna
  add(geo.ball, dark, [-0.05, 0.63, -0.05], [0.01, 0.01, 0.01]);
  const whip = new Group();
  whip.position.set(-0.15, 0.33, 0.03);
  const rod = new Mesh(geo.cyl, dark);
  rod.scale.set(0.007, 0.58, 0.007);
  rod.position.y = 0.26;
  rod.castShadow = true;
  const hub = new Mesh(geo.cyl, metal);
  hub.scale.set(0.03, 0.03, 0.03);
  hub.rotation.z = Math.PI / 2;
  whip.add(rod, hub);
  group.add(whip);
  return { group, whip, materials: [silk, trim, dark, leather, metal] };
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
