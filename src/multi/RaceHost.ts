import { NO_INPUT, type PlayerInput } from '../input/PlayerInput';
import type { PeerRoom } from '../net/PeerRoom.js';
import {
  MAX_GUESTS, NET_PREFIX, PROTOCOL_VERSION, validateGuest,
  type HostMsg, type HostPhase, type ResultRow, type SeatView,
} from '../net/protocol';
import { maxSpeedKmh, maxStamina, type CamelDef } from '../race/field';
import type { Race, Runner } from '../race/Race';
import { overall } from '../ui/MenuView';

/** Timings for staying connected (same ideas as LaddersNSlides docs/04 §7, tuned for a race). */
export const HOST_TIMES = {
  /** No ping or input from a phone for this long: treat it as gone (WebRTC can take much longer to notice). */
  silence: 9000,
  /** In the lobby, a dropped rider's camel stays theirs this long, then it is free again. */
  hold: 60000,
  /** No input from a connected phone for this long mid-race: release forward motion until it sends again. */
  staleInput: 1200,
  /** A save younger than this resumes the room by itself after the host page reloads. */
  resume: 10 * 60 * 1000,
} as const;

const SAVE_KEY = 'camel-cup.host.v1';
const TAB_KEY = 'camel-cup.hostTab';

interface Seat {
  post: number;
  token: string;
  name: string;
  /** Peer id of the phone riding it, null while it is away. */
  peer: string | null;
  lostAt: number;
  lastIn: number;
  input: PlayerInput;
}

interface Device {
  token: string | null;
  lastSeen: number;
  /** Said goodbye on purpose (closed the page): announce "left", not "lost". */
  leaving: boolean;
}

export type NoticeKind = 'joined' | 'lost' | 'left' | 'back';

export interface HostEvents {
  /** The room is open under `code`; `url` is what the QR opens. */
  room(code: string, url: string): void;
  /** Riders, picks or names changed: redraw the lobby. */
  change(): void;
  /** The captain pressed Start on their phone. */
  start(): void;
  notice(kind: NoticeKind, name: string, post: number): void;
  error(message: string): void;
}

interface HostSave {
  v: 1;
  code: string;
  savedAt: number;
  distance: number;
  /** The camels, so a reload brings back the same field the riders picked from. */
  field: CamelDef[];
  seats: { post: number; token: string; name: string }[];
}

/**
 * The race screen's side of multiplayer: opens the room, keeps who rides which camel, takes the
 * phones' riding input and sends each phone its own race view. It never runs the race itself:
 * the game asks `isRidden(post)` and `inputFor(post)` every frame, so a phone that drops is ridden
 * by the computer from the next frame on, and gets its camel back as soon as it returns.
 */
export class RaceHost {
  phase: HostPhase = 'lobby';
  code = '';
  url = '';
  private room: PeerRoom | null = null;
  private readonly devices = new Map<string, Device>();
  private readonly seats = new Map<number, Seat>();
  /** token → the name that phone chose */
  private readonly names = new Map<string, string>();
  private field: CamelDef[] = [];
  private distance = 1200;
  private timer = 0;
  private closed = false;

  constructor(private readonly on: HostEvents) {
    // reloading or closing this page: tell the phones the screen is coming back, so they wait for it
    // (sent before PeerRoom's own goodbye; a deliberate close sends `ended` instead)
    addEventListener('pagehide', () => !this.closed && this.room?.broadcast({ t: 'closing', ended: false } satisfies HostMsg));
  }

  /** Open the room (on `preferredCode` after a reload, so the phones find it again). */
  async open(field: CamelDef[], distance: number, resume: HostSave | null = null) {
    this.field = field;
    this.distance = resume?.distance ?? distance;
    const now = performance.now();
    for (const s of resume?.seats ?? []) {
      if (s.post < 1 || s.post > field.length) continue;
      this.seats.set(s.post, { post: s.post, token: s.token, name: s.name, peer: null, lostAt: now, lastIn: 0, input: NO_INPUT });
      this.names.set(s.token, s.name);
    }
    try {
      sessionStorage.setItem(TAB_KEY, '1');
    } catch {
      /* private mode */
    }
    const net = await import('../net/peer');
    if (this.closed) return;
    this.room = new net.PeerRoom(
      {
        room: async (code: string) => {
          this.code = code;
          const page = (await net.shareablePageUrl()) ?? `${location.origin}${location.pathname}`;
          this.url = `${page}?join=${code}`;
          this.save();
          this.on.room(code, this.url);
        },
        join: (id: string) => this.devices.set(id, { token: null, lastSeen: performance.now(), leaving: false }),
        message: (id: string, msg: unknown) => this.message(id, msg),
        leave: (id: string) => this.drop(id),
        error: (e: { type?: string; message?: string }) => this.on.error(e.type ?? e.message ?? 'error'),
      },
      { prefix: NET_PREFIX, max: MAX_GUESTS + 2 },
    );
    this.room.host(resume?.code);
    this.timer = window.setInterval(() => this.housekeeping(), 1000);
  }

