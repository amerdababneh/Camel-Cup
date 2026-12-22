import { lang } from '../i18n/locale';
import { TRIVIA } from '../i18n/trivia';
import { arabicDigits } from '../util/format';
import { load, store } from '../util/storage';
import { $, icon, show } from './dom';

const SEEN_KEY = 'camel-cup.trivia';
const CLOSING_KEYS = new Set(['Escape', 'Enter', 'NumpadEnter', 'Space']);

/** A fact at random: none comes back before this device has shown them all. */
function nextFact() {
  const all = TRIVIA.map((_, i) => i);
  let seen = load(SEEN_KEY).split(',').filter(Boolean).map(Number);
  let left = all.filter((i) => !seen.includes(i));
  if (!left.length) {
    left = all.filter((i) => i !== seen.at(-1)); // a new round, but not with the fact that ended the last one
    seen = [];
  }
  const fact = left[Math.floor(Math.random() * left.length)];
  store(SEEN_KEY, [...seen, fact].join());
  return TRIVIA[fact];
}

/** "Did you know…?": one fact on a small pop-up card over the home screen (see boot). */
export class TriviaCard {
  static readonly template = /* html */ `
<div class="overlay hidden" id="trivia" role="dialog" aria-modal="true" aria-labelledby="trivia-title" aria-describedby="trivia-fact">
  <div class="sheet trivia-card">
    <img class="trivia-camel" src="${import.meta.env.BASE_URL}ui/camels/1-c08a4f.webp" width="240" height="160" fetchpriority="low" alt="" />
    <button class="panel-x" id="trivia-x" aria-label="Close">${icon('i-x')}</button>
    <div class="sheet-title" id="trivia-title">Did you know…?</div>
    <p class="trivia-fact" id="trivia-fact"></p>
    <button class="btn primary panel-cta" id="trivia-ok">Got it</button>
  </div>
</div>`;

  show() {
    const fact = nextFact();
    $('trivia-fact').textContent = lang() === 'ar' ? arabicDigits(fact.ar) : fact.en;
    $('trivia-x').onclick = $('trivia-ok').onclick = () => this.hide();
    $('trivia').onclick = (e) => e.target === $('trivia') && this.hide(); // a tap beside the card
    addEventListener('keydown', this.onKey, true);
    show('trivia', true);
    $('trivia-ok').focus();
  }

  hide() {
    removeEventListener('keydown', this.onKey, true);
    show('trivia', false);
  }

  /** The keys that close the card do nothing else: on the home screen they would start the game or open the settings. */
  private readonly onKey = (e: KeyboardEvent) => {
    if (!CLOSING_KEYS.has(e.code)) return;
    e.preventDefault();
    e.stopPropagation();
    this.hide();
  };
}
