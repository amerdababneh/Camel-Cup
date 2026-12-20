import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  // host: true listens on all interfaces, so phones and other machines on the network can open it
  server: { host: true, port: 5173, strictPort: true },
  preview: { host: true },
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
