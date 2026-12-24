// PeerRoom.js expects PeerJS as a global `Peer`. With the npm package we provide that global here,
// so PeerRoom.js stays as close to the shared copy as it can. Import the room from this module only
// (it is loaded on demand, so single player never downloads PeerJS).
import { Peer } from 'peerjs';

(globalThis as unknown as { Peer: typeof Peer }).Peer = Peer;

export { PeerRoom } from './PeerRoom.js';
export { shareablePageUrl, isLocalhost } from './shareUrl.js';

/** Where the connection server of tools/vite-peer-server.js answers. */
const OWN_PATH = '/peer';
/** It is given this long to answer (ms). */
const PATIENCE = 5000;

/**
 * The connection server that brings phones and host together, as options for a `PeerRoom`. The PC the game comes from has
 * one of its own, so on the same Wi-Fi nobody needs the internet. A website has none: undefined, PeerJS's public server.
 * Host and phones have the page from the same place, so they come to the same answer.
 */
export async function connectionServer(): Promise<object | undefined> {
  const { hostname, port, protocol } = location;
  const secure = protocol === 'https:';
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), PATIENCE);
  try {
    const answer = await fetch(`${OWN_PATH}/peerjs/id`, { cache: 'no-store', signal: stop.signal });
    // an id, not the "page not found" of a website
    if (/^[\da-f-]{36}$/.test(await answer.text())) return { host: hostname, port: Number(port) || (secure ? 443 : 80), path: OWN_PATH, secure };
  } catch {
    /* none here */
  } finally {
    clearTimeout(timer);
  }
  return undefined;
}
