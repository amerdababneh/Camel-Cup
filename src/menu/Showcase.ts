import { Frustum, Group, Matrix4, type PerspectiveCamera, Sphere, Vector3 } from 'three';
import { TRACK } from '../config';
import type { CamelLook, CamelView } from '../camel/types';
import type { CamelDef } from '../race/field';
import { SelectFx } from './SelectFx';

/**
 * Where the line-up stands: on the racing sand, out along the course, with the camera looking up the
 * track towards the finish (rails, palms, flags and the venue behind the camel).
 */
const ORIGIN = new Vector3(0, 0.02, -210);
/** The camels stand in a zig-zag up the track: either side of the centre, STEP metres apart along it. */
const SIDE = TRACK.width * 0.2;
const STEP = 8;
/** Each camel stands turned 45° to the camera: a three-quarter view of head, hump and flank. */
const YAW = (3 * Math.PI) / 4;
/** Camera relative to the selected camel (behind it, down the track), and the point it looks at. */
const CAM_OFF = new Vector3(-1.2, 2.7, -9.6);
const LOOK_OFF = new Vector3(-0.3, 1.55, 0);

const shot = new Frustum();
const toClip = new Matrix4();
/** Room for a camel and its evening shadow. */
const reach = new Sphere(new Vector3(), 9);

/**
 * The camel selection stage: every camel of the field standing in a zig-zag up the racing sand,
 * each turned 45°, with the camera gliding along the line to whichever one is selected, and a golden
 * ring, sparkles and a key light on the chosen one (see SelectFx).
 */
export class Showcase {
  readonly group = new Group();
  /** What the camera looks at: the shadow box and crowd heads follow it. */
  readonly focus = new Vector3();
  /** Key light, golden ring and sparkles on the chosen camel. Its light must be added to the scene root. */
  readonly fx = new SelectFx();
  private field: CamelDef[] = [];
  /** By place in the field; the ones still to be made are missing. */
  private views: CamelView[] = [];
  private spots: Vector3[] = [];
  private index = 0;
  /** Camera position and look target, eased towards the selected camel's framing. */
  private readonly camPos = new Vector3();
  private readonly look = new Vector3();
  private readonly wantPos = new Vector3();
  private readonly wantLook = new Vector3();
  private snapped = false;
  private time = 0;
  private turn = 0;

  constructor(private readonly makeCamel: (look: CamelLook) => CamelView) {
    this.group.visible = false;
    this.group.add(this.fx.group);
  }

  /** The line-up's camels, for their contact shadows. */
  camels: CamelView[] = [];

  /** Build the line-up for a new field (disposes the previous camels). `first`: only that camel for now, the others come with `fill`. */
  setField(field: CamelDef[], first?: number) {
    for (const v of this.camels) v.dispose();
    this.group.clear();
    this.group.add(this.fx.group);
    this.field = field;
    this.views = [];
    this.camels = [];
    // No. 1 furthest up the track; each next one STEP nearer, on the other side of the centre, so the
    // camel after the selected one stands beside it in the shot
    this.spots = field.map((_, i) => new Vector3(ORIGIN.x + (i % 2 ? -SIDE : SIDE), ORIGIN.y, ORIGIN.z - (i - (field.length - 1) / 2) * STEP));
    this.snapped = false;
    if (first !== undefined) this.make(first);
    else while (this.fill());
  }

  /** Makes the next camel missing from the line-up. False when they all stand there. */
  fill(): boolean {
    const i = this.field.findIndex((_, k) => !this.views[k]);
    if (i >= 0) this.make(i);
    return i >= 0;
  }

  private make(i: number) {
    const v = this.makeCamel(this.field[i].look);
    v.root.position.copy(this.spots[i]);
    v.root.rotation.y = YAW;
    this.group.add(v.root);
    this.views[i] = v;
    this.camels.push(v);
  }

  /** Select a camel; the camera glides there over the next second. */
  select(i: number, snap = false) {
    const prev = this.index;
    this.index = Math.max(0, Math.min(this.field.length - 1, i));
    if (snap) this.snapped = false;
    if (this.index !== prev) this.fx.changed();
  }

  show(on: boolean) {
    this.group.visible = on;
    this.fx.show(on);
    if (on) this.snapped = false;
  }

  /** Idle animation, the camera move and the chosen camel's shine. Call only while the selection screen is up. */
  update(dt: number, camera: PerspectiveCamera, heightPx: number) {
    this.time += dt;
    this.turn++;
    const p = this.spots[this.index];
    if (!p) return;
    // a slow breathing drift so the shot never freezes
    const drift = Math.sin(this.time * 0.25) * 0.35;
    // narrow (portrait) screens need the camera further back to fit head to hooves
    const back = Math.min(1.9, Math.max(1, 1.25 / camera.aspect));
    this.wantPos.copy(CAM_OFF).multiplyScalar(back).add(p);
    this.wantPos.x -= p.x * 0.55; // towards the middle of the track, so both rails are in the shot
    this.wantPos.x += drift;
    this.wantPos.y += Math.sin(this.time * 0.31) * 0.12;
    this.wantLook.copy(p).add(LOOK_OFF);
    if (!this.snapped) {
      this.camPos.copy(this.wantPos);
      this.look.copy(this.wantLook);
      this.snapped = true;
    }
    // critically-damped glide: quick to leave, soft to arrive; it lifts a little while travelling
    const k = 1 - Math.exp(-4.2 * dt);
    const travel = Math.min(1, this.wantPos.distanceTo(this.camPos) / STEP);
    this.camPos.lerp(this.wantPos, k);
    this.look.lerp(this.wantLook, 1 - Math.exp(-5.5 * dt));
    camera.position.copy(this.camPos);
    camera.position.y += travel * 0.9;
    camera.position.z -= travel * 1.6;
    if (camera.fov !== 38) {
      camera.fov = 38;
      camera.updateProjectionMatrix();
    }
    camera.lookAt(this.look);
    camera.updateMatrixWorld();
    // the camels out of the shot (their shadows too) are left out, and those further off breathe at a third of the rate
    shot.setFromProjectionMatrix(toClip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.views.forEach((v, i) => {
      reach.center.copy(this.spots[i]);
      v.root.visible = shot.intersectsSphere(reach);
      if (!v.root.visible) return;
      const near = Math.abs(i - this.index) < 2;
      if (near || (this.turn + i) % 3 === 0) v.update(near ? dt : dt * 3, 0, 0);
    });
    this.focus.copy(p);
    this.fx.update(dt, this.views[this.index], camera, heightPx);
  }
}
