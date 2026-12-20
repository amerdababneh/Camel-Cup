/** Pace: economical gallop that wins stamina back. Sprint: top speed, burns stamina. */
export type RunMode = 'pace' | 'sprint';

/** What the player asks of their camel this frame. */
export interface PlayerInput {
  /** A mode picked this frame (W/S, Space toggles, or the PACE / SPRINT buttons); null keeps the current one. */
  mode: RunMode | 'toggle' | null;
  steer: number; // -1 = toward the left rail, +1 = toward the right rail
}

export const NO_INPUT: PlayerInput = { mode: null, steer: 0 };
