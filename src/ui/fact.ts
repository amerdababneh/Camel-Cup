import { lang } from '../i18n/locale';
import { TRIVIA } from '../i18n/trivia';
import { arabicDigits } from '../util/format';
import { load, store } from '../util/storage';
import { $ } from './dom';

const SEEN_KEY = 'camel-cup.trivia';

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

/** "Did you know…?" with one fact about camels, for the wait while the race loads. */
export const factBox = (id: string) => /* html */ `<div class="fact-box"><b>Did you know…?</b><p id="${id}"></p></div>`;

export function newFact(id: string) {
  const fact = nextFact();
  $(id).textContent = lang() === 'ar' ? arabicDigits(fact.ar) : fact.en;
}
