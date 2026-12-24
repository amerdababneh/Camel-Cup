import {
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Path,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  Shape,
  Vector3,
} from 'three';
import { GAME_TITLE, GAME_TITLE_AR, LEFT_ROAD, VENUE } from '../config';
import type { PerformerSpot } from '../people/Performers';
import type { CrowdSpot } from '../people/Crowd';
import { finish, pictureMaterial } from '../util/painted';
import { STONE, TRIM, merlons, stoneWall } from './course';

const tmp = new Vector3();
const tq = new Quaternion();
const ts = new Vector3();
const tm = new Matrix4();

/** Grandstand geometry shared by the builder and the seat placement. */
export const STAND = { steps: 10, run: 1.05, rise: 0.5, wall: 1.2 };

export interface Venue {
  root: Object3D;
  /** Seats in the grandstands (sitting spectators). */
  seats: CrowdSpot[];
  /** Standing spectators: apron, majlis front, car park. */
  standing: CrowdSpot[];
  /** Flags and pennants wave with this uniform. */
  wind: { value: number };
  /** Big screen face, showing the idle picture; the live feed puts its own material on it. */
  screen: Mesh;
}

/** Pointed (Islamic) arch outline as a hole path. */
function archPath(cx: number, y0: number, w: number, h: number): Path {
  const p = new Path();
  const hw = w / 2;
  const spring = y0 + h - w * 0.62;
  p.moveTo(cx - hw, y0);
  p.lineTo(cx - hw, spring);
  p.quadraticCurveTo(cx - hw, y0 + h - w * 0.12, cx, y0 + h);
  p.quadraticCurveTo(cx + hw, y0 + h - w * 0.12, cx + hw, spring);
  p.lineTo(cx + hw, y0);
  p.lineTo(cx - hw, y0);
  return p;
}

