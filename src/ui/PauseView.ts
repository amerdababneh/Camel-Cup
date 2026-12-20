import { tr } from '../i18n/locale';
import { $, show } from './dom';

export interface PauseHandlers {
  resume(): void;
  restart(): void;
  menu(): void;
  settings(): void;
}

/** Pause sheet in a race: resume, restart, change camel, settings. */
export class PauseView {
  static readonly template = /* html */ `
<div id="pause" class="overlay hidden">
  <div class="sheet">
    <div class="sheet-title">Paused</div>
    <div class="sheet-buttons" id="pause-buttons"></div>
  </div>
</div>`;

  get isOpen(): boolean {
    return !$('pause').classList.contains('hidden');
  }

  show(on: PauseHandlers) {
    const btns = $('pause-buttons');
    btns.innerHTML = '';
    const add = (label: string, fn: () => void, primary = false) => {
      const b = document.createElement('button');
      b.className = 'btn' + (primary ? ' primary' : '');
      b.textContent = tr(label);
      b.onclick = fn;
      btns.appendChild(b);
    };
    add('Resume', on.resume, true);
    add('Restart race', on.restart);
    add('Change camel', on.menu);
    add('Settings', on.settings);
    show('pause', true);
  }

  hide() {
    show('pause', false);
  }
}
