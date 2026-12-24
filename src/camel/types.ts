import type { Group, Vector3 } from 'three';

export interface CamelLook {
  number: number;
  coat: string;
  cloth: string; // saddle cloth
  accent: string; // trim, halter, robot jockey's helmet
}

/** What the race needs from a camel's visual, whether it's the GLB rig or the procedural placeholder. */
export interface CamelView {
  readonly root: Group;
  /** Camel origin → tip of the nose while running (race distance is measured at the nose). */
  readonly nose: number;
  /** Height of the top of the robot jockey, where the name over it stands. */
  readonly tagHeight: number;
  /**
   * Where the hooves are, in the camel's own space (root), with y = height above the sand; updated by
   * `update`. Empty when the visual has no feet to track. Used for the contact shadows.
   */
  readonly feet: readonly Vector3[];
  /** Advance animation. `effort` 0..1 drives the robot jockey's whip. Returns feet that struck the ground. */
  update(dt: number, speed: number, effort: number): number;
  /** Reaction to the owner's horn. */
  urge(): void;
  dispose(): void;
}
