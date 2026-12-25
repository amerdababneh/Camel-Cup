import { CanvasTexture, DoubleSide, Group, InstancedMesh, Matrix4, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
import { COURSE, RACE, TRACK } from '../config';
import { BOOST_LOGOS } from '../race/boost';

/** Boards along both rails for the whole course, to just past the line (metres). The gantries at the starts and the finish stand in `clear`. */
const BOARD = { width: 3.6, height: 1.2, step: 4, past: 56, clear: 3 } as const;

/** One board: the logo's own background from end to end, the logo itself large in the middle. */
function boardFace(file: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 256;
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  const image = new Image();
  image.onload = () => {
    const c = canvas.getContext('2d')!;
    c.drawImage(image, 0, 0, 2, 2, 0, 0, canvas.width, canvas.height); // the corner's colour
    const size = canvas.height * 1.5; // the pictures have a wide margin: let it run off top and bottom
    c.drawImage(image, (canvas.width - size) / 2, (canvas.height - size) / 2, size, size);
    c.strokeStyle = '#d9d4c8';
    c.lineWidth = 14;
    c.strokeRect(0, 0, canvas.width, canvas.height);
    map.needsUpdate = true;
  };
  image.src = `${import.meta.env.BASE_URL}${file}`;
  return map;
}

/** The sponsors' boards on both rails, every logo in turn and never the same one on both sides. One mesh for each logo and one for the backs. */
export function logoWalls() {
  const group = new Group();
  const geo = new PlaneGeometry(BOARD.width, BOARD.height);
  const gantries = [0, ...RACE.distances.map((d) => -d)];
  const fronts: Matrix4[][] = BOOST_LOGOS.map(() => []);
  const backs: Matrix4[] = [];
  for (const side of [1, -1]) {
    let i = side > 0 ? 0 : 1;
    for (let z = BOARD.past; z >= COURSE.zMin; z -= BOARD.step) {
      const logo = i++ % fronts.length;
      if (gantries.some((g) => Math.abs(z - g) <= BOARD.clear)) continue;
      const at = (out: number) => new Matrix4().makeRotationY((-side * Math.PI) / 2).setPosition(side * (TRACK.width / 2 + out), 1, z);
      fronts[logo].push(at(1.25));
      backs.push(at(1.27));
    }
  }
  const add = (list: Matrix4[], mat: MeshStandardMaterial) => {
    const mesh = new InstancedMesh(geo, mat, list.length);
    list.forEach((m, i) => mesh.setMatrixAt(i, m));
    group.add(mesh);
    return mesh;
  };
  fronts.forEach((list, i) => (add(list, new MeshStandardMaterial({ map: boardFace(BOOST_LOGOS[i]), roughness: 0.7 })).receiveShadow = true));
  add(backs, new MeshStandardMaterial({ color: '#d9d4c8', roughness: 0.8, side: DoubleSide })).castShadow = true;
  return group;
}
