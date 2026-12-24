import { bindModeButtons } from '../input/holdMode';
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
  <div class="swipe-zone" id="swipe-zone" aria-label="Two-finger controls">
    <i class="sz-half left" id="sz-left"></i><i class="sz-half right" id="sz-right"></i>
  </div>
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
  private releaseButtons?: () => void;
  private spent = false;

  bind(state: TouchState) {
    // on iPhones, a resting finger or a double tap would bring up the magnifying glass
    $('touch').addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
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
    const releaseModes = bindModeButtons($('touch').querySelectorAll<HTMLButtonElement>('.mode-btn'), mode => state.mode = mode);
    this.releaseButtons = () => {
      releaseModes();
      state.left = state.right = false;
      $('touch').querySelectorAll('.steer-btn').forEach(b => b.classList.remove('down'));
    };
    window.addEventListener('blur', this.releaseButtons);
  }

  /**
   * Two-finger controls: the race view itself is the touch area (swipe down in turn to run, tap to pace,
   * swipe sideways to drift) and the buttons go. Easy Controls: the PACE / SPRINT buttons and the arrows.
   */
  setFingers(on: boolean) {
    this.releaseButtons?.();
    document.documentElement.classList.toggle('fingers', on);
  }

  /** Light the half of the screen a finger just used. */
  flash(side: 'left' | 'right', kind: 'hit' | 'miss' | 'tap') {
    const el = $(side === 'left' ? 'sz-left' : 'sz-right');
    el.classList.remove('hit', 'miss', 'tap');
    void el.offsetWidth; // restart the animation
    el.classList.add(kind);
  }

  /** Light the button of the current mode; SPRINT greys out while the camel is spent. */
  setMode(mode: RunMode | null, spent: boolean) {
    if (mode === this.mode && spent === this.spent) return;
    this.mode = mode;
    this.spent = spent;
    for (const b of $('touch').querySelectorAll<HTMLElement>('.mode-btn')) b.classList.toggle('active', b.dataset.m === mode);
    $('touch').querySelector('.sprint')!.classList.toggle('spent', spent);
  }

  show(visible: boolean) {
    if (!visible) this.releaseButtons?.();
    show('touch', visible);
  }
}
