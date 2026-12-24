// @ts-check
// Vite plugin: PeerJS's own connection server, at /peer on the server the game itself comes from (`npm run dev` and
// `npm run preview`). Phones on the same Wi-Fi find the room through it, so nobody needs the internet.
// Where it is missing, on a website for example, the game uses PeerJS's public server (see src/net/peer.ts).
import { EventEmitter } from 'node:events';
import { ExpressPeerServer } from 'peer';

const PATH = '/peer';

/** An address as the devices on the network write it; '' for this PC talking to itself. */
const plain = (/** @type {string} */ address = '') => address.replace(/^::ffff:/, '').replace(/^(127\..*|::1)$/, '');

/** @returns {import('vite').Plugin} */
export function peerServer() {
  /** @param {{ httpServer: import('vite').HttpServer | null, middlewares: import('vite').Connect.Server }} server */
  const serve = ({ httpServer, middlewares }) => {
    if (!httpServer) return;
    /** @param {{ url?: string }} req */
    const ours = (req) => !!req.url?.startsWith(`${PATH}/`);

    // it turns down every web socket that isn't its own, Vite's too: so it only gets to hear of its own
    const sockets = /** @type {import('node:http').Server} */ (/** @type {unknown} */ (new EventEmitter()));
    /** Each device's address, and the one it knows this PC by. @type {Map<string, { device: string, pc: string }>} */
    const seen = new Map();
    httpServer.on('upgrade', (/** @type {import('node:http').IncomingMessage} */ req, /** @type {import('node:net').Socket} */ socket, /** @type {Buffer} */ head) => {
      if (!ours(req)) return;
      const id = new URL(req.url ?? '', 'http://pc').searchParams.get('id') ?? '';
      const at = { device: plain(socket.remoteAddress), pc: plain(socket.localAddress) };
      seen.set(id, at);
      socket.once('close', () => seen.get(id) === at && seen.delete(id));
      sockets.emit('upgrade', req, socket, head);
    });

    const server = ExpressPeerServer(sockets, {
      expire_timeout: 2500, // how long a phone waits for a room nobody has: long enough for a host reloading its page
    });
    // Browsers hide their address behind a made-up name that the other device has to ask the whole network for. Many
    // Wi-Fi networks don't pass such questions on, so the address goes out instead: they are all on this network anyway.
    server.on('message', (client, message) => {
      const address = seen.get(client.getId())?.device || seen.get(message.dst)?.pc; // a host on this PC: as the phone knows it
      if (address && message.payload) Object.assign(message, { payload: JSON.parse(JSON.stringify(message.payload).replace(/[\w-]+\.local\b/g, address)) });
    });

    // it starts once it is put into an Express app: a second one of its kind serves as that, and never starts itself
    const app = ExpressPeerServer(sockets).use(PATH, server);
    middlewares.use((req, res, next) => (ours(req) ? app(/** @type {any} */ (req), /** @type {any} */ (res), next) : next()));
  };
  return { name: 'orbit-peer-server', configureServer: serve, configurePreviewServer: serve };
}
