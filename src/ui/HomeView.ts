import { GAME_TITLE, GAME_TITLE_AR } from '../config';
import { $, icon, show } from './dom';
import { toggleFullscreen } from './SettingsView';

export interface HomeHandlers {
  play: () => void;
  settings: () => void;
}

/** Background art for the home screen: drop the image here (see README); the loading screen's gradient shows until it exists. */
export const HOME_BG = `${import.meta.env.BASE_URL}ui/home-bg.jpg`;

/**
 * Home screen, between loading and the camel selection: key art, the game title, PLAY,
 * settings and full screen, and the Orbit Originals mark.
 */
export class HomeView {
  static readonly template = /* html */ `
<div id="home" class="home hidden">
  <div class="home-bg" style="--art: url('${HOME_BG}')"><div class="ld-sky"></div><i class="home-art"></i></div>
  <div class="home-shade"></div>
  <div class="home-top">
    <button class="round-btn" id="home-full" aria-label="Full screen">${icon('i-expand')}</button>
    <button class="round-btn" id="home-settings" aria-label="Settings">${icon('i-gear')}</button>
  </div>
  <div class="home-center">
    <h1 class="sr-only">${GAME_TITLE} · ${GAME_TITLE_AR}</h1>
    <div class="logo" role="img" aria-label="${GAME_TITLE} · ${GAME_TITLE_AR}"><img class="logo-img en" src="${import.meta.env.BASE_URL}ui/logo-en.webp" alt="" /><img class="logo-img ar" src="${import.meta.env.BASE_URL}ui/logo-ar.webp" alt="" /></div>
  </div>
  <button class="btn primary home-play" id="btn-play">${icon('i-flag')}<span>Play</span></button>
  <div class="orbit-mark"><img src="${import.meta.env.BASE_URL}ui/orbit-home.svg" alt="Orbit Originals" /></div>
</div>`;

  get isOpen() {
    return !$('home').classList.contains('hidden');
  }

  show(on: HomeHandlers) {
    $<HTMLButtonElement>('btn-play').onclick = on.play;
    $<HTMLButtonElement>('home-settings').onclick = on.settings;
    $<HTMLButtonElement>('home-full').onclick = () => toggleFullscreen();
    show('home', true);
  }

  hide() {
    show('home', false);
  }
}
