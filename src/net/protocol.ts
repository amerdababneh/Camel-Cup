import type { CamelDef } from '../race/field';

/**
 * Multiplayer messages between the race screen (host) and the riders' phones (guests).
 * Pure: no DOM, no PeerJS, so it can be tested on its own.
 *
 * Star layout as in LaddersNSlides (docs/04 there): the host owns the race and every decision; a phone
 * only says who it is, which camel it wants and how it is riding. Anything that doesn't match the shapes
 * below is dropped. Turn ownership is by device token ↔ camel, never by what a message claims.
 */

export const PROTOCOL_VERSION = 4;
/** Per-game room namespace on the PeerJS broker, so other Orbit games never meet these rooms. */
export const NET_PREFIX = 'orbit-camel-';
/** Phones the host accepts: one per camel. */
export const MAX_GUESTS = 8;
/** Larger messages are dropped. */
export const MAX_BYTES = 4096;

export type RideMode = 'pace' | 'sprint';
export type HostPhase = 'lobby' | 'race' | 'results';
/** Where a race is: the camera's sweep of the start line, 3-2-1, and the run itself. */
export type RacePhase = 'intro' | 'countdown' | 'running';

// ---------------------------------------------------------------- guest → host

export type GuestMsg =
  | { t: 'hello'; v: number; token: string; name: string }
  | { t: 'pick'; post: number } // 1..8, 0 = give the camel back
  | { t: 'name'; name: string }
  | { t: 'ready' } // the race has loaded on this phone
  | { t: 'in'; mode: RideMode | null; drive: number; steer: -1 | 0 | 1 }
  | { t: 'ping'; at: number }
  | { t: 'leaving' };

// ---------------------------------------------------------------- host → guest

/** One camel in the lobby, as the phones see it. */
export interface SeatView {
  post: number;
  name: string;
  nameAr: string;
  coat?: string;
  cloth: string;
  accent: string;
  /** km/h at a full sprint */
  speed: number;
  /** stamina, 100 = average */
  stamina: number;
  /** The rider's name, or null when the computer rides it. */
  rider: string | null;
  /** The rider's phone is connected right now. */
  online: boolean;
  /** The race has loaded on the rider's phone. */
  ready: boolean;
}

export interface LobbyMsg {
  t: 'lobby';
  phase: HostPhase;
  distance: number;
  seats: SeatView[];
  /** This phone's camel, 0 = none picked yet. */
  you: number;
  /** Start has been pressed: the race begins once it has loaded on every rider's phone. */
  waiting: boolean;
}

/** The riders whose phones are still loading the race. */
export const loadingRiders = (seats: SeatView[]): string[] => seats.flatMap((s) => (s.rider && s.online && !s.ready ? [s.rider] : []));

/** A camel in the race, as every phone has to know it to show the race. */
export interface CamelNow {
  /** metres from the start line, and from the left rail */
  dist: number;
  lateral: number;
  /** m/s */
  speed: number;
  effort: number;
  /** stamina 0..1 */
  energy: number;
  mode: RideMode | null;
  spent: boolean;
  /** Ridden from a phone right now; otherwise the computer rides it. */
  human: boolean;
  finished: boolean;
  /** Has had its stamina logo. */
  boosted: boolean;
  place: number;
  finishTime: number;
}

/** A `CamelNow` as a short list (see `packCamel`): twenty of these messages a second go to every phone. */
export type CamelState = [dist: number, lateral: number, speed: number, effort: number, energy: number, flags: number, place: number, finishTime: number];

/** The whole race as it stands, sent to every rider 20 times a second from the start line to the finish. */
export interface RaceMsg {
  t: 'race';
  /** The host's clock when it was sent (ms), so a phone can tell a late message from a fresh one. */
  at: number;
  phase: RacePhase;
  /** Seconds into the phase. */
  phaseT: number;
  /** Race clock, seconds. */
  time: number;
  /** How fast the host's clock is running: 0 while the race is paused. */
  rate: number;
  /** By post: No. 1 first. */
  camels: CamelState[];
  /** The stamina logo of this race (`packBoost`). */
  boost: number;
}

export interface ResultRow {
  post: number;
  name: string;
  nameAr: string;
  cloth: string;
  accent: string;
  rider: string | null;
  place: number;
  /** Seconds; 0 when it had not reached the line by the end. */
  time: number;
}