export function buildVenue(density: number): Venue {
  const root = new Object3D();
  const wind = { value: 0 };
  const x0 = VENUE.standX;
  const { steps, run, rise, wall } = STAND;
  const depth = steps * run + 0.6;
  const topY = wall + steps * rise;
  const roofY = topY + 4.2;
  const seats: CrowdSpot[] = [];
  const standing: CrowdSpot[] = [];

  // paved apron between the left road and the stands, with a kerb
  const apronMat = new MeshStandardMaterial({ color: '#cdb091', roughness: 0.9 });
  const apron = new Mesh(new PlaneGeometry(x0 - LEFT_ROAD.outer, 210).rotateX(-Math.PI / 2), apronMat);
  apron.position.set((x0 + LEFT_ROAD.outer) / 2, 0.02, -10);
  apron.receiveShadow = true;
  const kerb = new Mesh(new BoxGeometry(0.3, 0.18, 210), new MeshStandardMaterial({ color: '#e8e2d6', roughness: 0.7 }));
  kerb.position.set(LEFT_ROAD.outer + 0.15, 0.09, -10);
  kerb.receiveShadow = kerb.castShadow = true;
  root.add(apron, kerb);

  // crowd barrier along the apron: white posts and two rails
  const fenceX = LEFT_ROAD.outer + 1.0;
  const fenceMat = new MeshStandardMaterial({ color: '#f2f2ee', roughness: 0.35, metalness: 0.2 });
  const fz0 = VENUE.area.z0 + 2;
  const fz1 = VENUE.area.z1 - 2;
  const postN = Math.floor((fz1 - fz0) / 2) + 1;
  const fPosts = new InstancedMesh(new CylinderGeometry(0.035, 0.035, 1.05, 6), fenceMat, postN);
  for (let i = 0; i < postN; i++) {
    tm.makeTranslation(fenceX, 0.525, fz0 + i * 2);
    fPosts.setMatrixAt(i, tm);
  }
  fPosts.castShadow = true;
  root.add(fPosts);
  for (const y of [0.55, 1.02]) {
    const rail = new Mesh(new CylinderGeometry(0.03, 0.03, fz1 - fz0, 6).rotateX(Math.PI / 2), fenceMat);
    rail.position.set(fenceX, y, (fz0 + fz1) / 2);
    rail.castShadow = true;
    root.add(rail);
  }

  // ---------------- grandstands: stepped concrete, benches, roof on columns
  const profile = new Shape();
  profile.moveTo(0, 0);
  profile.lineTo(0, wall);
  for (let k = 0; k < steps; k++) {
    profile.lineTo((k + 1) * run, wall + k * rise);
    profile.lineTo((k + 1) * run, wall + (k + 1) * rise);
  }
  profile.lineTo(depth, topY);
  profile.lineTo(depth, 0);
  profile.lineTo(0, 0);

  const roofMat = new MeshStandardMaterial({ color: '#f4f1ea', roughness: 0.55, side: DoubleSide });
  const colMat = new MeshStandardMaterial({ color: '#ebe2d0', roughness: 0.6 });
  const benchMat = new MeshStandardMaterial({ color: '#8a2a2a', roughness: 0.55 });
  const benchGeo = new BoxGeometry(0.4, 0.07, 1);
  const glassMat = new MeshStandardMaterial({ color: '#9fb4bf', roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.35 });
  const benchList: Matrix4[] = [];
  for (const [za, zb] of VENUE.stands) {
    const len = zb - za;
    const stand = stoneWall(new ExtrudeGeometry(profile, { depth: len, bevelEnabled: false }));
    stand.position.set(x0, 0, za);
    stand.castShadow = stand.receiveShadow = true;
    const back = stoneWall(new BoxGeometry(0.5, roofY, len));
    back.position.set(x0 + depth + 0.25, roofY / 2, za + len / 2);
    back.castShadow = back.receiveShadow = true;
    // roof: a shallow fabric canopy sloping toward the course
    const roof = new Mesh(new BoxGeometry(depth + 3, 0.22, len + 1), roofMat);
    roof.position.set(x0 + depth / 2 - 1.2, roofY, za + len / 2);
    roof.rotation.z = 0.06;
    roof.castShadow = true;
    roof.receiveShadow = true;
    const fascia = stoneWall(new BoxGeometry(0.3, 1.1, len + 1));
    fascia.position.set(x0 - 2.6, roofY - 0.25, za + len / 2);
    const band = new Mesh(new BoxGeometry(0.34, 0.18, len + 1), TRIM);
    band.position.set(x0 - 2.6, roofY - 0.6, za + len / 2);
    fascia.castShadow = true;
    // front wall cap and railing
    const cap = new Mesh(new BoxGeometry(0.4, 0.12, len), TRIM);
    cap.position.set(x0 + 0.1, wall + 0.06, za + len / 2);
    const glass = new Mesh(new BoxGeometry(0.04, 0.9, len), glassMat);
    glass.position.set(x0 + 0.05, wall + 0.55, za + len / 2);
    root.add(stand, back, roof, fascia, band, cap, glass);
    root.add(merlons(new Vector3(x0 - 2.6, roofY + 0.25, za), new Vector3(x0 - 2.6, roofY + 0.25, zb), 0.9, 0.36));
    for (let z = za + 3; z <= zb - 2; z += 11) {
      const col = new Mesh(new CylinderGeometry(0.22, 0.22, roofY, 10), colMat);
      col.position.set(x0 - 2.2, roofY / 2, z);
      col.castShadow = true;
      root.add(col);
    }
    // benches at the back of each step; spectators sit facing the course (−X)
    for (let k = 0; k < steps; k++) {
      const treadY = wall + k * rise;
      const bx = x0 + (k + 1) * run - 0.24;
      const by = treadY + 0.42;
      tm.compose(tmp.set(bx, by - 0.035, za + len / 2), tq.identity(), ts.set(1, 1, len - 0.4));
      benchList.push(tm.clone());
      const legs = new Mesh(new BoxGeometry(0.3, 0.38, len - 0.4), STONE);
      legs.position.set(bx, treadY + 0.19, za + len / 2);
      legs.receiveShadow = true;
      root.add(legs);
      for (let z = za + 0.7; z < zb - 0.6; z += 0.66) {
        if (Math.random() < 0.37 * density) seats.push({ x: bx + 0.02, y: by, z: z + (Math.random() - 0.5) * 0.12, yaw: -Math.PI / 2 + (Math.random() - 0.5) * 0.25 });
      }
    }
  }
  const benches = new InstancedMesh(benchGeo, benchMat, benchList.length);
  benchList.forEach((m, i) => benches.setMatrixAt(i, m));
  benches.receiveShadow = true;
  benches.castShadow = true;
  root.add(benches);

  // ---------------- majlis: two storeys of pointed arches facing the finish line
  const { z: mz, width: mw } = VENUE.majlis;
  const mh = 10.5;
  const facadeShape = new Shape();
  facadeShape.moveTo(0, 0);
  facadeShape.lineTo(mw, 0);
  facadeShape.lineTo(mw, mh);
  facadeShape.lineTo(0, mh);
  facadeShape.lineTo(0, 0);
  for (let i = 0; i < 5; i++) {
    const cx = 2.4 + i * 4.8;
    facadeShape.holes.push(archPath(cx, 0.7, 3.0, 4.4), archPath(cx, 6.0, 2.5, 3.4));
  }
  const facade = stoneWall(new ExtrudeGeometry(facadeShape, { depth: 0.6, bevelEnabled: false }).rotateY(-Math.PI / 2));
  facade.position.set(x0 + 0.6, 0, mz);
  facade.castShadow = facade.receiveShadow = true;
  const shade = new MeshStandardMaterial({ color: '#3a2a1e', roughness: 1 });
  const shell = new Mesh(new BoxGeometry(12, mh - 0.2, mw - 0.4), [STONE, shade, STONE, STONE, STONE, STONE]);
  shell.position.set(x0 + 0.6 + 6, (mh - 0.2) / 2, mz + mw / 2);
  shell.castShadow = shell.receiveShadow = true;
  // warm interior light glimpsed through the arches
  const dim = new Color('#6b4a2a').multiplyScalar(0.2);
  const glow = new Mesh(new PlaneGeometry(mw - 1, mh - 1.5).rotateY(-Math.PI / 2), new MeshStandardMaterial({ color: dim, emissive: dim, emissiveIntensity: 5, roughness: 1 }));
  glow.position.set(x0 + 3.5, mh / 2, mz + mw / 2);
  const capM = new Mesh(new BoxGeometry(13, 0.35, mw + 0.6), TRIM);
  capM.position.set(x0 + 6.3, mh + 0.1, mz + mw / 2);
  const mid = new Mesh(new BoxGeometry(0.4, 0.3, mw + 0.2), TRIM);
  mid.position.set(x0 - 0.1, 5.4, mz + mw / 2);
  root.add(facade, shell, glow, capM, mid);
  root.add(merlons(new Vector3(x0 - 0.1, mh + 0.25, mz), new Vector3(x0 - 0.1, mh + 0.25, mz + mw), 1.0, 0.45));
  // VIP guests in the ground-floor arches and on the terrace in front
  for (let i = 0; i < 5; i++) {
    const cz = mz + 2.4 + i * 4.8;
    for (let k = 0; k < 2; k++) if (Math.random() < 0.85) standing.push({ x: x0 + 1.4 + Math.random() * 1.2, y: 0, z: cz + (k - 0.5) * 1.1, yaw: -Math.PI / 2 + (Math.random() - 0.5) * 0.5, model: 0 });
  }

  // floodlight masts behind the stands and across the course
  const mastMat = new MeshStandardMaterial({ color: '#b9bcbf', roughness: 0.4, metalness: 0.6 });
  const lampMat = new MeshStandardMaterial({ color: '#f4f2ea', emissive: '#fff8e0', emissiveIntensity: 0.25, roughness: 0.3 });
  const [[sz0], [, sz1]] = VENUE.stands;
  const masts: [number, number][] = [[x0 + depth + 4, sz0 - 4], [x0 + depth + 4, sz1 + 4], [VENUE.park.x1 - 4, VENUE.park.z0 - 6], [VENUE.park.x1 - 4, VENUE.park.z1 - 5]];
  for (const [mx, mzz] of masts) {
    const mast = new Mesh(new CylinderGeometry(0.22, 0.38, 26, 8), mastMat);
    mast.position.set(mx, 13, mzz);
    const head = new Mesh(new BoxGeometry(0.6, 2.2, 4.2), mastMat);
    head.position.set(mx, 26.5, mzz);
    const lamps = new Mesh(new BoxGeometry(0.1, 1.9, 3.9), lampMat);
    lamps.position.set(mx + (mx > 0 ? -0.33 : 0.33), 26.5, mzz);
    mast.castShadow = head.castShadow = true;
    root.add(mast, head, lamps);
  }

  // ---------------- big screen across the course, facing the grandstand
  const sc = VENUE.screen;
  const screenGroup = new Group();
  screenGroup.position.set(sc.x, 0, sc.z);
  screenGroup.rotation.y = Math.PI / 2 - 0.12; // faces +X, turned slightly toward the run-in
  const frameMat = new MeshStandardMaterial({ color: '#1b1c1e', roughness: 0.5, metalness: 0.4 });
  const frame = new Mesh(new BoxGeometry(sc.width + 0.6, sc.height + 0.6, 0.5), frameMat);
  frame.position.set(0, sc.base + sc.height / 2, -0.28);
  frame.castShadow = true;
  const screen = new Mesh(finish(new PlaneGeometry(sc.width, sc.height), [1, 1, 0.5]), pictureMaterial(screenCard()));
  screen.position.set(0, sc.base + sc.height / 2, 0.0);
  const legs: Mesh[] = [-sc.width * 0.3, sc.width * 0.3].map((lx) => {
    const l = new Mesh(new BoxGeometry(0.5, sc.base + 1, 0.5), frameMat);
    l.position.set(lx, (sc.base + 1) / 2, -0.4);
    l.castShadow = true;
    return l;
  });
  const crown = new Mesh(new BoxGeometry(sc.width + 0.6, 0.7, 0.6), TRIM);
  crown.position.set(0, sc.base + sc.height + 0.65, -0.28);
  screenGroup.add(frame, screen, crown, ...legs);
  root.add(screenGroup);

  // ---------------- standing spectators: along the barrier, in front of the stands, around the car park
  const apronN = Math.round(75 * density);
  for (let i = 0; i < apronN; i++) {
    const front = Math.random() < 0.6;
    const x = front ? fenceX + 0.45 + Math.random() * 0.7 : fenceX + 1.4 + Math.random() * (x0 - fenceX - 2.2);
    const z = fz0 + 6 + Math.random() * (fz1 - fz0 - 8);
    if (z > mz - 1 && z < mz + mw + 1 && !front) continue;
    if (front && Math.abs(z - (mz + mw / 2)) < 4.5) continue; // keep the rail clear in front of the razfa troupe
    standing.push({ x, y: 0, z, yaw: -Math.PI / 2 + (Math.random() - 0.5) * (front ? 0.4 : 1.2) });
  }
  const p = VENUE.park;
  const parkN = Math.round(30 * density);
  // owners and drivers watch from the strip between the road and the first row of parked cars
  for (let i = 0; i < parkN; i++) {
    standing.push({ x: p.x0 - 0.4 - Math.random() * 2.4, y: 0, z: p.z0 + Math.random() * (p.z1 - p.z0), yaw: Math.PI / 2 + (Math.random() - 0.5) * 0.9 });
  }

  // garden planters along the stand fronts (plants are added by the vegetation module)
  const planterMat = new MeshStandardMaterial({ color: '#d8c4a4', roughness: 0.85 });
  for (const [za, zb] of VENUE.stands) {
    for (let z = za + 4; z < zb - 2; z += 12) {
      const pl = new Mesh(new BoxGeometry(1.4, 0.55, 2.6), planterMat);
      pl.position.set(x0 - 0.9, 0.275, z);
      pl.castShadow = pl.receiveShadow = true;
      root.add(pl);
    }
  }

  return { root, seats, standing, wind, screen };
}