  /** Close the room. `ended`: the host left on purpose, so the phones stop retrying. */
  close(ended = true) {
    this.closed = true;
    clearInterval(this.timer);
    this.room?.broadcast({ t: 'closing', ended } satisfies HostMsg);
    const room = this.room;
    this.room = null;
    // let the goodbye go out before the links close
    setTimeout(() => room?.close(), 300);
    if (ended) {
      try {
        localStorage.removeItem(SAVE_KEY);
        sessionStorage.removeItem(TAB_KEY);
      } catch {
        /* ignore */
      }
    }
  }

  // ------------------------------------------------------------ what the game asks

  setField(field: CamelDef[]) {
    this.field = field;
    this.lobby();
  }

  setDistance(d: number) {
    this.distance = d;
    this.save();
    this.lobby();
  }

  setPhase(p: HostPhase) {
    this.phase = p;
    for (const s of this.seats.values()) s.input = NO_INPUT;
    this.lobby();
  }

  get riderCount() {
    return this.seats.size;
  }

  /** A phone is riding this camel right now (connected). */
  isRidden(post: number): boolean {
    return !!this.seats.get(post)?.peer;
  }

  riderName(post: number): string | null {
    return this.seats.get(post)?.name ?? null;
  }

  /** This frame's input for a ridden camel; a phone that has gone quiet releases forward motion. */
  inputFor(post: number): PlayerInput {
    const s = this.seats.get(post);
    if (!s?.peer) return NO_INPUT;
    if (performance.now() - s.lastIn > HOST_TIMES.staleInput) return NO_INPUT;
    return s.input;
  }

  /** The TV lobby's list: every camel with its rider, if any. */
  seatViews(): SeatView[] {
    return this.field.map((d) => {
      const s = this.seats.get(d.post);
      return {
        post: d.post,
        name: d.name,
        nameAr: d.nameAr,
        coat: d.look.coat,
        cloth: d.look.cloth,
        accent: d.look.accent,
        speed: maxSpeedKmh(d),
        stamina: maxStamina(d),
        stars: overall(d),
        rider: s?.name ?? null,
        online: !!s?.peer,
      };
    });
  }

  /** Each rider's own view of the race: about 10 times a second from the game loop. */
  sendTicks(race: Race, count: number) {
    if (!this.room) return;
    const st = race.standings();
    for (const s of this.seats.values()) {
      if (!s.peer) continue;
      const r = race.runners[s.post - 1];
      if (!r) continue;
      this.room.send(s.peer, {
        t: 'tick',
        count,
        place: r.finished ? r.place : st.indexOf(r) + 1,
        of: race.runners.length,
        toGo: Math.max(0, Math.round(race.distance - r.dist)),
        energy: Math.round(r.energy * 100) / 100,
        spent: r.spent,
        mode: r.mode,
        speed: Math.round(r.speed * 3.6),
        finished: r.finished,
        ai: !r.human,
      } satisfies HostMsg);
    }
  }

  sendResults(order: Runner[]) {
    if (!this.room) return;
    const rows: ResultRow[] = order.map((r) => ({
      post: r.def.post,
      name: r.def.name,
      nameAr: r.def.nameAr,
      cloth: r.def.look.cloth,
      accent: r.def.look.accent,
      rider: this.riderName(r.def.post),
      place: r.place,
      time: Math.round(r.finishTime * 100) / 100,
    }));
    for (const [id, d] of this.devices) {
      const you = d.token ? (this.seatOf(d.token)?.post ?? 0) : 0;
      this.room.send(id, { t: 'results', rows, you } satisfies HostMsg);
    }
  }

  // ------------------------------------------------------------ messages

  private message(id: string, raw: unknown) {
    const dev = this.devices.get(id);
    if (!dev) return;
    dev.lastSeen = performance.now();
    const m = validateGuest(raw);
    if (!m) return;
    if (m.t === 'ping') return this.room?.send(id, { t: 'pong', at: m.at } satisfies HostMsg);
    if (m.t === 'hello') return this.hello(id, dev, m.v, m.token, m.name);
    if (!dev.token) return; // nothing counts before hello
    const token = dev.token;
    switch (m.t) {
      case 'leaving':
        dev.leaving = true;
        return;
      case 'name': {
        this.names.set(token, m.name);
        const s = this.seatOf(token);
        if (s) s.name = m.name;
        return this.changed();
      }
      case 'pick':
        if (this.phase !== 'lobby') return this.lobbyTo(id);
        return this.pick(token, id, m.post);
      case 'start':
        if (this.phase === 'lobby' && this.captainToken() === token && this.seats.size > 0) this.on.start();
        return;
      case 'in': {
        const s = this.seatOf(token);
        if (!s || s.peer !== id) return;
        s.input = { mode: m.mode, steer: m.steer, drive: m.drive };
        s.lastIn = performance.now();
        return;
      }
    }
  }

