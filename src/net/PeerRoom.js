// Copy of gms/shared/net/PeerRoom.js — keep the API identical so fixes can flow both ways.
// Ladders & Slides additions (docs/04 §9, all backwards compatible): `peerOptions`, `host(preferredCode)`
// with a retry window while the broker frees the old id, and `peer.reconnect()` after a broker drop.
// Camel Cup addition (backwards compatible too): `backlog(id)`.
// Many-player room over WebRTC using PeerJS (loaded as a global script by the page).
// Star layout: the host's browser is the hub, every guest connects only to the host and the
// host relays whatever the others need. PeerJS's public broker only carries the connection
// handshake; messages then go browser to browser over the data channels.
//
// host handlers:  { room(code), join(id), message(id, msg), leave(id), error(err) }
// guest handlers: { connect(), message('host', msg), close(), error(err) }
// prefix: per-game namespace for room ids, so different games never meet in a room
// max:    guests the host accepts (the host itself not counted)
// peerOptions: passed to `new Peer(id, peerOptions)` (local PeerServer, custom ICE servers)
// retryMs: how long host(preferredCode) keeps retrying a code the broker still holds
export class PeerRoom {
  constructor(handlers, { prefix, max = 9, peerOptions = undefined, retryMs = 15000 }) {
    this.handlers = handlers;
    this.prefix = prefix;
    this.max = max;
    this.peerOptions = peerOptions;
    this.retryMs = retryMs;
    this.peer = null;
    this.conns = new Map(); // host: guest id -> connection
    this.link = null;       // guest: connection to the host
    this.isHost = false;
    this.retry = 0;
    // a closed tab otherwise only shows up after WebRTC's own timeout
    addEventListener('pagehide', () => (this.isHost ? this.broadcast({ t: 'bye' }) : this.toHost({ t: 'bye' })));
  }

  get connected() { return this.isHost ? !!this.peer : !!this.link?.open; }

  #newPeer(id) {
    const peer = this.peerOptions ? new Peer(id, this.peerOptions) : id === undefined ? new Peer() : new Peer(id);
    // lost the broker (not the guests): reconnect so new guests can still find us
    peer.on('disconnected', () => { if (peer === this.peer && !peer.destroyed) setTimeout(() => peer === this.peer && !peer.destroyed && peer.reconnect(), 1000); });
    return peer;
  }

  // open a room under a random 4-digit code (or preferredCode if the broker gives it back);
  // guests join until the room is full
  host(preferredCode, since = Date.now()) {
    this.close();
    this.isHost = true;
    const code = preferredCode ?? String(1000 + Math.floor(Math.random() * 9000));
    const peer = (this.peer = this.#newPeer(this.prefix + code));
    peer.on('open', () => this.handlers.room(code));
    peer.on('connection', (c) => {
      if (this.conns.size >= this.max) {
        c.on('open', () => { c.send({ t: 'full' }); setTimeout(() => c.close(), 500); });
        return;
      }
      c.on('open', () => { this.conns.set(c.peer, c); this.handlers.join(c.peer); });
      c.on('data', (msg) => (msg?.t === 'bye' ? this.#drop(c) : this.handlers.message(c.peer, msg)));
      c.on('close', () => this.#drop(c));
      c.on('error', () => this.#drop(c));
    });
    peer.on('error', (e) => {
      if (e.type !== 'unavailable-id') return this.handlers.error(e);
      // right after a refresh the broker may still hold our old code: keep asking for a while
      if (preferredCode && Date.now() - since < this.retryMs) {
        clearTimeout(this.retry);
        this.retry = setTimeout(() => this.host(preferredCode, since), 2000);
      } else this.host();
    });
  }

  join(code) {
    this.close();
    this.isHost = false;
    const peer = (this.peer = this.#newPeer(undefined));
    peer.on('open', () => {
      const c = (this.link = peer.connect(this.prefix + code, { reliable: true, serialization: 'json' }));
      c.on('open', () => this.handlers.connect());
      c.on('data', (msg) => (msg?.t === 'bye' ? this.#lost(c) : this.handlers.message('host', msg)));
      c.on('close', () => this.#lost(c));
    });
    peer.on('error', (e) => this.handlers.error(e));
  }

  send(id, msg) {
    const c = this.conns.get(id);
    if (c?.open) c.send(msg);
  }

  // bytes still waiting to go out to a guest: they pile up while its link is slow or dead
  backlog(id) { return this.conns.get(id)?.dataChannel?.bufferedAmount ?? 0; }

  broadcast(msg) {
    for (const c of this.conns.values()) if (c.open) c.send(msg);
  }

  toHost(msg) {
    if (this.link?.open) this.link.send(msg);
  }

  close() {
    clearTimeout(this.retry);
    const conns = [...this.conns.values()], link = this.link;
    this.conns.clear();
    this.link = null;
    for (const c of conns) c.close();
    link?.close();
    const peer = this.peer;
    this.peer = null;
    peer?.destroy();
  }

  #drop(c) {
    if (this.conns.get(c.peer) !== c) return;
    this.conns.delete(c.peer);
    c.close();
    this.handlers.leave(c.peer);
  }

  #lost(c) {
    if (c !== this.link) return;
    this.close();
    this.handlers.close();
  }
}
