import {
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  Matrix4,
  Quaternion,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
} from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { paint, type Finish } from '../util/painted';
import { mtx } from '../util/parts';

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
  g.fillStyle = '#fff';
  g.fillRect(W - PLAIN_PX, 0, PLAIN_PX, H);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const rounded = (segments: number) => {
  const g = new RoundedBoxGeometry(1, 1, 1, segments, 0.18);
  g.deleteAttribute('uv');
  return mergeVertices(g);
};
const geo = {
  box: new BoxGeometry(1, 1, 1),
  ball: new SphereGeometry(1, 14, 10),
  bead: new SphereGeometry(1, 7, 5),
  block: rounded(2),
  panel: rounded(1),
  cyl: new CylinderGeometry(1, 1, 1, 10),
  wire: new CylinderGeometry(1, 1, 1, 5),
  torus: new TorusGeometry(1, 0.09, 5, 20),
};

export interface Jockey {
  body: BufferGeometry;
  /** The whip about its pivot, and where that sits on the saddle: rotate it about X. */
  whip: BufferGeometry;
  pivot: Vector3;
}

type Look = [color: string, finish: Finish];

/** Parts of one thing in their own colours and finishes, drawn as one mesh. */
class Painted {
  private readonly parts: BufferGeometry[] = [];
  add(g: BufferGeometry, [color, finish]: Look, at: Matrix4) {
    this.parts.push(paint(g, at, new Color(color), finish));
    return this;
  }
  merge(): BufferGeometry {
    return mergeGeometries(this.parts)!;
  }
}

/**
 * Robot jockey on a small saddle, as used in Gulf racing: a friendly two-block robot. A white rounded body
 * with a panel in the owner's colours and a glowing eye strip, a smaller head block in silks with a pale visor
 * and glowing eyes, a ball-topped stick and a thin radio aerial, and a motorised whip arm.
 */
export function buildJockey(cloth: string, accent: string): Jockey {
  const silk: Look = [cloth, [0.3, 0, 0]];
  const trim: Look = [accent, [0.34, 0, 0]];
  const shell: Look = ['#f1f2f4', [0.2, 0, 0]];
  const visor: Look = ['#d9dde2', [0.12, 0.2, 0]];
  const glow: Look = ['#3fe6ff', [0.2, 0, 1.8]];
  const dark: Look = ['#1d1d1f', [0.5, 0.3, 0]];
  const leather: Look = ['#4a2f1d', [0.8, 0, 0]];
  const metal: Look = ['#b8bcc2', [0.3, 0.9, 0]];
  const robot = new Painted();
  // the saddle cushion and girth are true size, under the camel's cloth
  robot.add(geo.ball, leather, mtx(0, 0.02, 0, 0, 0, 0, 0.24, 0.07, 0.23)); // saddle cushion, sits into the blanket
  robot.add(geo.box, trim, mtx(0, 0.07, 0, 0, 0, 0, 0.4, 0.014, 0.07)); // girth strap over the cushion
  // the robot itself is built at nominal size, then shown larger and raised so it stands clear of the saddle cloth
  const show = mtx(0, 0.005, 0, 0, 0, 0, 1.5);
  const add = (g: BufferGeometry, look: Look, [x, y, z]: [number, number, number], [sx, sy, sz]: [number, number, number]) =>
    robot.add(g, look, show.clone().multiply(mtx(x, y, z, 0, 0, 0, sx, sy, sz)));
  add(geo.box, dark, [0, 0.09, -0.01], [0.17, 0.05, 0.18]); // motor housing
  // body block: white shell, coloured panels front and back, glowing eye strip on the front
  add(geo.block, shell, [0, 0.18, 0], [0.25, 0.16, 0.21]);
  add(geo.panel, silk, [0.035, 0.18, 0.1], [0.15, 0.12, 0.03]);
  add(geo.panel, silk, [0, 0.18, -0.1], [0.2, 0.12, 0.03]);
  add(geo.box, glow, [-0.075, 0.19, 0.106], [0.055, 0.018, 0.01]);
  add(geo.box, trim, [0, 0.105, 0], [0.255, 0.018, 0.215]); // accent band at the base
  // head block: silks, pale visor, glowing eyes
  add(geo.block, silk, [0.01, 0.335, -0.02], [0.2, 0.13, 0.16]);
  add(geo.panel, visor, [0.01, 0.335, 0.06], [0.15, 0.075, 0.02]);
  add(geo.box, glow, [0.01, 0.34, 0.072], [0.07, 0.016, 0.008]);
  add(geo.box, trim, [0.01, 0.405, -0.02], [0.12, 0.012, 0.1]); // accent stripe on the crown
  // ball-topped stick at the front corner, thin radio aerial behind
  add(geo.wire, dark, [-0.085, 0.37, 0.06], [0.012, 0.36, 0.012]);
  add(geo.bead, shell, [-0.085, 0.565, 0.06], [0.035, 0.035, 0.035]);
  add(geo.wire, dark, [0.07, 0.56, -0.08], [0.004, 0.32, 0.004]);
  add(geo.bead, dark, [0.07, 0.72, -0.08], [0.01, 0.01, 0.01]);
  const whip = new Painted()
    .add(geo.wire, dark, mtx(0, 0.39, 0, 0, 0, 0, 0.0105, 0.87, 0.0105))
    .add(geo.cyl, metal, mtx(0, 0, 0, 0, 0, Math.PI / 2, 0.045));
  return { body: robot.merge(), whip: whip.merge(), pivot: new Vector3(-0.15, 0.26, 0).applyMatrix4(show) };
}

const UP = new Vector3(0, 1, 0);

/**
 * Noseband, crown strap and cheek pieces in the accent colour, plus tassels. Built in model
 * coordinates (rings around the head at the given centres).
 */
export function buildHalter(accent: string, nose: Vector3, noseR: [number, number], crown: Vector3, crownR: [number, number]): BufferGeometry {
  const strap: Look = [accent, [0.6, 0, 0]];
  const tassel: Look = [accent, [0.95, 0, 0]];
  const parts = new Painted();
  const ring = (c: Vector3, r: [number, number]) => parts.add(geo.torus, strap, mtx(c.x, c.y, c.z, 0, 0, 0, r[0], r[1], 0.12));
  ring(nose, noseR);
  ring(crown, crownR);
  for (const sx of [1, -1]) {
    const a = new Vector3(noseR[0] * sx, nose.y, nose.z);
    const b = new Vector3(crownR[0] * 0.95 * sx, crown.y - crownR[1] * 0.25, crown.z);
    const turn = new Quaternion().setFromUnitVectors(UP, b.clone().sub(a).normalize());
    parts.add(geo.wire, strap, new Matrix4().compose(a.clone().lerp(b, 0.5), turn, new Vector3(0.009, a.distanceTo(b), 0.009)));
    parts.add(geo.bead, tassel, mtx(b.x * 1.08, b.y - 0.07, b.z + 0.02, 0, 0, 0, 0.03, 0.075, 0.03));
  }
  parts.add(geo.bead, tassel, mtx(0, crown.y + crownR[1] + 0.02, crown.z, 0, 0, 0, 0.04));
  return parts.merge();
}

/** The last columns of the blanket's picture are white, for the parts that carry their colour in their corners. */
const PLAIN_PX = 4;
export const CLOTH_U = (512 - PLAIN_PX - 1) / 512;
export const PLAIN_UV: [number, number] = [(512 - PLAIN_PX / 2) / 512, 0.5];
