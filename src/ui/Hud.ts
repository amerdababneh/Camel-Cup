import { setLanguage } from '../i18n/locale';
import type { Lang } from '../settings';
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
import { TouchControls } from './TouchControls';

export type { HomeHandlers } from './HomeView';
export type { LobbyHandlers } from './LobbyView';
export type { MenuHandlers } from './MenuView';
export type { PauseHandlers } from './PauseView';
export type { ResultsHandlers } from './ResultsView';
export type { SettingsHandlers } from './SettingsView';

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
  readonly results = new ResultsView();
  readonly settings: SettingsView;
  readonly touch = new TouchControls();
  readonly practice = new PracticeView();

  constructor(root: HTMLElement) {
    root.innerHTML = [Loader, RaceHud, Messages, MenuView, LobbyView, HomeView, PauseView, SettingsView, ResultsView, TouchControls, PracticeView].map((v) => v.template).join('\n');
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
