/**
 * Multiplayer messages between the race screen (host) and the riders' phones (guests).
 * Pure: no DOM, no PeerJS, so it can be tested on its own.
 *
 * Star layout as in LaddersNSlides (docs/04 there): the host owns the race and every decision; a phone
 * only says who it is, which camel it wants and how it is riding. Anything that doesn't match the shapes
 * below is dropped. Turn ownership is by device token ↔ camel, never by what a message claims.
 */

export const PROTOCOL_VERSION = 1;
/** Per-game room namespace on the PeerJS broker, so other Orbit games never meet these rooms. */
export const NET_PREFIX = 'orbit-camel-';
/** Phones the host accepts: one per camel. */
export const MAX_GUESTS = 8;
/** Larger messages are dropped. */
export const MAX_BYTES = 4096;

export type RideMode = 'pace' | 'sprint';
export type HostPhase = 'lobby' | 'race' | 'results';

// ---------------------------------------------------------------- guest → host

export type GuestMsg =
  | { t: 'hello'; v: number; token: string; name: string }
  | { t: 'pick'; post: number } // 1..8, 0 = give the camel back
  | { t: 'name'; name: string }
  | { t: 'start' } // the captain (first phone) starts the race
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
  /** 1..5 in half steps */
  stars: number;
  /** The rider's name, or null when the computer rides it. */
  rider: string | null;
  /** The rider's phone is connected right now. */
  online: boolean;
}

export interface LobbyMsg {
  t: 'lobby';
  phase: HostPhase;
  distance: number;
  seats: SeatView[];
  /** This phone's camel, 0 = none picked yet. */
  you: number;
  captain: boolean;
}

/** Sent to each rider about 10 times a second during the start and the race. */
export interface TickMsg {
  t: 'tick';
  /** 3, 2, 1 before the off; 0 once they're running. */
  count: number;
  place: number;
  of: number;
  /** metres to the line (0 once past it) */
  toGo: number;
  /** stamina 0..1 */
  energy: number;
  spent: boolean;
  mode: RideMode | null;
  /** km/h */
  speed: number;
  finished: boolean;
  /** The computer is riding this camel (the phone was away). */
  ai: boolean;
}

export interface ResultRow {
  post: number;
  name: string;
  nameAr: string;
  cloth: string;
  accent: string;
  rider: string | null;
  place: number;
  time: number;
}

export type HostMsg =
  | { t: 'welcome'; v: number; code: string }
  | { t: 'reject'; reason: 'full' | 'version' | 'started' }
  | LobbyMsg
  | TickMsg
  | { t: 'results'; rows: ResultRow[]; you: number }
  | { t: 'pong'; at: number }
  | { t: 'closing'; ended?: boolean }
  | { t: 'bye' }
  | { t: 'full' };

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
    case 'start':
      return { t: 'start' };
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

/** A loose check on what the host sends (the phone trusts the host, but not a broken message). */
export function isHostMsg(raw: unknown): raw is HostMsg {
  return !!raw && typeof raw === 'object' && typeof (raw as { t?: unknown }).t === 'string';
}
