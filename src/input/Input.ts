import type { PlayerInput, RunMode } from './PlayerInput';

const GAME_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

/** On-screen buttons: arrows are held, PACE / SPRINT are taps. */
export interface TouchState {
  left: boolean;
  right: boolean;
  mode: RunMode | null;
}

/** Keyboard + on-screen buttons. W/↑ sprint, S/↓ pace, Space switches, A/D or ←/→ drift. */
export class Input {
  private held = new Set<string>();
  private pressed = new Set<string>();
  readonly touch: TouchState = { left: false, right: false, mode: null };

  constructor() {
    addEventListener('keydown', (e) => {
      if (GAME_KEYS.has(e.code) && !(e.target instanceof HTMLButtonElement && e.code === 'Space')) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.held.add(e.code);
    });
    addEventListener('keyup', (e) => this.held.delete(e.code));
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
    const p = this.pressed;
    const left = h.has('KeyA') || h.has('ArrowLeft') || this.touch.left;
    const right = h.has('KeyD') || h.has('ArrowRight') || this.touch.right;
    let mode: PlayerInput['mode'] = this.touch.mode;
    this.touch.mode = null;
    if (p.has('KeyW') || p.has('ArrowUp')) mode = 'sprint';
    else if (p.has('KeyS') || p.has('ArrowDown')) mode = 'pace';
    else if (p.has('Space')) mode = 'toggle';
    return { mode, steer: (right ? 1 : 0) - (left ? 1 : 0) };
  }

  endFrame() {
    this.pressed.clear();
  }
}
