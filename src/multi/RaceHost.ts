import { NO_INPUT, type PlayerInput } from '../input/PlayerInput';
import type { PeerRoom } from '../net/PeerRoom.js';
import { prepareLinks } from '../net/prepare';
import { packBoost } from '../race/boost';
import {
  MAX_GUESTS, NET_PREFIX, PROTOCOL_VERSION, loadingRiders, packCamel, validateGuest,
  type HostMsg, type HostPhase, type RaceMsg, type RacePhase, type ResultRow, type SeatView,
} from '../net/protocol';
import { maxSpeedKmh, maxStamina, type CamelDef } from '../race/field';
import type { Race, Runner } from '../race/Race';

/** Timings for staying connected (same ideas as LaddersNSlides docs/04 §7, tuned for a race). */
export const HOST_TIMES = {
  /** No ping or input from a phone for this long: treat it as gone (WebRTC can take much longer to notice). */
  silence: 9000,
  /** In the lobby, a dropped rider's camel stays theirs this long, then it is free again. */
  hold: 60000,
  /** Nothing ridden from a connected phone for this long mid-race: the computer rides its camel until it sends again. */
  staleInput: 1200,
  /** A save younger than this resumes the room by itself after the host page reloads. */
  resume: 10 * 60 * 1000,
} as const;

/** With this much still on its way to a phone (bytes, about five updates) it gets no more of the race until that is through. */
const BACKLOG = 2000;

const SAVE_KEY = 'camel-cup.host.v1';
const TAB_KEY = 'camel-cup.hostTab';

/** The seat of a host that plays too: a token no phone can have (an empty one is dropped), and what stands in for its phone. */
const OWN_TOKEN = '';
const OWN_PEER = 'this screen';

interface Seat {
  post: number;
  token: string;
  name: string;
  /** Peer id of the phone riding it, null while it is away; `OWN_PEER` when it is ridden on this screen. */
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
  /** The race has loaded on it. */
  ready: boolean;
  /** Nothing heard for `HOST_TIMES.silence`: a locked or frozen phone, whose link may still be open. */
  silent: boolean;
}

export type NoticeKind = 'joined' | 'lost' | 'left' | 'back';

export interface HostEvents {
  /** The room is open under `code`; `url` is what the QR opens. */
  room(code: string, url: string): void;
  /** Riders, picks or names changed: redraw the lobby. */
  change(): void;
  notice(kind: NoticeKind, name: string, post: number): void;
  /** `local`: the room is on this PC's own connection server, which needs no internet. */
  error(message: string, local: boolean): void;
}

interface HostSave {
  v: 2;
  code: string;
  savedAt: number;
  distance: number;
  /** The camels, so a reload brings back the same field the riders picked from. */
  field: CamelDef[];
  seats: { post: number; token: string; name: string }[];
}

/**
 * The race screen's side of multiplayer: opens the room, keeps who rides which camel, takes the
 * phones' riding input and sends every phone the race as it stands. It never runs the race itself:
 * the game asks `isRidden(post)` and `inputFor(post)` every frame, so a phone that drops is ridden
 * by the computer from the next frame on, and gets its camel back as soon as it returns.
 * The host can ride too (`ride`): its camel is a seat like any other, whose input the game reads itself.
 */
export class RaceHost {
  phase: HostPhase = 'lobby';
  code = '';
  url = '';
  /** Start has been pressed, and the race waits for the phones it is still loading on. */
  waiting = false;
  /** A host that plays too is off choosing its camel. */
  private choosing = false;
  private room: PeerRoom | null = null;
  private readonly devices = new Map<string, Device>();
  private readonly seats = new Map<number, Seat>();
  /** token → the name that phone chose */
  private readonly names = new Map<string, string>();
  private field: CamelDef[] = [];
  /** The last race's result, also for a phone that comes back while it is on show. */
  private results: ResultRow[] = [];
  private distance = 1200;
  private timer = 0;
  private closed = false;

  constructor(private readonly on: HostEvents) {
    // reloading or closing this page: tell the phones the screen is coming back, so they wait for it
    // (sent before PeerRoom's own goodbye; a deliberate close sends `ended` instead)
    addEventListener('pagehide', () => !this.closed && this.room?.broadcast({ t: 'closing', ended: false } satisfies HostMsg));
    // the room and the camels come back after a reload, a race on its way doesn't: ask first
    addEventListener('beforeunload', (e) => !this.closed && this.phase === 'race' && e.preventDefault());
  }

