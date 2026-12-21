// PeerRoom.js expects PeerJS as a global `Peer`. With the npm package we provide that global here,
// so PeerRoom.js stays byte-identical to the shared copy. Import the room from this module only
// (it is loaded on demand, so single player never downloads PeerJS).
import { Peer } from 'peerjs';

(globalThis as unknown as { Peer: typeof Peer }).Peer = Peer;

export { PeerRoom } from './PeerRoom.js';
export { shareablePageUrl, isLocalhost } from './shareUrl.js';
