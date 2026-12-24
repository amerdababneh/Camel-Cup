import { tr } from '../i18n/locale';
import type { Controls } from '../settings';
import { $, segmented } from './dom';

/** What each way of riding asks of the fingers. */
const HOW: Record<Controls, string> = {
  fingers: 'Swipe down to run, tap to pace',
  easy: 'Hold the Sprint and Pace buttons',
};

/** Two-finger or Easy, picked where the name and the camel are (touch screens only). It is the same choice as in Settings. */
export const controlsChoice = (id: string) =>
  `<div class="ctl-choice hidden" id="${id}"><div class="dist-pill"><span class="dp-label">Controls</span><div class="seg"></div></div><p></p></div>`;

/** Show what is chosen; `pick` is told of another choice. */
export function drawControls(id: string, chosen: Controls, pick: (c: Controls) => void) {
  const box = $(id);
  box.classList.remove('hidden');
  segmented<Controls>(box.querySelector('.seg')!, ['fingers', 'easy'], chosen, (c) => tr(c === 'fingers' ? 'Two-finger' : 'Easy'), pick);
  box.querySelector('p')!.textContent = tr(HOW[chosen]);
}
