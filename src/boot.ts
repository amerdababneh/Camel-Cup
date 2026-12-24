import { CamelAudio } from './audio/CamelAudio';
import { tr } from './i18n/locale';
import { loadSettings } from './settings';
import { Hud, type HomeHandlers } from './ui/Hud';
import { isTouchDevice } from './util/device';
import { nextFrame } from './util/nextFrame';

/** Mount the interactive home before downloading Three.js or creating a WebGL context. */
export function boot(ui: HTMLElement) {
  const settings = loadSettings();
  const hud = new Hud(ui);
  hud.setLanguage(settings.lang);
  document.body.classList.toggle('touch-ui', isTouchDevice());
  const audio = new CamelAudio();
  audio.setVolumes(settings.ambience, settings.sfx);
  audio.setMuted(settings.muted);

  let actions: HomeHandlers | undefined;
  let pending: keyof HomeHandlers | undefined;
  const choose = (key: keyof HomeHandlers) => {
    if (actions) return actions[key]();
    // Unlock mobile audio during the original gesture, even on a cold network.
    if (key !== 'settings') audio.start();
    pending = key;
    ui.classList.add('opening');
    document.getElementById('home')!.inert = true;
  };
  hud.home.show({
    play: () => choose('play'), host: () => choose('host'),
    practice: () => choose('practice'), settings: () => choose('settings'),
  });
  // two seconds in, a fact about camels, unless the player has opened something by then
  setTimeout(() => hud.home.isIdle && !hud.settings.isOpen && hud.home.trivia.show(), 2000);

  // the page is on screen before the game's code takes the processor for itself; the code is on its way already (see vite.config.ts)
  void nextFrame().then(() => import('./Game')).then(({ Game }) => {
    const game = new Game(document.getElementById('app')!, hud, settings, audio);
    if (import.meta.env.DEV) (window as unknown as { game: typeof game }).game = game;
    actions = game.homeActions;
    ui.classList.remove('opening');
    document.getElementById('home')!.inert = false;
    const loading = game.start();
    if (pending) actions[pending]();
    return loading;
  }).catch(error => {
    console.error('Game startup failed', error);
    hud.loader.progress(0, tr('Could not load the race'));
    hud.loader.show(() => location.reload());
    document.getElementById('ld-back')!.textContent = tr('Retry');
  });
}