  /** Open the room (on `preferredCode` after a reload, so the phones find it again). */
  async open(field: CamelDef[], distance: number, resume: HostSave | null = null) {
    this.field = field;
    this.distance = resume?.distance ?? distance;
    const now = performance.now();
    for (const s of resume?.seats ?? []) {
      if (s.post < 1 || s.post > field.length) continue;
      const peer = s.token === OWN_TOKEN ? OWN_PEER : null;
      this.seats.set(s.post, { post: s.post, token: s.token, name: s.name, peer, lostAt: now, lastIn: 0, input: NO_INPUT });
      this.names.set(s.token, s.name);
    }
    try {
      sessionStorage.setItem(TAB_KEY, '1');
    } catch {
      /* private mode */
    }
    await prepareLinks();
    const net = await import('../net/peer');
    const server = await net.connectionServer();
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
        join: (id: string) => this.devices.set(id, { token: null, lastSeen: performance.now(), leaving: false, ready: false, silent: false }),
        message: (id: string, msg: unknown) => this.message(id, msg),
        leave: (id: string) => this.drop(id),
        error: (e: { type?: string; message?: string }) => this.on.error(e.type ?? e.message ?? 'error', !!server),
      },
      { prefix: NET_PREFIX, max: MAX_GUESTS + 2, peerOptions: server },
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
    for (const [id, d] of this.devices) if (d.token) this.fieldTo(id);
    this.lobby();
  }

  setDistance(d: number) {
    this.distance = d;
    this.save();
    this.lobby();
  }

  setPhase(p: HostPhase) {
    this.phase = p;
    this.waiting = this.choosing = false;
    for (const s of this.seats.values()) {
      s.input = NO_INPUT;
      s.lastIn = performance.now(); // time for its phone to get to the race
    }
    this.lobby();
  }

  /** Hold the start until every rider's phone has the race (see `allLoaded`). */
  hold() {
    this.waiting = true;
    this.changed();
  }

  /** The race has loaded on every connected rider's phone; one that has dropped is not waited for. */
  get allLoaded(): boolean {
    return !loadingRiders(this.seatViews()).length;
  }

  /** Somebody else is in the room, connected or expected back: they would have to join again if it closed. */
  get hasGuests(): boolean {
    return this.devices.size > 0 || [...this.seats.values()].some((s) => s.token !== OWN_TOKEN);
  }

  /** How many are riding, or could right now: a rider whose phone has dropped doesn't count. */
  get riderCount() {
    return [...this.seats.values()].filter((s) => s.peer).length;
  }

  /** The camel ridden on this screen; 0 while the host only shows the race. */
  get ownPost(): number {
    return this.seatOf(OWN_TOKEN)?.post ?? 0;
  }

  /** The host rides camel `post` as `name`, if nobody else has it, or gives its camel back (0). */
  ride(post: number, name: string) {
    this.names.set(OWN_TOKEN, name);
    this.pick(OWN_TOKEN, OWN_PEER, post);
  }

  /** The host rides under this name from now on. */
  rename(name: string) {
    this.nameTo(OWN_TOKEN, name);
  }

  /** The host is off choosing its camel, or back: a start on hold waits for it, as for a phone still loading. */
  choose(on: boolean) {
    this.choosing = on;
    this.changed();
  }

  /** Somebody is riding this camel right now: the host, or a phone that is connected and, in a race, keeps sending. */
  isRidden(post: number): boolean {
    const s = this.seats.get(post);
    if (!s?.peer) return false;
    return this.phase !== 'race' || s.peer === OWN_PEER || performance.now() - s.lastIn < HOST_TIMES.staleInput;
  }

  riderName(post: number): string | null {
    return this.seats.get(post)?.name ?? null;
  }

  /** This frame's input for a camel ridden from a phone. */
  inputFor(post: number): PlayerInput {
    return this.seats.get(post)?.input ?? NO_INPUT;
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
        rider: s?.name ?? null,
        online: !!s?.peer,
        ready: !!s?.peer && (s.peer === OWN_PEER ? !this.choosing : !!this.devices.get(s.peer)?.ready),
      };
    });
  }

  /** The race as it stands, to every rider's phone: 20 times a second from the game loop (`rate` 0: it is paused). */
  sendRace(race: Race, phase: RacePhase, phaseT: number, rate: number) {
    const msg: RaceMsg = {
      t: 'race', at: Math.round(performance.now()), phase, phaseT: Math.round(phaseT * 100) / 100, time: Math.round(race.time * 100) / 100, rate,
      camels: race.runners.map(packCamel),
      boost: packBoost(race.boost),
    };
    for (const { peer } of this.seats.values()) {
      if (!this.room || !peer || peer === OWN_PEER) continue;
      if (this.room.backlog(peer) < BACKLOG) this.room.send(peer, msg satisfies HostMsg); // old news only holds up the new
    }
  }

  sendResults(order: Runner[]) {
    this.results = order.map((r) => ({
      post: r.def.post,
      name: r.def.name,
      nameAr: r.def.nameAr,
      cloth: r.def.look.cloth,
      accent: r.def.look.accent,
      rider: this.riderName(r.def.post),
      place: r.place,
      time: Math.round(r.finishTime * 100) / 100,
    }));
    for (const id of this.devices.keys()) this.resultsTo(id);
  }

  private resultsTo(id: string) {
    const token = this.devices.get(id)?.token;
    if (!token) return;
    this.room?.send(id, { t: 'results', distance: this.distance, rows: this.results, you: this.seatOf(token)?.post ?? 0 } satisfies HostMsg);
  }

  // ------------------------------------------------------------ messages

  private message(id: string, raw: unknown) {
    const dev = this.devices.get(id);
    if (!dev) return;
    dev.lastSeen = performance.now();
    if (dev.silent) this.wake(id, dev);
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
      case 'name':
        return this.nameTo(token, m.name);
      case 'pick':
        if (this.phase !== 'lobby') return this.lobbyTo(id);
        return this.pick(token, id, m.post);
      case 'ready':
        dev.ready = true;
        return this.changed();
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
    this.fieldTo(id);
    const s = this.seatOf(token);
    if (s) {
      const wasAway = !s.peer;
      s.peer = id;
      if (name) s.name = name;
      s.lastIn = 0;
      if (wasAway) this.on.notice('back', s.name, s.post);
    }
    if (this.phase === 'results') this.resultsTo(id);
    this.changed();
  }

  private nameTo(token: string, name: string) {
    this.names.set(token, name);
    const s = this.seatOf(token);
    if (s) s.name = name;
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
    if (isNew && id !== OWN_PEER) this.on.notice('joined', name, post);
    this.changed();
  }

  /** A link closed. */
  private drop(id: string) {
    const dev = this.devices.get(id);
    if (!dev) return;
    this.devices.delete(id);
    this.away(id, dev);
  }

  /** A phone is gone, for now or for good. Mid-race the computer takes its camel from the next frame. */
  private away(id: string, dev: Device) {
    const s = dev.token ? this.seatOf(dev.token) : undefined;
    if (s && s.peer === id) {
      s.peer = null;
      s.lostAt = performance.now();
      s.input = NO_INPUT;
      this.on.notice(dev.leaving ? 'left' : 'lost', s.name, s.post);
    }
    this.changed();
  }

  /** A silent phone speaks again on the same link (unlocked, or done loading): it gets its camel back. */
  private wake(id: string, dev: Device) {
    dev.silent = false;
    const s = dev.token ? this.seatOf(dev.token) : undefined;
    if (s && !s.peer) {
      s.peer = id;
      s.lastIn = 0;
      this.on.notice('back', s.name, s.post);
    }
    this.changed();
  }

  /** Every second: silent phones count as dropped; in the lobby, camels held too long are freed. */
  private housekeeping() {
    const now = performance.now();
    for (const [id, d] of this.devices) {
      if (d.silent || now - d.lastSeen <= HOST_TIMES.silence) continue;
      d.silent = true;
      this.away(id, d);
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

  private changed() {
    if (!this.riderCount) this.waiting = false; // nobody left to start for
    this.save();
    this.lobby();
    this.on.change();
  }

  /** The camels of the next race: the phone builds the same ones. */
  private fieldTo(id: string) {
    this.room?.send(id, { t: 'field', camels: this.field } satisfies HostMsg);
  }

  /** Send every phone the lobby as it sees it (its own camel marked). */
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
      waiting: this.waiting,
    } satisfies HostMsg);
  }

  /** After every change, so a reload of the host page reopens the same room with the same riders. */
  private save() {
    if (!this.code || this.closed) return;
    const save: HostSave = {
      v: 2,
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
    if (!s || s.v !== 2 || typeof s.code !== 'string' || !Array.isArray(s.seats)) return null;
    if (Date.now() - s.savedAt > HOST_TIMES.resume) return null;
    return sessionStorage.getItem(TAB_KEY) === '1' ? s : null;
  } catch {
    return null;
  }
}

export type { HostSave };
