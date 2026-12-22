// @ts-check
// Vite plugin: GET /__lan_ip → {"ip": "192.168.x.x"} (same endpoint gms serve.py provides),
// so the join QR on the host points at this PC's network address instead of "localhost".
import os from 'node:os';

/** Picks the most likely Wi-Fi/LAN IPv4 address of this machine. */
export function findLanIp() {
  const all = Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal);
  const score = (/** @type {string} */ ip) => (ip.startsWith('192.168.') ? 3 : ip.startsWith('10.') ? 2 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 1 : 0);
  all.sort((a, b) => score(b.address) - score(a.address));
  return all[0]?.address ?? '127.0.0.1';
}

/** @returns {import('vite').Plugin} */
export function lanIp() {
  /** @param {{ middlewares: import('vite').Connect.Server }} server */
  const serve = ({ middlewares }) => {
    middlewares.use('/__lan_ip', (_req, res) => {
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify({ ip: findLanIp() }));
    });
  };
  // `vite preview` as well: phones load the finished build much faster than the dev server's
  return { name: 'orbit-lan-ip', configureServer: serve, configurePreviewServer: serve };
}
