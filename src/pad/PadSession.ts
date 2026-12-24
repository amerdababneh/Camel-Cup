import type { PeerRoom } from '../net/PeerRoom.js';
import { prepareLinks } from '../net/prepare';
import {
  isHostMsg, NET_PREFIX, PROTOCOL_VERSION,
  type GuestMsg, type HostMsg, type LobbyMsg, type RaceMsg, type ResultRow,
} from '../net/protocol';
import type { CamelDef } from '../race/field';

/**
 * Reconnect timings (LaddersNSlides docs/04 §7): back off 1, 2, 4, 8, 8… s for 2 minutes. The host answers every ping:
 * once `deafAfter` in a row go by without a word from it, the link is dead, even if the browser still calls it open.
 */
export const RETRY = { delays: [1000, 2000, 4000, 8000], giveUpMs: 120000, attemptMs: 10000, pingMs: 1500, deafAfter: 3 } as const;

export type PadStatus =
  | 'connecting'
  | 'online'
  /** the link dropped, trying again */
  | 'retrying'
  /** the race screen is reloading (it said so) */
  | 'hostAway'
  | 'failed'
  /** the race screen closed the room on purpose */
  | 'ended';

export type FailReason = 'noRoom' | 'full' | 'version' | 'lost';

export interface PadEvents {
  status(s: PadStatus, why?: FailReason): void;
  /** The camels of the next race. */
  field(camels: CamelDef[]): void;
  lobby(m: LobbyMsg): void;
  /** The race as it stands, 20 times a second. */
  race(m: RaceMsg): void;
  results(rows: ResultRow[], you: number, distance: number): void;
}

const TOKEN_KEY = 'camel-cup.pad.token';

/** This phone's id for the room: kept, so a reconnect (or a reload) gets the same camel back. */
function deviceToken(): string {
  try {
    let t = localStorage.getItem(TOKEN_KEY);
    if (!t) {
      t = Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
      localStorage.setItem(TOKEN_KEY, t);
    }
    return t;
  } catch {
    return Math.random().toString(36).slice(2, 14);
  }
}

/**
 * A rider's phone in a room: joins by code, says hello with its token, pings, and when the link
 * drops keeps trying the same code with back-off so it lands back on its own camel.
 */
export class PadSession {
  status: PadStatus = 'connecting';
  code = '';
  private name = '';
  private room: PeerRoom | null = null;
  private readonly token = deviceToken();
  private everOnline = false;
  private lostAt = 0;
  private tries = 0;
  private retryTimer = 0;
  private attemptTimer = 0;
  private pingTimer = 0;
  /** Pings sent since the host was last heard. */
  private unanswered = 0;
  private stopped = false;
  private ready = false;

  constructor(private readonly on: PadEvents) {
    addEventListener('pagehide', () => this.send({ t: 'leaving' }));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      // back from the lock screen: try at once instead of waiting for the next back-off step
      if (this.lostAt) this.attempt();
      else if (this.status === 'online') this.watch(RETRY.deafAfter - 1); // it may have died meanwhile: one ping will tell
    });
  }

  async join(code: string, name: string) {
    this.code = code;
    this.name = name;
    this.stopped = false;
    this.everOnline = false;
    this.lostAt = this.tries = 0;
    this.setStatus('connecting');
    await prepareLinks();
    const net = await import('../net/peer');
    const server = await net.connectionServer();
    this.room = new net.PeerRoom(
      {
        connect: () => this.connected(),
        message: (_from: 'host', msg: unknown) => this.message(msg),
        close: () => this.lost(),
        error: (e: { type?: string }) => {
          // no host under this code (yet): before ever getting in that means a wrong code
          if (e.type === 'peer-unavailable' && !this.everOnline) return this.fail('noRoom');
          this.lost();
        },
      },
      { prefix: NET_PREFIX, peerOptions: server },
    );
    this.attempt();
  }

  /** Change the rider's name (also used for the next race). */
  rename(name: string) {
    this.name = name;
    this.send({ t: 'name', name });
  }

  /** The race has loaded on this phone: the host's lobby shows its rider as ready. */
  markReady() {
    this.ready = true;
    this.send({ t: 'ready' });
  }

  send(msg: GuestMsg) {
    this.room?.toHost(msg);
  }

  /** Leave the room for good. `then`, once the host has had time to hear it. */
  leave(then: () => void) {
    this.send({ t: 'leaving' });
    setTimeout(then, 300);
  }

  // ------------------------------------------------------------ link

  private attempt() {
    if (this.stopped || !this.room) return;
    clearTimeout(this.retryTimer);
    clearTimeout(this.attemptTimer);
    this.room.join(this.code);
    // a join that hangs (broker slow, Wi-Fi asleep) counts as a failed try
    this.attemptTimer = window.setTimeout(() => this.lost(), RETRY.attemptMs);
  }

  private connected() {
    clearTimeout(this.attemptTimer);
    this.tries = 0;
    this.send({ t: 'hello', v: PROTOCOL_VERSION, token: this.token, name: this.name });
    if (this.ready) this.send({ t: 'ready' });
    this.watch();
  }

  /** Ping the host from now on, to notice when it is gone. */
  private watch(unanswered = 0) {
    this.unanswered = unanswered;
    const ping = () => {
      if (this.unanswered++ < RETRY.deafAfter) return this.send({ t: 'ping', at: Date.now() });
      this.room?.close();
      this.lost();
    };
    clearInterval(this.pingTimer);
    this.pingTimer = window.setInterval(ping, RETRY.pingMs);
    ping();
  }

  private message(raw: unknown) {
    this.unanswered = 0;
    if (!isHostMsg(raw)) return;
    const m = raw as HostMsg;
    switch (m.t) {
      case 'welcome':
        this.everOnline = true;
        this.setStatus('online');
        return;
      case 'reject':
        return this.fail(m.reason === 'version' ? 'version' : 'full');
      case 'full':
        return this.fail('full');
      case 'field':
        return this.on.field(m.camels);
      case 'lobby':
        return this.on.lobby(m);
      case 'race':
        return this.on.race(m);
      case 'results':
        return this.on.results(m.rows, m.you, m.distance);
      case 'closing':
        if (m.ended) {
          this.stop();
          this.setStatus('ended');
        } else this.setStatus('hostAway');
        return;
    }
  }

  /** The link is gone: retry with back-off for two minutes, then give up. */
  private lost() {
    if (this.stopped) return;
    clearTimeout(this.attemptTimer);
    clearInterval(this.pingTimer);
    if (!this.lostAt) this.lostAt = Date.now();
    if (this.status === 'online') this.setStatus('retrying'); // 'hostAway' keeps its own message
    if (Date.now() - this.lostAt > RETRY.giveUpMs) return this.fail(this.everOnline ? 'lost' : 'noRoom');
    const wait = RETRY.delays[Math.min(this.tries, RETRY.delays.length - 1)];
    this.tries++;
    clearTimeout(this.retryTimer);
    this.retryTimer = window.setTimeout(() => this.attempt(), wait);
  }

  private fail(why: FailReason) {
    this.stop();
    this.setStatus('failed', why);
  }

  private stop() {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    clearTimeout(this.attemptTimer);
    clearInterval(this.pingTimer);
    this.room?.close();
  }

  private setStatus(s: PadStatus, why?: FailReason) {
    if (s === 'online') this.lostAt = 0;
    this.status = s;
    this.on.status(s, why);
  }
}
