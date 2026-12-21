import { GAME_TITLE, GAME_TITLE_AR } from '../config';
import { $, icon, show } from './dom';
import { CROWN, GAMEPAD } from './mpArt';
import { toggleFullscreen } from './SettingsView';

export interface HomeHandlers {
  /** Single player: straight to the camel selection. */
  play: () => void;
  /** Multiplayer: host the race on this screen (phones join with the QR code). */
  host: () => void;
  /** The practice run: the camel alone on the track, learning the controls. */
  practice: () => void;
  settings: () => void;
}

/** Background art for the home screen: drop the image here (see README); the loading screen's gradient shows until it exists. */
export const HOME_BG = `${import.meta.env.BASE_URL}ui/home-bg.jpg`;

/**
 * Home screen, between loading and the camel selection: key art, the game title, Single player and
 * Multiplayer, settings and full screen, and the Orbit Originals mark.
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
  <div class="home-modes">
    <button class="btn primary home-play" id="btn-play">${icon('i-flag')}<span>Single player</span></button>
    <button class="btn home-play blue" id="btn-multi">${icon('i-camel')}<span>Multiplayer</span></button>
    <button class="home-small" id="btn-practice">${icon('i-hand')}<span>Practice</span></button>
  </div>
  <div class="overlay mp-overlay hidden" id="home-multi">
    <div class="mp-panel mp-role-panel">
      <button class="round-btn mp-back" id="btn-multi-back" aria-label="Back">${icon('i-chev-l')}</button>
      <h2 class="mp-title">Multiplayer</h2>
      <p class="mp-sub">Select this device role</p>
      <div class="mp-roles">
        <button class="mp-role host selected" data-role="host">${CROWN}<b>Host</b><span>Create a room</span><em>Create room</em></button>
        <button class="mp-role player" data-role="player">${GAMEPAD}<b>Player</b><span>Join a room</span><em>Join room</em></button>
      </div>
      <button class="btn primary mp-main" id="btn-multi-ok"><span>Confirm</span></button>
    </div>
  </div>
  <div class="orbit-mark"><img src="${import.meta.env.BASE_URL}ui/orbit-home.svg" alt="Orbit Originals" /></div>
</div>`;

  get isOpen() {
    return !$('home').classList.contains('hidden');
  }

  show(on: HomeHandlers) {
    $<HTMLButtonElement>('btn-play').onclick = on.play;
    // Multiplayer: pick this device's role, then Confirm (a double tap on a card confirms it too)
    let role: 'host' | 'player' = 'host';
    const go = () => {
      show('home-multi', false);
      if (role === 'host') on.host();
      // this device rides: the controller page asks for a name and the room ID
      else location.assign(`${location.pathname}?join=`);
    };
    const cards = $('home-multi').querySelectorAll<HTMLButtonElement>('.mp-role');
    cards.forEach((c) => {
      c.onclick = () => {
        role = c.dataset.role as 'host' | 'player';
        cards.forEach((x) => x.classList.toggle('selected', x === c));
      };
      c.ondblclick = go;
    });
    $<HTMLButtonElement>('btn-multi').onclick = () => show('home-multi', true);
    $<HTMLButtonElement>('btn-multi-back').onclick = () => show('home-multi', false);
    $<HTMLButtonElement>('btn-multi-ok').onclick = go;
    $<HTMLButtonElement>('btn-practice').onclick = on.practice;
    $<HTMLButtonElement>('home-settings').onclick = on.settings;
    $<HTMLButtonElement>('home-full').onclick = () => toggleFullscreen();
    show('home', true);
  }

  hide() {
    show('home-multi', false);
    show('home', false);
  }
}
