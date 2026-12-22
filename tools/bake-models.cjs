// Asset authoring step: prepares the crowd's poses and the saddle blanket ahead of time, so no phone has to.
// Run from the project root after changing a person or camel model, its poses or its fit. Requires Playwright with Chromium.
// A stale file does no harm: its version no longer matches, and the game prepares the models itself.
const { chromium } = require('playwright');
const { mkdir, writeFile } = require('node:fs/promises');
const { gzipSync } = require('node:zlib');

async function bake() {
  const { createServer } = await import('vite');
  const server = await createServer({ server: { host: '127.0.0.1', port: 0, strictPort: false } });
  await server.listen();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.on('pageerror', (e) => console.error(e));
    await page.route('**/bake.html', route => route.fulfill({ contentType: 'text/html', body: '<body></body>' }));
    await page.goto(server.resolvedUrls.local[0] + 'bake.html');
    const encoded = await page.evaluate(async () => {
      const { bakeModels } = await import('/tools/bake-models.ts');
      const bytes = await bakeModels();
      let s = '';
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(s);
    });
    const bytes = gzipSync(Buffer.from(encoded, 'base64'), { level: 9 });
    await mkdir('assets/generated', { recursive: true });
    await writeFile('assets/generated/models.bin', bytes);
    console.log('models.bin', bytes.length);
  } finally {
    await browser.close();
    await server.close();
  }
}
bake().catch(error => { console.error(error); process.exitCode = 1; });
