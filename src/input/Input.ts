import { codeOf } from './keys';
import type { PlayerInput, RunMode } from './PlayerInput';
import type { TwoFinger } from './TwoFinger';

const GAME_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);
const RUN_KEYS: Record<string, RunMode> = { KeyW: 'sprint', ArrowUp: 'sprint', Space: 'sprint', KeyS: 'pace', ArrowDown: 'pace' };

/** On-screen buttons: hold arrows, PACE or SPRINT. */
export interface TouchState {
  left: boolean;
  right: boolean;
  mode: RunMode | null;
}

/** Shared by the local rider and the phone remote. */
export function readTouch(touch: TouchState, fingers: TwoFinger | null) {
  const mode = touch.mode ?? fingers?.rhythm.mode ?? null;
  const steer = touch.left === touch.right ? fingers?.steer ?? 0 : touch.left ? -1 : 1;
  const drive = fingers && mode === 'sprint' ? fingers.rhythm.drive : 1;
  return { mode, steer, drive } as const;
}

/**
 * Keyboard + on-screen buttons. Hold W/↑ or Space to sprint, S/↓ to pace, A/D or ←/→ to drift.
 * On the screens around a ride the arrows move the focus and don't get here (see ui/Remote).
 */
export class Input {
  private held = new Set<string>();
  private pressed = new Set<string>();
  readonly touch: TouchState = { left: false, right: false, mode: null };
  /** The two-finger area on the race screen, while that is how this screen rides (null: buttons and keys). */
  fingers: TwoFinger | null = null;
  private lastRead = performance.now();

  constructor() {
    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement && e.target.type !== 'checkbox') return; // typing a name
      const pressable = e.target instanceof HTMLButtonElement || e.target instanceof HTMLInputElement; // Space presses a button or a switch
      const code = codeOf(e);
      if (GAME_KEYS.has(code) && !(pressable && code === 'Space')) e.preventDefault();
      if (!e.repeat) this.pressed.add(code);
      this.held.add(code);
    });
    addEventListener('keyup', (e) => this.held.delete(codeOf(e)));
    addEventListener('blur', () => this.held.clear());
  }

  /** True once per key press. */
  consume(code: string): boolean {
    const had = this.pressed.has(code);
    this.pressed.delete(code);
    return had;
  }

  read(): PlayerInput {
    const h = this.held;
    const now = performance.now();
    this.fingers?.update(Math.min(0.1, (now - this.lastRead) / 1000));
    this.lastRead = now;
    const touch = readTouch(this.touch, this.fingers);
    const steer = Number(h.has('KeyD') || h.has('ArrowRight')) - Number(h.has('KeyA') || h.has('ArrowLeft')) || touch.steer;
    let mode: RunMode | undefined;
    for (const code of h) mode = RUN_KEYS[code] ?? mode; // as with the buttons, the last one pressed wins
    return mode ? { mode, steer } : { ...touch, steer };
  }

  endFrame() {
    this.pressed.clear();
  }
}
