import type { RunMode } from './PlayerInput';

/** The last held button wins. Releasing it restores any button still held. */
export function bindModeButtons(buttons: NodeListOf<HTMLButtonElement>, change: (mode: RunMode | null) => void) {
  const held = new Map<number, RunMode>();
  const reset = () => {
    held.clear();
    change(null);
  };
  for (const button of buttons) {
    button.addEventListener('pointerdown', e => {
      e.preventDefault();
      button.setPointerCapture(e.pointerId);
      const mode = button.dataset.m as RunMode;
      held.set(e.pointerId, mode);
      change(mode);
    });
    const release = (e: PointerEvent) => {
      if (held.delete(e.pointerId)) change([...held.values()].at(-1) ?? null);
    };
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', release);
    button.addEventListener('lostpointercapture', release);
  }
  window.addEventListener('blur', reset);
  return reset;
}
