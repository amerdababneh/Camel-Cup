import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { TRACK } from '../config';
import type { Car } from '../cars/CarFleet';
import type { Runner } from '../race/Race';
import { VIEWS, groupShot } from './groupShot';

/**
 * The cameras of a multiplayer broadcast (see game/Broadcast): four moving shots of a group (see VIEWS), over a
 * rider's shoulder, a cameraman at the rail, and the long lens beyond the finish line.
 */
export type TvMode = keyof typeof VIEWS | 'ride' | 'rail' | 'line';
export type CamMode = 'menu' | 'gate' | 'chase' | 'side' | 'tv' | 'finish' | 'results' | TvMode;

export const CAM_LABEL: Record<CamMode, string> = {
  menu: '',
  gate: 'Start cam',
  chase: 'Chase cam',
  side: 'Side cam',
  tv: 'TV cam',
  finish: 'Finish cam',
  results: '',
  riders: '', abreast: '', front: '', crane: '', ride: '', rail: '', line: '',
};

/** How far the sun's shadow box reaches around the camera target in each shot. */
export const SHADOW_RADIUS: Record<CamMode, number> = {
  menu: 45, gate: 45, chase: 55, side: 45, tv: 90, finish: 55, results: 30,
  riders: 55, abreast: 55, front: 55, crane: 80, ride: 55, rail: 55, line: 60,
};

export interface CamContext {
  focus?: Runner; // undefined while the field is being built
  runners: Runner[];
  /** Group shots (a multiplayer broadcast, a rider home): the camels this shot is about, the main one first. */
  subjects: Runner[];
  /** The one of them that must not slip out of the picture. */
  keep?: Runner;
  leader?: Runner;
  playerCar?: Car;
  startZ: number;
  distance: number;
  phaseT: number;
  time: number;
}

/** The field of view (degrees) that fills the picture with `half` metres either side of the centre at `dist`. */
const lens = (half: number, dist: number, min: number, max: number) => MathUtils.clamp(MathUtils.radToDeg(2 * Math.atan(half / dist)), min, max);

/**
 * Each mode produces an anchor (follows the action, unsmoothed) plus position/look offsets
 * that are smoothed. Smoothing offsets instead of world positions avoids lag at speed.
 */
export class CameraRig {
  readonly camera: PerspectiveCamera;
  mode: CamMode = 'menu';
  /** Where the camera is looking (used to centre the shadow map). */
  readonly target = new Vector3();
  private readonly anchor = new Vector3();
  private readonly posOff = new Vector3();
  private readonly lookOff = new Vector3();
  private readonly dPos = new Vector3();
  private readonly dLook = new Vector3();
  private fov = 45;
  private cut = true;
  private glide = false;
  private readonly from = new Vector3();
  private readonly middle = new Vector3();
  /** Camera shake on the chase shot (player setting). */
  shake = true;
  private readonly menuAnchor = new Vector3();
  private menuInit = false;
  /** Start-line pull-back of the ride camera: 1 wide and high until the off, then glides in to 0. */
  private startPull = 1;
  /** Seconds since the broadcast's last cut. */
  private shotT = 0;
  /** Where along the course the cameraman at the rail stands. */
  private spot = 0;

  constructor(aspect: number) {
    this.camera = new PerspectiveCamera(45, aspect, 0.3, 20000); // the nearer it starts, the less it can tell far surfaces apart
  }

  /** The ride camera starts wide and high, then glides in over ~3 s (used at the off). */
  pullBack() {
    this.startPull = 1;
  }

  setMode(m: CamMode) {
    if (m !== this.mode) {
      this.mode = m;
      this.cut = true;
    }
  }

  /** Cut to a new shot, also when it is the same kind as the one before. */
  cutTo(m: CamMode) {
    this.mode = m;
    this.cut = true;
  }

  /** Change shot without a cut: the camera flies on from where it is. */
  glideTo(m: CamMode) {
    this.mode = m;
    this.glide = true;
  }