/** Idle picture on the big screen (the live feed replaces it on high/ultra quality). */
function screenCard(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 288;
  const g = c.getContext('2d')!;
  const bg = g.createLinearGradient(0, 0, 0, 288);
  bg.addColorStop(0, '#8b2420');
  bg.addColorStop(1, '#4a0f0d');
  g.fillStyle = bg;
  g.fillRect(0, 0, 512, 288);
  g.fillStyle = '#e9b44c';
  g.fillRect(0, 214, 512, 4);
  g.textAlign = 'center';
  g.fillStyle = '#fff6e6';
  g.font = '800 64px "Barlow Condensed", "Arial Narrow", sans-serif';
  g.fillText(GAME_TITLE.toUpperCase(), 256, 120);
  g.fillStyle = '#f6d58e';
  g.font = '700 46px "Reem Kufi", sans-serif';
  g.fillText(GAME_TITLE_AR, 256, 182);
  g.font = '600 22px "Barlow Condensed", sans-serif';
  g.fillStyle = 'rgba(255,240,215,0.8)';
  g.fillText('CAMEL RACING · LIVE', 256, 254);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** Razfa troupe on the apron in front of the majlis: a line facing the course, two soloists in front. */
export function performerSpots(): PerformerSpot[] {
  const { z: mz, width: mw } = VENUE.majlis;
  const cz = mz + mw / 2;
  const fence = LEFT_ROAD.outer + 1.0;
  const out: PerformerSpot[] = [];
  for (let i = 0; i < 6; i++) out.push({ x: fence + 3.0, z: cz + (i - 2.5) * 1.05, yaw: -Math.PI / 2, row: 0, role: 'line' });
  // soloists, turned a little outward, toss in turn
  for (let k = 0; k < 2; k++) out.push({ x: fence + 1.6, z: cz + (k ? 2 : -2), yaw: -Math.PI / 2 + (k ? 0.2 : -0.2), row: k, role: 'solo' });
  return out;
}

/** Where the garden plants go: on top of the planters and either side of the majlis. */
export function planterSpots(): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (const [za, zb] of VENUE.stands) for (let z = za + 4; z < zb - 2; z += 12) out.push([VENUE.standX - 0.9, 0.55, z - 0.6], [VENUE.standX - 0.9, 0.55, z + 0.6]);
  return out;
}
