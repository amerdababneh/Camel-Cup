/**
 * Roadside ad billboards along the outer edge of both owners' roads, the whole length of the course,
 * angled toward the oncoming field so the chase camera reads them. Each ad keeps its own aspect ratio;
 * two instanced meshes per ad (steel frame and lit face), so the whole line costs four draw calls.
 */
import { BoxGeometry, InstancedMesh, Matrix4, MeshStandardMaterial, Path, PlaneGeometry, Quaternion, Shape, ShapeGeometry, SRGBColorSpace, TextureLoader, Vector2, Vector3, type Object3D } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { COURSE, LEFT_ROAD, RIGHT_ROAD, VENUE } from '../config';

const ADS = [
  { file: 'ads/noon.jpg', aspect: 640 / 480 },
  { file: 'ads/stc.jpg', aspect: 800 / 445 },
];
/** Face height, height of its bottom edge, and how far the face turns toward the track (radians). */
const H = 4.2;
const BOTTOM = 3.0;
const TURN = 0.55;
const STEP = 90;
/** The steel edge around the face. */
const RIM = 0.175;

const corners = (x: number, y: number) => [[-x, -y], [x, -y], [x, y], [-x, y]].map(([a, b]) => new Vector2(a, b));

/**
 * The steel panel with its edge around the face, the legs and the catwalk. Nothing of it lies behind the face:
 * from far down the course the camera can't tell surfaces centimetres apart, and they would flicker through each other.
 */
function frameGeometry(w: number) {
  const box = (sx: number, sy: number, sz: number, x: number, y: number, z: number) => new BoxGeometry(sx, sy, sz).translate(x, y, z);
  /** Without its front: the fifth of a box's six sides. */
  const open = (g: BoxGeometry) => g.setIndex([...g.index!.array].filter((_, i) => i < 24 || i >= 30));
  const edge = new Shape(corners(w / 2 + RIM, H / 2 + RIM));
  edge.holes.push(new Path(corners(w / 2, H / 2)));
  const parts = [
    new ShapeGeometry(edge).translate(0, BOTTOM + H / 2, 0),
    open(box(w + 2 * RIM, H + 2 * RIM, 0.22, 0, BOTTOM + H / 2, -0.11)), // panel
    box(w * 0.9, 0.08, 0.7, 0, BOTTOM - 0.25, 0.15), // catwalk
  ];
  const foot = BOTTOM - RIM;
  const top = BOTTOM + H * 0.6;
  for (const x of [-w * 0.3, w * 0.3]) {
    parts.push(box(0.32, foot, 0.32, x, foot / 2, -0.32)); // legs
    parts.push(open(box(0.32, top - foot, 0.32, x, (top + foot) / 2, -0.32)));
    parts.push(open(box(0.12, 0.12, 0.6, x, BOTTOM + H * 0.5, -0.5))); // brace
  }
  return mergeGeometries(parts)!;
}

export function billboards(): Object3D[] {
  // spots alternate sides and ads; clear of the stands (left) and the big screen (right), as the flags were
  const spots: { x: number; z: number; side: 1 | -1 }[] = [];
  let k = 0;
  for (let z = COURSE.zMin + 30; z <= COURSE.zMax - 20; z += STEP / 2, k++) {
    const side: 1 | -1 = k % 2 ? -1 : 1;
    if (side > 0 && z > VENUE.area.z0 - 12 && z < VENUE.area.z1 + 12) continue;
    if (side < 0 && Math.abs(z - VENUE.screen.z) < VENUE.screen.width / 2 + 16) continue;
    if (side < 0 && z > VENUE.park.z0 - 10 && z < VENUE.park.z1 + 10) continue;
    spots.push({ x: side > 0 ? LEFT_ROAD.outer + 3 : RIGHT_ROAD.outer - 3, z, side });
  }
  const loader = new TextureLoader();
  const frameMat = new MeshStandardMaterial({ color: '#4a4d52', roughness: 0.55, metalness: 0.5 });
  const out: Object3D[] = [];
  const m = new Matrix4();
  const q = new Quaternion();
  const p = new Vector3();
  const one = new Vector3(1, 1, 1);
  const up = new Vector3(0, 1, 0);
  ADS.forEach((ad, ai) => {
    const mine = spots.filter((_, i) => Math.floor(i / 2) % ADS.length === ai);
    if (!mine.length) return;
    const w = H * ad.aspect;
    const tex = loader.load(`${import.meta.env.BASE_URL}${ad.file}`);
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = 8;
    // lit from inside a little, so the ad reads against the bright desert
    const faceMat = new MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: '#ffffff', emissiveIntensity: 0.35, roughness: 0.6 });
    const face = new InstancedMesh(new PlaneGeometry(w, H).translate(0, BOTTOM + H / 2, 0), faceMat, mine.length);
    const frame = new InstancedMesh(frameGeometry(w), frameMat, mine.length);
    mine.forEach(({ x, z, side }, i) => {
      // the face looks back down the course (−z), turned in toward the track
      q.setFromAxisAngle(up, Math.PI + side * TURN);
      m.compose(p.set(x, 0, z), q, one);
      face.setMatrixAt(i, m);
      frame.setMatrixAt(i, m);
    });
    face.castShadow = frame.castShadow = true;
    face.receiveShadow = frame.receiveShadow = true;
    out.push(frame, face);
  });
  return out;
}
