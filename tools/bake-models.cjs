// Asset authoring step: prepares the crowd's poses and the saddle blanket ahead of time, so no phone has to.
// Run from the project root after changing a person or camel model, its poses or its fit. Requires Playwright with Chromium.
// A stale file does no harm: its version no longer matches, and the game prepares the models itself.
const { chromium } = require('playwright');
const { mkdir, writeFile } = require('node:fs/promises');
const { gzipSync } = require('node:zlib');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

async function bake() {
  const { createServer } = await import('vite');
  const server = await createServer({ cacheDir: join(tmpdir(), 'camel-cup-bake'), server: { host: '127.0.0.1', port: 0, strictPort: false } }); // its own cache: a running dev server keeps its
  await server.listen();
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage();
    page.on('console', (m) => m.type() === 'info' && console.log(m.text()));
    page.on('pageerror', (e) => console.error(e));
    await page.route('**/bake.html', route => route.fulfill({ contentType: 'text/html', body: '<body></body>' }));
    await page.goto(server.resolvedUrls.local[0] + 'bake.html');
    const encoded = await page.evaluate(async () => {
      const { bakeModels } = await import('/tools/bake-models.ts');
      return Object.entries(await bakeModels()).map(([group, bytes]) => {
        let s = '';
        for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return [group, btoa(s)];
      });
    });
    await mkdir('assets/generated', { recursive: true });
    for (const [group, packed] of encoded) {
      const bytes = gzipSync(Buffer.from(packed, 'base64'), { level: 9 });
      await writeFile(`assets/generated/${group}.bin`, bytes);
      console.log(`${group}.bin`, bytes.length);
    }
  } finally {
    await browser.close();
    await server.close();
  }
}
bake().catch(error => { console.error(error); process.exitCode = 1; });
