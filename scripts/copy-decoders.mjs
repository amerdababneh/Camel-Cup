// Copies the Draco and Basis (KTX2) decoders from three.js into public/decoders so compressed
// GLB models load without fetching anything from a CDN. Runs automatically after `npm install`.
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const libs = join(root, 'node_modules/three/examples/jsm/libs');
const out = join(root, 'public/decoders');

const pairs = [
  [join(libs, 'draco/gltf'), join(out, 'draco')],
  [join(libs, 'basis'), join(out, 'basis')],
];
for (const [from, to] of pairs) {
  if (!existsSync(from)) {
    console.warn(`copy-decoders: ${from} not found, skipped`);
    continue;
  }
  mkdirSync(to, { recursive: true });
  cpSync(from, to, { recursive: true, filter: (p) => !p.endsWith('.md') });
}
console.log('copy-decoders: decoders copied to public/decoders');
