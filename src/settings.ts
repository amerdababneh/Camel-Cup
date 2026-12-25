import { isTablet, isTouchDevice, isTV, isWeakPhone } from './util/device';
import { load, store } from './util/storage';

/** Player settings, kept in localStorage between visits (same options as Shabra-Qamar). */
export type Quality = 'low' | 'medium' | 'high';
export type Lang = 'en' | 'ar';
export type RaceCam = 'chase' | 'side' | 'tv';
/** Two-finger: swipe to run, tap to pace (the default). Easy: on-screen PACE and RUN buttons. */
export type Controls = 'fingers' | 'easy';

export interface Settings {
  /** 0..1 crowd and engine ambience (0 = switched off). */
  ambience: number;
  /** 0..1 sound effects: horns, hooves, barrier, countdown (0 = switched off). */
  sfx: number;
  /** Arabic race commentary. */
  commentary: boolean;
  lang: Lang;
  muted: boolean;
  quality: Quality;
  /** The player chose the graphics level: the game leaves it alone. */
  qualityPicked: boolean;
  /** Show the key letters on the buttons (S on PACE, W on SPRINT, Esc and so on). */
  hints: boolean;
  /** Camera shake on the chase camera. */
  shake: boolean;
  /** Race camera. */
  camera: RaceCam;
  /** How a touch screen rides the camel. Keys work with either. */
  controls: Controls;
}

/** Levels an audio switch restores when turned on (the switches only offer on and off). */
export const AUDIO_ON = { ambience: 0.8, sfx: 0.9 } as const;

export const QUALITIES: readonly Quality[] = ['low', 'medium', 'high'];
/** Graphics names before Medium existed: old High is now Medium, old Ultra is now High. */
const OLD_QUALITY: Record<string, Quality> = { low: 'low', high: 'medium', ultra: 'high' };
export const LANGS: readonly Lang[] = ['ar', 'en'];
export const RACE_CAMS: readonly RaceCam[] = ['chase', 'side', 'tv'];

const KEY = 'hajin-cup.settings.v3';
const OLD_KEY = 'hajin-cup.settings.v2';
/** The graphics level the game chose for this device. */
const LEVEL_KEY = 'hajin-cup.graphics';

const DEFAULTS: Settings = {
  ...AUDIO_ON,
  commentary: true,
  lang: 'en',
  muted: false,
  quality: 'high', // until `startQuality` has looked at the device
  qualityPicked: false,
  hints: true,
  shake: true,
  camera: 'chase',
  controls: 'fingers',
};

export function loadSettings(): Settings {
  let s: Settings = { ...DEFAULTS };
  try {
    let raw = JSON.parse(localStorage.getItem(KEY) || 'null') as Partial<Settings> | null;
    if (!raw) {
      // settings saved before the Low / Medium / High presets: carry them over, renaming the graphics level
      raw = JSON.parse(localStorage.getItem(OLD_KEY) || 'null') as Partial<Settings> | null;
      if (raw?.quality) raw.quality = OLD_QUALITY[raw.quality as string];
    }
    if (raw) s = { ...DEFAULTS, ...raw };
    // saved before the game chose levels itself: anything but High was the player's choice
    if (raw?.quality && raw.qualityPicked === undefined) s.qualityPicked = raw.quality !== 'high';
    if (!RACE_CAMS.includes(s.camera)) s.camera = 'chase'; // a camera that has since been removed
  } catch {
    /* private mode or corrupt value: use defaults */
  }
  if (!QUALITIES.includes(s.quality)) s.quality = DEFAULTS.quality;
  if (!LANGS.includes(s.lang)) s.lang = DEFAULTS.lang;
  if (!RACE_CAMS.includes(s.camera)) s.camera = DEFAULTS.camera;
  if (s.controls !== 'fingers' && s.controls !== 'easy') s.controls = DEFAULTS.controls;
  // ?lang=en (or ?lang-en) / ?quality=low in the address override the saved value (for sharing a link or a quick test)
  const q = new URLSearchParams(location.search);
  const lang = LANGS.find((l) => q.get('lang') === l || q.has(`lang-${l}`));
  if (lang && lang !== s.lang) saveSettings(Object.assign(s, { lang })); // it stays: the rider's page has another address
  const quality = q.get('quality');
  const asked = (QUALITIES as readonly string[]).includes(quality ?? '') ? (quality as Quality) : OLD_QUALITY[quality ?? ''];
  if (asked) [s.quality, s.qualityPicked] = [asked, true];
  return s;
}

/**
 * The graphics level to start on when the player hasn't picked one: what this device turned out to manage last time, else
 * Low on a weak phone and High on everything else. A tablet starts on High every time, a TV on Low: their chips are far
 * behind their screens.
 */
export function startQuality(s: Settings) {
  if (s.qualityPicked) return;
  const known = load(LEVEL_KEY) as Quality;
  if (isTV()) s.quality = 'low';
  else if (isTablet()) s.quality = 'high';
  else if (QUALITIES.includes(known)) s.quality = known;
  else keepLevel(s, isWeakPhone() ? 'low' : 'high');
}

/** One level down, on a device too slow for the one it is on: phones go straight to Low. False when there is nothing left to lower. */
export function lowerQuality(s: Settings): boolean {
  if (s.qualityPicked || s.quality === 'low') return false;
  keepLevel(s, s.quality === 'high' && (isTablet() || !isTouchDevice()) ? 'medium' : 'low');
  return true;
}

function keepLevel(s: Settings, level: Quality) {
  s.quality = level;
  store(LEVEL_KEY, level);
}

export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable */
  }
}

/**
 * Per-quality knobs. Shadows of everything that doesn't move are baked once into a long static shadow map
 * on every preset (`bakedMap` texels along the course); the live shadow map (`shadowMap`, 0 = none: soft
 * blob shadows instead) only carries the camels, jockeys and cars. Live on a Graphics change: resolution,
 * shadows, normal maps, sky light and the High effects. Crowd, scenery and anti-aliasing follow on the next load.
 * `minPixelRatio`: how far the adaptive resolution may go down on a screen with that many pixels.
 * `view`: metres at which the smallest things (shrubs) stop being drawn; simpler models take over well before.
 */
export const QUALITY = {
  low: {
    pixelRatio: 1.25,
    minPixelRatio: 0.85,
    view: 260,
    crowdDensity: 0.18,
    scenery: 0.45,
    msaa: 0,
    shadowMap: 0,
    shadowSoftness: 1,
    bakedMap: 4096,
    parkedCars: 0.5,
    screenFeed: false,
    normalMaps: false,
    skyLight: false,
    effects: false,
  },
  medium: {
    pixelRatio: 1.5,
    minPixelRatio: 1.125,
    view: 420,
    crowdDensity: 0.56,
    scenery: 0.7,
    msaa: 4,
    shadowMap: 1024,
    shadowSoftness: 1.5,
    bakedMap: 8192,
    parkedCars: 0.75,
    screenFeed: true,
    normalMaps: true,
    skyLight: true,
    effects: false,
  },
  high: {
    pixelRatio: 2,
    minPixelRatio: 1.5,
    view: 700,
    crowdDensity: 0.8,
    scenery: 1,
    msaa: 4,
    shadowMap: 2048,
    shadowSoftness: 3,
    bakedMap: 8192,
    parkedCars: 1,
    screenFeed: true,
    normalMaps: true,
    skyLight: true,
    effects: true,
  },
} as const;

export type QualityPreset = (typeof QUALITY)[Quality];
