import type { TouchState } from '../input/Input';
import type { RunMode } from '../input/PlayerInput';
import { $, icon, show } from './dom';

/**
 * Race buttons: drift arrows bottom left, PACE and SPRINT bottom right. They work with touch and the
 * mouse and write into the input's touch state; the lit one shows the camel's current mode.
 */
export class TouchControls {
  static readonly template = /* html */ `
<div id="touch" class="controls hidden">
  <div class="c-steer">
    <button class="steer-btn" data-k="left" aria-label="Drift left">${icon('i-chev-l')}</button>
    <button class="steer-btn" data-k="right" aria-label="Drift right">${icon('i-chev-r')}</button>
  </div>
  <div class="c-modes">
    <button class="mode-btn pace" data-m="pace">${icon('i-gauge')}<span>Pace</span><kbd>S</kbd></button>
    <button class="mode-btn sprint" data-m="sprint">${icon('i-bolt')}<span>Sprint</span><kbd>W</kbd></button>
  </div>
</div>`;

  private mode: RunMode | null = null;
  private spent = false;

  bind(state: TouchState) {
    $('touch').querySelectorAll<HTMLButtonElement>('.steer-btn').forEach((btn) => {
      const k = btn.dataset.k as 'left' | 'right';
      const set = (v: boolean) => (e: Event) => {
        e.preventDefault();
        state[k] = v;
        btn.classList.toggle('down', v);
      };
      btn.addEventListener('pointerdown', set(true));
      btn.addEventListener('pointerup', set(false));
      btn.addEventListener('pointercancel', set(false));
      btn.addEventListener('pointerleave', set(false));
    });
    $('touch').querySelectorAll<HTMLButtonElement>('.mode-btn').forEach((btn) => {
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        state.mode = btn.dataset.m as RunMode;
      });
    });
  }

  /** Light the button of the current mode; SPRINT greys out while the camel is spent. */
  setMode(mode: RunMode, spent: boolean) {
    if (mode === this.mode && spent === this.spent) return;
    this.mode = mode;
    this.spent = spent;
    for (const b of $('touch').querySelectorAll<HTMLElement>('.mode-btn')) b.classList.toggle('active', b.dataset.m === mode);
    $('touch').querySelector('.sprint')!.classList.toggle('spent', spent);
  }

  show(visible: boolean) {
    show('touch', visible);
  }
}