  update(dt: number, ctx: CamContext) {
    const a = this.anchor;
    this.from.copy(a);
    const fr = ctx.focus;
    const speedK = fr ? Math.min(1, fr.speed / 13) : 0;
    let fov = 45;
    let kPos = 4;
    let kLook = 8;
    let kFov = 3;
    const mode = !fr && this.mode !== 'gate' ? 'menu' : this.mode;
    this.shotT = this.cut || this.glide ? 0 : this.shotT + dt;

    switch (mode) {
      case 'menu': {
        if (fr) {
          // slow swing in front of the selected camel; glides across when the selection changes
          if (!this.menuInit || this.cut) this.menuAnchor.copy(fr.pos);
          this.menuInit = true;
          this.menuAnchor.lerp(fr.pos, 1 - Math.exp(-3 * dt));
          a.copy(this.menuAnchor);
          const sw = Math.sin(ctx.time * 0.16) * 0.7;
          this.dPos.set(Math.sin(sw) * 8.4, 2.4 + Math.sin(ctx.time * 0.23) * 0.25, Math.cos(sw) * 8.4 + 1.0);
          this.dLook.set(0, 1.5, 0.3);
          fov = 36; kPos = 2.5; kLook = 4;
        } else {
          a.set(0, 0, ctx.startZ - 3);
          const ang = ctx.time * 0.045 + 2.2;
          this.dPos.set(Math.cos(ang) * 26, 5.5 + Math.sin(ctx.time * 0.11) * 1.5, Math.sin(ang) * 26);
          this.dLook.set(0, 1.8, 0);
          fov = 42; kPos = 3; kLook = 3;
        }
        break;
      }
      case 'gate': {
        // Sweep across the front of the field, keeping the near pillar outside the lineup.
        a.set(0, 0, ctx.startZ - 2);
        const t = Math.min(1, ctx.phaseT / 5.6);
        const angle = (t - 0.5) * 1.55;
        const radius = Math.max(18, 29 / this.camera.aspect) + 3 * (1 - t);
        this.dPos.set(Math.sin(angle) * radius, 7.5 - 4 * t, Math.cos(angle) * radius);
        this.dLook.set(0, 2.7 - t, 0);
        fov = 48; kPos = 30; kLook = 30;
        break;
      }
      case 'chase': {
        // riding with the camel: a little behind and above it, the jockey low in the frame,
        // a wide lens on the field ahead
        a.copy(fr!.pos);
        // at the line: pulled well back and up to show the field; after the off it glides in over ~3 s
        this.startPull = ctx.phaseT < 99 ? 1 : Math.max(0, this.startPull - dt / 3);
        const e = this.startPull * this.startPull * (3 - 2 * this.startPull);
        this.dPos.set(0, 3.7 + 4 * e, -4.6 - 7.75 * e);
        this.dLook.set(0, 2 - 0.05 * e, 12);
        fov = 58 + 5 * speedK + (fr!.mode === 'sprint' && !fr!.finished ? 3 : 0);
        kPos = 14; kLook = 14;
        break;
      }
      case 'side': {
        // tracking alongside from just outside the right rail, framing the player's camel
        a.copy(fr!.pos);
        this.dPos.set(-TRACK.width / 2 - 1.6 - a.x, 2.2, 1.2);
        this.dLook.set(0, 1.7, 0.6);
        const dist = Math.max(2, Math.abs(this.dPos.x));
        fov = Math.min(58, Math.max(18, (2 * Math.atan(3.6 / dist) * 180) / Math.PI));
        kPos = 8; kLook = 10;
        break;
      }
      case 'tv': {
        // broadcast side shot from the stands side: far enough out to keep the whole field in frame
        let z0 = Infinity;
        let z1 = -Infinity;
        let xs = 0;
        for (const r of ctx.runners) {
          z0 = Math.min(z0, r.pos.z);
          z1 = Math.max(z1, r.pos.z);
          xs += r.pos.x;
        }
        a.set(xs / Math.max(1, ctx.runners.length), 0, (z0 + z1) / 2);
        const half = (z1 - z0) / 2 + 7; // the field's half-length plus room around it
        const hHalf = (30 * Math.PI) / 180; // half the horizontal view
        const dist = Math.max(26, half / Math.tan(hHalf));
        this.dPos.set(dist, 5 + dist * 0.2, -dist * 0.12);
        this.dLook.set(0, 1.4, 0);
        fov = Math.min(75, (2 * Math.atan(Math.tan(hHalf) / this.camera.aspect) * 180) / Math.PI);
        kPos = 2; kLook = 3;
        break;
      }
      case 'riders':
      case 'abreast':
      case 'front':
      case 'crane': {
        const view = VIEWS[mode];
        groupShot(view, this.shotT, ctx.subjects, ctx.startZ, this.camera.aspect, a, this.dPos, this.dLook, ctx.keep);
        fov = view.fov; kPos = 3; kLook = 3;
        break;
      }
      case 'ride': {
        // over the rider's shoulder, the field ahead
        a.copy(ctx.subjects[0].pos);
        this.dPos.set(1.7, 3.3, -5.8);
        this.dLook.set(-0.4, 1.9, 9);
        fov = 50; kPos = 8; kLook = 8;
        break;
      }
      case 'rail': {
        // stands just outside the left rail as the camels come up to him, and pans with them as they run by
        const group = this.groupAt(ctx.subjects);
        if (this.cut) {
          this.spot = group.z + 36;
          const sign = MathUtils.euclideanModulo(this.spot, 100); // a "metres to go" board this far behind him
          if (sign < 25) this.spot += 25 - sign; // would be in the way
        }
        a.set(0, 0, this.spot);
        this.dPos.set(TRACK.width / 2 + 2.2, 2.6, 0);
        this.dLook.copy(group).sub(a).setY(1.7);
        fov = lens(4.4, Math.min(...ctx.subjects.map((r) => this.camera.position.distanceTo(r.pos))), 13, 46);
        kPos = 30; kLook = 10; kFov = 20;
        break;
      }
      case 'line': {
        // beyond the finish, looking back up the run-in at the camels coming home
        a.set(0, 0, 0);
        this.dPos.set(-2, 4.6, 27);
        this.dLook.copy(this.groupAt(ctx.subjects)).setY(1.8);
        fov = lens(6.5, this.dLook.distanceTo(this.dPos), 6, 24);
        kPos = 30; kLook = 6;
        break;
      }
      case 'finish': {
        a.set(0, 0, 0);
        this.dPos.set(TRACK.width / 2 + 6.5, 5.2, 12); // past the line looking back, wide of the gantry pillar
        const ld = ctx.leader!;
        if (ld.dist > ctx.distance + 10) this.dLook.set(0, 1.5, 10);
        else this.dLook.copy(ld.pos).setY(1.6);
        fov = 32; kPos = 30; kLook = 5;
        break;
      }
      case 'results': {
        a.copy(fr!.pos);
        const ang = ctx.time * 0.22;
        this.dPos.set(Math.cos(ang) * 9, 3.4, Math.sin(ang) * 9);
        this.dLook.set(0, 1.8, 0);
        fov = 42; kPos = 3; kLook = 6;
        break;
      }
    }

    if (this.glide) {
      // the offsets hang on a new anchor now: keep the camera where it was
      this.posOff.add(this.from).sub(a);
      this.lookOff.add(this.from).sub(a);
      this.glide = false;
    }
    if (this.cut) {
      this.posOff.copy(this.dPos);
      this.lookOff.copy(this.dLook);
      this.fov = fov;
      this.cut = false;
    } else {
      this.posOff.lerp(this.dPos, 1 - Math.exp(-kPos * dt));
      this.lookOff.lerp(this.dLook, 1 - Math.exp(-kLook * dt));
      this.fov += (fov - this.fov) * (1 - Math.exp(-kFov * dt));
    }

    const cam = this.camera;
    cam.position.copy(a).add(this.posOff);
    this.target.copy(a).add(this.lookOff);
    if (mode === 'chase' && fr) {
      const s = (0.02 * speedK + (fr.mode === 'sprint' && !fr.finished ? 0.025 : 0)) * (this.shake ? 1 : 0);
      cam.position.x += Math.sin(ctx.time * 29) * s;
      cam.position.y += Math.sin(ctx.time * 25.3 + 1) * s;
    }
    cam.position.y = Math.max(0.6, cam.position.y);
    cam.lookAt(this.target);
    if (Math.abs(cam.fov - this.fov) > 0.01) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
  }

  /** The middle of a group of camels. */
  private groupAt(group: Runner[]): Vector3 {
    const at = this.middle.set(0, 0, 0);
    for (const r of group) at.add(r.pos);
    return at.divideScalar(group.length);
  }

  /** Where a point `height` above `ground` is on screen, 0..1 from the top left; `off` when it is out of the picture. */
  toScreen(ground: Vector3, height: number): { x: number; y: number; metre: number; off: boolean } {
    const cam = this.camera;
    cam.updateMatrixWorld();
    const p = this.from.copy(ground).setY(ground.y + height).applyMatrix4(cam.matrixWorldInverse);
    if (p.z > -1) return { x: p.x < 0 ? 0 : 1, y: 1, metre: 0, off: true }; // behind the camera
    const metre = cam.projectionMatrix.elements[5] / (-2 * p.z); // how tall a metre is there, as a share of the screen's height
    p.applyMatrix4(cam.projectionMatrix);
    return { x: (p.x + 1) / 2, y: (1 - p.y) / 2, metre, off: Math.abs(p.x) > 1 || Math.abs(p.y) > 1 };
  }
}
