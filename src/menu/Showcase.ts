import { Group, type PerspectiveCamera, Vector3 } from 'three';
import { COURSE } from '../config';
import type { CamelLook, CamelView } from '../camel/types';
import type { CamelDef } from '../race/field';
import { duneHeight } from '../world/terrain';

/** Where the line-up stands: open desert just past the far end of the course, dunes beyond. */
const ORIGIN = new Vector3(0, 0, COURSE.zMin - 95);
/** Gap between camels along the line (metres). */
const SPACING = 7.5;
/** Each camel stands turned 45° to the camera: a three-quarter view of head, hump and flank. */
const YAW = -Math.PI / 4;
/** Camera relative to the selected camel, and the point it looks at. */
const CAM_OFF = new Vector3(1.6, 2.3, 8.2);
const LOOK_OFF = new Vector3(0.4, 1.35, 0);

/**
 * The camel selection stage: every camel of the field standing in a row in the open desert,
 * each turned 45°, with the camera gliding along the line to whichever one is selected.
 */
export class Showcase {
  readonly group = new Group();
  /** What the camera looks at: the shadow box and crowd heads follow it. */
  readonly focus = new Vector3();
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

  constructor(private readonly makeCamel: (look: CamelLook) => CamelView) {
    this.group.visible = false;
  }

  /** Where the line-up's camels stand, for Low quality's blob shadows. */
  get stands(): readonly Vector3[] {
    return this.spots;
  }

  static readonly YAW = YAW;

  /** Build the line-up for a new field (disposes the previous camels). */
  setField(field: CamelDef[]) {
    for (const v of this.views) {
      this.group.remove(v.root);
      v.dispose();
    }
    this.group.clear();
    this.views = [];
    this.spots = [];
    field.forEach((d, i) => {
      const x = ORIGIN.x + (i - (field.length - 1) / 2) * SPACING;
      const z = ORIGIN.z + Math.sin(i * 1.7) * 0.6; // not a ruler-straight line
      const p = new Vector3(x, duneHeight(x, z), z);
      const v = this.makeCamel(d.look);
      v.root.position.copy(p);
      v.root.rotation.y = YAW;
      this.group.add(v.root);
      this.views.push(v);
      this.spots.push(p);
    });
    this.snapped = false;
  }

  /** Select a camel; the camera glides there over the next second. */
  select(i: number, snap = false) {
    this.index = Math.max(0, Math.min(this.views.length - 1, i));
    if (snap) this.snapped = false;
  }

  show(on: boolean) {
    this.group.visible = on;
    if (on) this.snapped = false;
  }

  /** Idle animation and the camera move. Call only while the selection screen is up. */
  update(dt: number, camera: PerspectiveCamera) {
    this.time += dt;
    for (const v of this.views) v.update(dt, 0, 0);
    const p = this.spots[this.index];
    if (!p) return;
    // a slow breathing drift so the shot never freezes
    const drift = Math.sin(this.time * 0.25) * 0.35;
    // narrow (portrait) screens need the camera further back to fit head to hooves
    const back = Math.min(1.9, Math.max(1, 1.25 / camera.aspect));
    this.wantPos.copy(CAM_OFF).multiplyScalar(back).add(p);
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
    const travel = Math.min(1, Math.abs(this.wantPos.x - this.camPos.x) / SPACING);
    this.camPos.lerp(this.wantPos, k);
    this.look.lerp(this.wantLook, 1 - Math.exp(-5.5 * dt));
    camera.position.copy(this.camPos);
    camera.position.y += travel * 0.9;
    camera.position.z += travel * 1.6;
    if (camera.fov !== 38) {
      camera.fov = 38;
      camera.updateProjectionMatrix();
    }
    camera.lookAt(this.look);
    this.focus.copy(p);
  }
}
