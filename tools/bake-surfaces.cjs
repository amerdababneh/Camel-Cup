// Optional asset authoring step. Requires Playwright with Chromium installed.
// Run from the project root after changing a surface recipe or course dimensions.
const { chromium } = require('playwright');
const { mkdir, writeFile } = require('node:fs/promises');

async function bake() {
  const { createServer } = await import('vite');
  const server = await createServer({ server: { host: '127.0.0.1', port: 0, strictPort: false } });
  await server.listen();
  const browser = await chromium.launch();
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
    for (const key of await page.evaluate(() => Object.keys(window.tiles))) {
      const encoded = await page.evaluate(async key => {
        const image = window.tiles[key];
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.putImageData(image, 0, 0);
        const data = canvas.toDataURL('image/webp', 1);
        const check = new Image();
        check.src = data;
        await check.decode();
        ctx.drawImage(check, 0, 0);
        const decoded = ctx.getImageData(0, 0, canvas.width, canvas.height);
        if (!image.data.every((v, i) => v === decoded.data[i])) throw Error('Lossy output for ' + key);
        return data.split(',')[1];
      }, key);
      const bytes = Buffer.from(encoded, 'base64');
      await writeFile(dir + '/' + key + '.webp', bytes);
      console.log(key, bytes.length);
    }
    await writeFile(dir + '/version.json', JSON.stringify({ version }) + '\n');
  } finally {
    await browser.close();
    await server.close();
  }
}
bake().catch(error => { console.error(error); process.exitCode = 1; });
