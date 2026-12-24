import { resolve } from 'node:path';
import { defineConfig, type HtmlTagDescriptor, type Plugin } from 'vite';
import { lanIp } from './tools/vite-lan-ip.js';
import { peerServer } from './tools/vite-peer-server.js';

/**
 * The page asks for all the code of its start at once, instead of finding out about each file from the one before: on a
 * phone every such round trip costs a fifth of a second. What the home page itself needs goes first.
 */
function preloadStart(): Plugin {
  let base = '/';
  return {
    name: 'preload-start',
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: 'post',
      handler(_, { bundle, chunk: entry, filename }) {
        if (!bundle || !entry || !filename.endsWith('index.html')) return;
        const asked = new Set([entry.fileName, ...entry.imports]);
        const tags: HtmlTagDescriptor[] = [];
        const ask = (file: string, fetchpriority: string) => {
          const chunk = bundle[file];
          if (chunk?.type !== 'chunk' || asked.has(file)) return;
          asked.add(file);
          tags.push({ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, fetchpriority, href: base + file }, injectTo: 'head' });
          for (const needed of chunk.imports) ask(needed, fetchpriority);
        };
        for (const [module, priority] of [['/src/boot.ts', 'high'], ['/src/Game.ts', 'low']]) {
          for (const chunk of Object.values(bundle)) {
            if (chunk.type === 'chunk' && chunk.facadeModuleId?.endsWith(module)) ask(chunk.fileName, priority);
          }
        }
        return tags;
      },
    },
  };
}

export default defineConfig({
  // host: true listens on all interfaces, so phones and other machines on the network can open it
  server: { host: true, port: 5173, strictPort: true },
  preview: { host: true },
  // GET /__lan_ip: the multiplayer QR points phones at this PC's network address, not localhost
  // /peer: phones find the room through this PC, without the internet
  plugins: [lanIp(), peerServer(), preloadStart()],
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
