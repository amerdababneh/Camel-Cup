import { setLanguage } from '../i18n/locale';
import type { Lang } from '../settings';
import { AskView } from './AskView';
import { HomeView } from './HomeView';
import { Loader } from './Loader';
import { LobbyView } from './LobbyView';
import { MenuView } from './MenuView';
import { Messages } from './Messages';
import { PauseView } from './PauseView';
import { PracticeView } from './PracticeView';
import { RaceHud } from './RaceHud';
import { ResultsView } from './ResultsView';
import { SettingsView } from './SettingsView';
import { SwipeGuide } from './SwipeGuide';
import { TouchControls } from './TouchControls';

export type { HomeHandlers } from './HomeView';
export type { LobbyHandlers } from './LobbyView';
export type { MenuHandlers } from './MenuView';
export type { PauseHandlers } from './PauseView';
export type { ResultsHandlers } from './ResultsView';
export type { SettingsHandlers } from './SettingsView';

/** The screens around a race: a rider's phone in a room has its own (see pad/Pad) and leaves these out. */
const AROUND = [Loader, MenuView, LobbyView, HomeView] as const;

/**
 * Mounts every UI view into the root once and exposes them by role.
 * Template order is the DOM (and so the stacking) order.
 */
export class Hud {
  private readonly root: HTMLElement;
  readonly loader: Loader;
  readonly race = new RaceHud();
  readonly messages = new Messages();
  readonly menu = new MenuView();
  readonly lobby = new LobbyView();
  readonly home = new HomeView();
  readonly pause = new PauseView();
  readonly ask = new AskView();
  readonly results = new ResultsView();
  readonly settings: SettingsView;
  readonly touch = new TouchControls();
  readonly guide = new SwipeGuide();
  readonly practice = new PracticeView(this.guide);

  constructor(root: HTMLElement, raceOnly = false) {
    root.innerHTML = [Loader, RaceHud, Messages, MenuView, LobbyView, HomeView, PauseView, SettingsView, ResultsView, AskView, TouchControls, SwipeGuide, PracticeView]
      .filter((v) => !raceOnly || !(AROUND as readonly unknown[]).includes(v))
      .map((v) => v.template)
      .join('\n');
    this.root = root;
    this.loader = new Loader();
    this.settings = new SettingsView();
  }

  /** Switch language: static text in place, then redraw the views built from data. */
  setLanguage(lang: Lang) {
    setLanguage(lang, this.root);
    this.menu.refresh();
    this.lobby.refresh();
    this.race.refresh();
    this.results.refresh();
    this.practice.refresh();
  }
}
