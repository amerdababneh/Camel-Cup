// Optional asset authoring step. Requires Playwright with Chromium installed.
// Run from the project root after changing a surface recipe or course dimensions.
const { chromium } = require('playwright');
const { mkdir, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

async function bake() {
  const { createServer } = await import('vite');
  const server = await createServer({ cacheDir: join(tmpdir(), 'camel-cup-bake'), server: { host: '127.0.0.1', port: 0, strictPort: false } }); // its own cache: a running dev server keeps its
  await server.listen();
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage();
    await page.route('**/bake.html', route => route.fulfill({ contentType: 'text/html', body: '<body></body>' }));
    await page.goto(server.resolvedUrls.local[0] + 'bake.html');
    const version = await page.evaluate(async () => {
      const { jobs, surfaceVersion } = await import('/src/world/surfaces.ts');
      const track = jobs.track();
      const land = jobs.landscape();
      const road = jobs.asphalt();
      window.tiles = { track: track.map, relief: track.normalMap, sand: land.sand, sandNormal: land.sandNormal,
        berm: land.berm, grain: road.grain, left: road.roads[0], right: road.roads[1] };
      return surfaceVersion;
    });
    const dir = 'assets/surfaces';
    await mkdir(dir, { recursive: true });
    // relief must keep every value; the colours only their fine grain, which survives at 0.98 and a third of the size
    const exact = ['relief', 'sandNormal', 'grain'];
    const keys = await page.evaluate(() => Object.keys(window.tiles));
    const files = [...keys.map(key => [key, key, 1]), ...keys.filter(key => !exact.includes(key)).map(key => [key + '-low', key, 0.5])]; // Low graphics: half the size
    for (const [file, key, scale] of files) {
      const encoded = await page.evaluate(async ([key, scale, exact]) => {
        const image = window.tiles[key];
        const surface = (w, h) => {
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          return canvas.getContext('2d', { willReadFrequently: true });
        };
        const full = surface(image.width, image.height);
        full.putImageData(image, 0, 0);
        const ctx = surface(image.width * scale, image.height * scale);
        const { width, height } = ctx.canvas;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(full.canvas, 0, 0, width, height);
        const wanted = ctx.getImageData(0, 0, width, height).data;
        const data = ctx.canvas.toDataURL('image/webp', exact ? 1 : 0.98);
        const check = new Image();
        check.src = data;
        await check.decode();
        ctx.drawImage(check, 0, 0);
        const got = ctx.getImageData(0, 0, width, height).data;
        const off = wanted.reduce((sum, v, i) => sum + Math.abs(v - got[i]), 0) / wanted.length;
        if (off > (exact ? 0 : 1.5)) throw Error(`${key} came out ${off} off`);
        return data.split(',')[1];
      }, [key, scale, exact.includes(key)]);
      const bytes = Buffer.from(encoded, 'base64');
      await writeFile(dir + '/' + file + '.webp', bytes);
      console.log(file, bytes.length);
    }
    await writeFile(dir + '/version.json', JSON.stringify({ version }) + '\n');
  } finally {
    await browser.close();
    await server.close();
  }
}
bake().catch(error => { console.error(error); process.exitCode = 1; });
