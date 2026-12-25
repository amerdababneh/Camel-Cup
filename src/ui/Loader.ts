import { GAME_TITLE, GAME_TITLE_AR } from '../config';
import { $ } from './dom';
import { factBox, newFact } from './fact';

/** Loading screen: logo and progress bar. */
export class Loader {
  static readonly template = /* html */ `
<div id="loader" class="loader hidden" role="dialog" aria-modal="true" aria-labelledby="ld-label">
  <div class="ld-sky"></div>
  <div class="ld-center">
    <div class="logo" role="img" aria-label="${GAME_TITLE} · ${GAME_TITLE_AR}"><img class="logo-img en" loading="lazy" src="${import.meta.env.BASE_URL}ui/logo-en.webp" alt="" /><img class="logo-img ar" loading="lazy" src="${import.meta.env.BASE_URL}ui/logo-ar.webp" alt="" /></div>
    <div class="ld-bar"><i id="ld-fill"></i></div>
    <div class="ld-row"><span id="ld-label">Loading</span><span id="ld-pct">0%</span></div>
    ${factBox('ld-fact')}
    <button id="ld-back" class="btn blue">Back</button>
  </div>
  <div class="orbit-mark"><img src="${import.meta.env.BASE_URL}ui/orbit-home.svg" alt="Orbit Originals" /></div>
</div>`;

  progress(fraction: number, label: string) {
    const pct = Math.round(Math.min(1, Math.max(0, fraction)) * 100);
    $('ld-fill').style.width = `${pct}%`;
    $('ld-pct').textContent = `${pct}%`;
    $('ld-label').textContent = label; // already translated by the caller
  }

  show(back: () => void) {
    newFact('ld-fact');
    for (const id of ['home', 'menu', 'lobby']) $(id).inert = true;
    $('loader').classList.remove('hidden');
    $('ld-back').onclick = back;
    $('ld-back').focus();
  }

  hide() {
    for (const id of ['home', 'menu', 'lobby']) $(id).inert = false;
    $('loader').classList.add('hidden');
    $('ld-back').onclick = null;
  }
}