  private hello(id: string, dev: Device, v: number, token: string, name: string) {
    if (Math.floor(v) !== PROTOCOL_VERSION) {
      this.room?.send(id, { t: 'reject', reason: 'version' } satisfies HostMsg);
      return;
    }
    // the same phone on a new link (reconnect): the old link is stale
    for (const [other, d] of this.devices) if (other !== id && d.token === token) this.devices.delete(other);
    dev.token = token;
    if (name) this.names.set(token, name);
    this.room?.send(id, { t: 'welcome', v: PROTOCOL_VERSION, code: this.code } satisfies HostMsg);
    const s = this.seatOf(token);
    if (s) {
      const wasAway = !s.peer;
      s.peer = id;
      if (name) s.name = name;
      s.lastIn = 0;
      if (wasAway) this.on.notice('back', s.name, s.post);
    }
    this.changed();
  }

  private pick(token: string, id: string, post: number) {
    const mine = this.seatOf(token);
    if (post === 0) {
      if (mine) this.seats.delete(mine.post);
      return this.changed();
    }
    if (post > this.field.length) return this.lobbyTo(id);
    const taken = this.seats.get(post);
    if (taken && taken.token !== token) return this.lobbyTo(id); // someone else's: the phone re-syncs
    if (mine) this.seats.delete(mine.post);
    const name = this.names.get(token) || `Rider ${post}`;
    const isNew = !mine;
    this.seats.set(post, { post, token, name, peer: id, lostAt: 0, lastIn: 0, input: NO_INPUT });
    if (isNew) this.on.notice('joined', name, post);
    this.changed();
  }

  /** A link closed (or went silent). Mid-race the computer takes the camel from the next frame. */
  private drop(id: string) {
    const dev = this.devices.get(id);
    if (!dev) return;
    this.devices.delete(id);
    const s = dev.token ? this.seatOf(dev.token) : undefined;
    if (s && s.peer === id) {
      s.peer = null;
      s.lostAt = performance.now();
      s.input = NO_INPUT;
      this.on.notice(dev.leaving ? 'left' : 'lost', s.name, s.post);
    }
    this.changed();
  }

  /** Every second: silent phones count as dropped; in the lobby, camels held too long are freed. */
  private housekeeping() {
    const now = performance.now();
    for (const [id, d] of this.devices) {
      if (now - d.lastSeen > HOST_TIMES.silence) this.drop(id);
    }
    if (this.phase !== 'lobby') return;
    let freed = false;
    for (const s of [...this.seats.values()]) {
      if (!s.peer && now - s.lostAt > HOST_TIMES.hold) {
        this.seats.delete(s.post);
        freed = true;
      }
    }
    if (freed) this.changed();
  }

  // ------------------------------------------------------------ helpers

  private seatOf(token: string): Seat | undefined {
    for (const s of this.seats.values()) if (s.token === token) return s;
    return undefined;
  }

  /** The first connected phone (in join order) can start the race from the sofa. */
  private captainToken(): string | null {
    for (const d of this.devices.values()) if (d.token) return d.token;
    return null;
  }

  private changed() {
    this.save();
    this.lobby();
    this.on.change();
  }

  /** Send every phone the lobby as it sees it (its own camel, captain or not). */
  private lobby() {
    for (const id of this.devices.keys()) this.lobbyTo(id);
  }

  private lobbyTo(id: string) {
    const d = this.devices.get(id);
    if (!this.room || !d?.token) return;
    this.room.send(id, {
      t: 'lobby',
      phase: this.phase,
      distance: this.distance,
      seats: this.seatViews(),
      you: this.seatOf(d.token)?.post ?? 0,
      captain: this.captainToken() === d.token,
    } satisfies HostMsg);
  }

  /** After every change, so a reload of the host page reopens the same room with the same riders. */
  private save() {
    if (!this.code || this.closed) return;
    const save: HostSave = {
      v: 1,
      code: this.code,
      savedAt: Date.now(),
      distance: this.distance,
      field: this.field,
      seats: [...this.seats.values()].map((s) => ({ post: s.post, token: s.token, name: s.name })),
    };
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(save));
    } catch {
      /* storage full or blocked: no resume, nothing else breaks */
    }
  }
}

/**
 * A room this browser was hosting a moment ago (the page reloaded): resume it on the same code.
 * Only the tab that hosted it, or any tab if none is hosting any more, picks it up.
 */
export function savedHost(): HostSave | null {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null') as HostSave | null;
    if (!s || s.v !== 1 || typeof s.code !== 'string' || !Array.isArray(s.seats)) return null;
    if (Date.now() - s.savedAt > HOST_TIMES.resume) return null;
    return sessionStorage.getItem(TAB_KEY) === '1' ? s : null;
  } catch {
    return null;
  }
}

export type { HostSave };