export type HostMsg =
  | { t: 'welcome'; v: number; code: string }
  | { t: 'reject'; reason: 'full' | 'version' | 'started' }
  | { t: 'field'; camels: CamelDef[] } // the camels of the next race, so every phone builds the same ones
  | LobbyMsg
  | RaceMsg
  | { t: 'results'; distance: number; rows: ResultRow[]; you: number }
  | { t: 'pong'; at: number }
  | { t: 'closing'; ended?: boolean }
  | { t: 'bye' }
  | { t: 'full' };

// ---------------------------------------------------------------- packing

const MODES = [null, 'pace', 'sprint'] as const;
const round = (v: number, places: number) => Math.round(v * 10 ** places) / 10 ** places;

export const packCamel = (c: CamelNow): CamelState => [
  round(c.dist, 2), round(c.lateral, 2), round(c.speed, 2), round(c.effort, 3), round(c.energy, 3),
  MODES.indexOf(c.mode) | (c.spent ? 4 : 0) | (c.human ? 8 : 0) | (c.finished ? 16 : 0) | (c.boosted ? 32 : 0),
  c.place, round(c.finishTime, 2),
];

export const unpackCamel = ([dist, lateral, speed, effort, energy, flags, place, finishTime]: CamelState): CamelNow => ({
  dist, lateral, speed, effort, energy,
  mode: MODES[flags & 3] ?? null, spent: !!(flags & 4), human: !!(flags & 8), finished: !!(flags & 16), boosted: !!(flags & 32),
  place, finishTime,
});

// ---------------------------------------------------------------- validation

// C0/C1 controls and the bidi overrides and marks (U+202A–U+202E, U+2066–U+2069, U+200E, U+200F)
const STRIP = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/** Trims, strips control and bidi characters and keeps at most 12 visible characters. '' when nothing is left. */
export function sanitizeName(name: unknown): string {
  if (typeof name !== 'string') return '';
  const clean = name.replace(STRIP, '').replace(/\s+/g, ' ').trim();
  return [...clean].slice(0, 12).join('').trim();
}

const isInt = (v: unknown, lo: number, hi: number): v is number => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const isNum = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const isStr = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;

/** Shape check for anything a phone sends: a clean copy, or null to drop it. */
export function validateGuest(raw: unknown): GuestMsg | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  try {
    if (JSON.stringify(m).length > MAX_BYTES) return null;
  } catch {
    return null;
  }
  switch (m.t) {
    case 'hello':
      return isInt(m.v, 0, 999) && isStr(m.token, 40) ? { t: 'hello', v: m.v, token: m.token, name: sanitizeName(m.name) } : null;
    case 'pick':
      return isInt(m.post, 0, MAX_GUESTS) ? { t: 'pick', post: m.post } : null;
    case 'name': {
      const name = sanitizeName(m.name);
      return name ? { t: 'name', name } : null;
    }
    case 'ready':
      return { t: 'ready' };
    case 'in':
      return (m.mode === null || m.mode === 'pace' || m.mode === 'sprint') && isNum(m.drive, 0, 1) && (m.steer === -1 || m.steer === 0 || m.steer === 1)
        ? { t: 'in', mode: m.mode, drive: m.drive, steer: m.steer }
        : null;
    case 'ping':
      return isNum(m.at, 0, Number.MAX_SAFE_INTEGER) ? { t: 'ping', at: m.at } : null;
    case 'leaving':
      return { t: 'leaving' };
    default:
      return null;
  }
}

const isColour = (v: unknown) => typeof v === 'string' && /^#[\da-f]{6}$/i.test(v);
const isCamelName = (v: unknown) => isStr(v, 24) && !/[<>&]/.test(v);
const isCamel = (d: CamelDef) =>
  isInt(d?.post, 1, MAX_GUESTS) && isNum(d.topSpeed, 1, 40) && isCamelName(d.name) && isCamelName(d.nameAr) &&
  isColour(d.look?.coat) && isColour(d.look.cloth) && isColour(d.look.accent);

/** A loose check on what the host sends (the phone trusts the host, but not a broken message). */
export function isHostMsg(raw: unknown): raw is HostMsg {
  if (!raw || typeof raw !== 'object') return false;
  const m = raw as { t?: unknown; camels?: unknown };
  if (m.t === 'field') return Array.isArray(m.camels) && m.camels.length > 0 && m.camels.every(isCamel);
  if (m.t === 'race') return Array.isArray(m.camels) && m.camels.every((c) => Array.isArray(c) && c.length === 8 && c.every(Number.isFinite));
  return typeof m.t === 'string';
}
