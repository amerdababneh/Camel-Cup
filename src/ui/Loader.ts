import { GAME_TITLE, GAME_TITLE_AR } from '../config';
import { $ } from './dom';

/** Loading screen: logo and progress bar. */
export class Loader {
  static readonly template = /* html */ `
<div id="loader" class="loader">
  <div class="ld-sky"></div>
  <div class="ld-center">
    <div class="logo" role="img" aria-label="${GAME_TITLE} · ${GAME_TITLE_AR}"><img class="logo-img en" src="${import.meta.env.BASE_URL}ui/logo-en.webp" alt="" /><img class="logo-img ar" src="${import.meta.env.BASE_URL}ui/logo-ar.webp" alt="" /></div>
    <div class="ld-bar"><i id="ld-fill"></i></div>
    <div class="ld-row"><span id="ld-label">Loading</span><span id="ld-pct">0%</span></div>
  </div>
  <div class="orbit-mark"><img src="${import.meta.env.BASE_URL}ui/orbit-home.svg" alt="Orbit Originals" /></div>
</div>`;

  progress(fraction: number, label: string) {
    const pct = Math.round(Math.min(1, Math.max(0, fraction)) * 100);
    $('ld-fill').style.width = `${pct}%`;
    $('ld-pct').textContent = `${pct}%`;
    $('ld-label').textContent = label; // already translated by the caller
  }

  hide() {
    const l = $('loader');
    l.classList.add('done');
    window.setTimeout(() => l.remove(), 900);
  }
}
