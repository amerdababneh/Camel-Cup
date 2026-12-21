import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { lanIp } from './tools/vite-lan-ip.js';

export default defineConfig({
  // host: true listens on all interfaces, so phones and other machines on the network can open it
  server: { host: true, port: 5173, strictPort: true },
  preview: { host: true },
  // GET /__lan_ip: the multiplayer QR points phones at this PC's network address, not localhost
  plugins: [lanIp()],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
    rolldownOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        viewer: resolve(import.meta.dirname, 'tools/viewer.html'),
      },
    },
  },
});
