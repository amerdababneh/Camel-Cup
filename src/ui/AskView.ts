import { tr } from '../i18n/locale';
import { codeOf } from '../input/keys';
import { $, show } from './dom';

/** A question over everything else, asked before something that can't be taken back. */
export class AskView {
  static readonly template = /* html */ `
<div id="ask" class="overlay hidden" role="alertdialog" aria-modal="true" aria-labelledby="ask-title" aria-describedby="ask-text">
  <div class="sheet ask-sheet">
    <div class="sheet-title" id="ask-title"></div>
    <p class="ask-text" id="ask-text"></p>
    <div class="sheet-buttons"><button class="btn primary" id="ask-no"></button><button class="btn danger" id="ask-yes"></button></div>
  </div>
</div>`;

  private stay: () => void = () => {};

  get isOpen(): boolean {
    return !$('ask').classList.contains('hidden');
  }

  /** `title`, `text` and `yes` (the button that goes ahead) come translated; `stay` is called when the answer is no. */
  show(title: string, text: string, yes: string, go: () => void, stay: () => void = () => {}) {
    this.stay = stay;
    $('ask-title').textContent = title;
    $('ask-text').textContent = text;
    $('ask-yes').textContent = yes;
    $('ask-no').textContent = tr('Stay');
    $('ask-yes').onclick = () => {
      show('ask', false);
      go();
    };
    $('ask-no').onclick = () => this.no();
    // Enter answers the question and nothing behind it; Esc goes on to the game, which calls `no`
    $('ask').onkeydown = (e) => {
      if (codeOf(e) !== 'Escape') e.stopPropagation();
    };
    show('ask', true);
    $('ask-no').focus();
  }

  no() {
    show('ask', false);
    this.stay();
  }
}
