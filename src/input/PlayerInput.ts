/** Pace: economical gallop that wins stamina back. Sprint: top speed, burns stamina. */
export type RunMode = 'pace' | 'sprint';

/** What the player asks of their camel this frame. */
export interface PlayerInput {
  /** Held button or active rhythm. Null releases forward motion. */
  mode: RunMode | null;
  steer: number; // -1 = toward the left rail, +1 = toward the right rail
  /**
   * How hard the sprint is ridden, 0..1 (default 1). The phone's two-finger run sets it from the swipe
   * rhythm: faster strokes, faster camel. Keys and the Easy Controls buttons always ride at 1.
   */
  drive?: number;
}

export const NO_INPUT: PlayerInput = { mode: null, steer: 0 };
