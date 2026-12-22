import { AUDIO_ON, type Settings } from '../settings';
import { $, icon, show } from './dom';

export interface SettingsHandlers {
  /** One setting changed (already written into the settings object). */
  change<K extends keyof Settings>(key: K, value: Settings[K]): void;
  close(): void;
}

const isFullscreen = () => !!(document.fullscreenElement || (document as { webkitFullscreenElement?: Element }).webkitFullscreenElement);
const canFullscreen = () => !!(document.fullscreenEnabled || (document as { webkitFullscreenEnabled?: boolean }).webkitFullscreenEnabled);

/** Enter or leave full screen (with the webkit fallback for older Safari). */
export function toggleFullscreen() {
  const d = document as Document & { webkitExitFullscreen?: () => Promise<void> };
  const el = d.documentElement as HTMLElement & { webkitRequestFullscreen?: (o?: FullscreenOptions) => Promise<void> };
  if (isFullscreen()) (d.exitFullscreen || d.webkitExitFullscreen)?.call(d)?.catch?.(() => {});
  else (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el, { navigationUI: 'hide' })?.catch?.(() => {});
}

const tile = (ico: string, name: string, control: string, sub = '', id = '', cls = '') =>
  `<label class="set-tile${cls ? ' ' + cls : ''}"${id ? ` id="${id}"` : ''}>${icon(ico, 'set-ico')}<span class="set-name">${name}${sub ? `<small>${sub}</small>` : ''}</span>${control}</label>`;
const seg = (id: string, label: string, options: [string, string, string?][]) =>
  `<div class="seg" id="${id}" role="radiogroup" aria-label="${label}">${options
    .map(([v, text, l]) => `<button type="button" role="radio" data-v="${v}"${l ? ` lang="${l}" class="lang-name"` : ''}>${text}</button>`)
    .join('')}</div>`;
const sw = (id: string) => `<input type="checkbox" class="switch" role="switch" id="${id}" />`;

/** The settings screen: on/off switches and toggle-button groups, closed with the X or DONE. */
export class SettingsView {
  static readonly template = /* html */ `
<div id="settings" class="overlay hidden">
  <div class="sheet settings-sheet">
    <button class="panel-x" id="set-close" aria-label="Close">${icon('i-x')}</button>
    <div class="sheet-title">Settings</div>
    <div class="set-grid">
      ${tile('i-note', 'Ambience', sw('set-ambience'), 'Crowd, wind and engines')}
      ${tile('i-sound', 'Sound effects', sw('set-sfx'), 'Horns, hooves and countdown')}
      ${tile('i-mic', 'Commentary', sw('set-commentary'), 'Arabic race caller', 'set-commentary-tile')}
      ${tile('i-globe', 'Language', seg('set-lang', 'Language', [['ar', 'العربية', 'ar'], ['en', 'English', 'en']]))}
      ${tile('i-sparkle', 'Graphics', seg('set-quality', 'Graphics', [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']]))}
      ${tile('i-hand', 'Controls', seg('set-controls', 'Controls', [['fingers', 'Two-finger'], ['easy', 'Easy']]), 'Alternate taps to pace, swipe down to run')}
      ${tile('i-camera', 'Camera', seg('set-camera', 'Camera', [['chase', 'Chase'], ['side', 'Side'], ['tv', 'TV']]), '', 'set-camera-tile')}
      ${tile('i-keys', 'Key hints', sw('set-hints'))}
      ${tile('i-shake', 'Camera shake', sw('set-shake'))}
      ${tile('i-expand', 'Full screen', sw('set-full'), '', 'set-full-tile')}
    </div>
    <button class="btn primary panel-cta" id="set-done">DONE</button>
  </div>
</div>`;

  private settings!: Settings;
  private on!: SettingsHandlers;

  constructor() {
    $('set-close').onclick = () => this.on.close();
    $('set-done').onclick = () => this.on.close();


    // two audio switches; turning one on restores its usual level
    const audio = (id: string, key: 'ambience' | 'sfx') =>
      $(id).addEventListener('input', () => this.set(key, $<HTMLInputElement>(id).checked ? AUDIO_ON[key] : 0));
    audio('set-ambience', 'ambience');
    audio('set-sfx', 'sfx');
    $('set-hints').addEventListener('input', () => this.set('hints', $<HTMLInputElement>('set-hints').checked));
    $('set-commentary').addEventListener('input', () => this.set('commentary', $<HTMLInputElement>('set-commentary').checked));
    $('set-shake').addEventListener('input', () => this.set('shake', $<HTMLInputElement>('set-shake').checked));

    for (const [id, key] of [
      ['set-lang', 'lang'],
      ['set-quality', 'quality'],
      ['set-camera', 'camera'],
      ['set-controls', 'controls'],
    ] as const)
      $(id).addEventListener('click', (e) => {
        const b = (e.target as HTMLElement).closest<HTMLElement>('[data-v]');
        if (!b || b.getAttribute('aria-checked') === 'true') return;
        markSeg($(id), b.dataset.v!);
        this.set(key, b.dataset.v as Settings[typeof key]);
      });

    // full screen: hidden where pages can't go full screen (iPhone)
    $('set-full-tile').hidden = !canFullscreen();
    const full = $<HTMLInputElement>('set-full');
    const fsSync = () => (full.checked = isFullscreen());
    full.addEventListener('change', () => {
      toggleFullscreen();
      setTimeout(fsSync, 500); // undo the tick if the browser refused
    });
    document.addEventListener('fullscreenchange', fsSync);
    document.addEventListener('webkitfullscreenchange', fsSync);
  }

  get isOpen(): boolean {
    return !$('settings').classList.contains('hidden');
  }

  /** In a multiplayer room the TV director picks the cameras of a host that only shows the race, and only the host's screen has the race caller. */
  show(settings: Settings, on: SettingsHandlers, room: 'host' | 'guest' | null = null) {
    this.settings = settings;
    this.on = on;
    $('set-camera-tile').hidden = room === 'host';
    $('set-commentary-tile').hidden = room === 'guest';
    this.sync();
    show('settings', true);
  }

  hide() {
    show('settings', false);
  }

  /** Reflect the settings object in the controls (also after the C / 1–3 camera keys). */
  sync() {
    const s = this.settings;
    if (!s) return;
    $<HTMLInputElement>('set-ambience').checked = s.ambience > 0;
    $<HTMLInputElement>('set-sfx').checked = s.sfx > 0;
    markSeg($('set-lang'), s.lang);
    markSeg($('set-quality'), s.quality);
    markSeg($('set-camera'), s.camera);
    markSeg($('set-controls'), s.controls);
    $<HTMLInputElement>('set-hints').checked = s.hints;
    $<HTMLInputElement>('set-commentary').checked = s.commentary;
    $<HTMLInputElement>('set-shake').checked = s.shake;
    $<HTMLInputElement>('set-full').checked = isFullscreen();
  }

  private set<K extends keyof Settings>(key: K, value: Settings[K]) {
    this.settings[key] = value;
    this.on.change(key, value);
  }
}

/** A toggle-button group: the button whose data-v matches is the chosen one. */
function markSeg(group: HTMLElement, value: string) {
  for (const b of group.querySelectorAll<HTMLElement>('[data-v]')) b.setAttribute('aria-checked', String(b.dataset.v === value));
}
