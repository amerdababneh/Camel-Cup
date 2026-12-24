import { GAME_TITLE, GAME_TITLE_AR } from '../config';
import { canFullscreen, toggleFullscreen } from '../util/fullscreen';
import { $, icon, show } from './dom';
import { CROWN, GAMEPAD } from './mpArt';
import { TriviaCard } from './TriviaCard';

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
export const HOME_BG = `${import.meta.env.BASE_URL}ui/home-bg.webp`;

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
    <div class="logo" role="img" aria-label="${GAME_TITLE} · ${GAME_TITLE_AR}"><img class="logo-img en" loading="lazy" src="${import.meta.env.BASE_URL}ui/logo-en.webp" alt="" /><img class="logo-img ar" loading="lazy" src="${import.meta.env.BASE_URL}ui/logo-ar.webp" alt="" /></div>
  </div>
  <div class="home-modes">
    <button class="btn primary home-play" id="btn-play">${icon('i-flag')}<span>Single player</span></button>
    <button class="btn home-play blue" id="btn-multi"><img class="home-camel" src="${import.meta.env.BASE_URL}ui/camels/1-c08a4f.webp" width="240" height="160" alt="" /><span>Multiplayer</span></button>
    <button class="home-small" id="btn-practice">${icon('i-hand')}<span>Practice</span></button>
  </div>
  <div class="overlay mp-overlay hidden" id="home-multi">
    <div class="mp-panel mp-role-panel">
      <button class="round-btn mp-back" id="btn-multi-back" aria-label="Back">${icon('i-chev-l')}</button>
      <h2 class="mp-title">Multiplayer</h2>
      <p class="mp-sub">Select this device role</p>
      <div class="mp-roles">
        <button class="mp-role host" id="btn-role-host">${CROWN}<b>Host</b><span>Show the race on this screen</span><em>Create room</em></button>
        <button class="mp-role player" id="btn-role-player">${GAMEPAD}<b>Player</b><span>Ride from this device</span><em>Join room</em></button>
      </div>
    </div>
  </div>
  <div class="orbit-mark"><img src="${import.meta.env.BASE_URL}ui/orbit-home.svg" alt="Orbit Originals" /></div>
  ${TriviaCard.template}
</div>`;

  readonly trivia = new TriviaCard();

  get isOpen() {
    return !$('home').classList.contains('hidden');
  }

  /** The player is still looking at this screen: nothing chosen yet, and no panel of it open. */
  get isIdle() {
    return this.isOpen && !$('home').inert && $('home-multi').classList.contains('hidden');
  }

  show(on: HomeHandlers) {
    $<HTMLButtonElement>('btn-play').onclick = on.play;
    // Multiplayer: each role is one button that goes straight there
    $<HTMLButtonElement>('btn-role-host').onclick = () => {
      show('home-multi', false);
      on.host();
    };
    // this device rides: the rider's page asks for a name and the room ID
    $<HTMLButtonElement>('btn-role-player').onclick = () => location.assign(`${location.pathname}?join=`);
    $<HTMLButtonElement>('btn-multi').onclick = () => show('home-multi', true);
    $<HTMLButtonElement>('btn-multi-back').onclick = () => show('home-multi', false);
    $<HTMLButtonElement>('btn-practice').onclick = on.practice;
    $<HTMLButtonElement>('home-settings').onclick = on.settings;
    $<HTMLButtonElement>('home-full').onclick = () => toggleFullscreen();
    show('home-full', canFullscreen());
    show('home', true);
  }

  hide() {
    this.trivia.hide();
    show('home-multi', false);
    show('home', false);
  }
}
