/**
 * Records the sound effects and music listed in tools/sounds.mjs with ElevenLabs, into public/audio/sfx and
 * public/audio/manifest.json (which the game reads). The race caller has its own recorder: tools/make-chant.mjs.
 *
 *   npm run audio -- --dry          list everything and count characters, record nothing
 *   npm run audio                   record whatever is missing (existing files are kept)
 *   npm run audio -- --only=step_   record only ids starting with this (repeatable, comma separated)
 *   npm run audio -- --force        record again even if the file exists
 *
 * Reads ELEVENLABS_API_KEY from .env. The key never
 * leaves this script: the game only ships the recorded MP3 files.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SFX } from './sounds.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const dry = args.includes('--dry');
const force = args.includes('--force');
const only = args.filter((a) => a.startsWith('--only=')).flatMap((a) => a.slice(7).split(',')).filter(Boolean);
const wanted = (id) => !only.length || only.some((p) => id.startsWith(p));

const sfx = SFX.filter((s) => wanted(s.id));
const sfxDir = join(root, 'public/audio/sfx');

if (dry) {
  for (const s of sfx) console.log(`${s.id.padEnd(22)} [${s.seconds}s${s.loop ? ', loop' : ''}] ${s.prompt}`);
  console.log(`\n${sfx.length} sounds`);
  process.exit(0);
}

const env = Object.fromEntries(
  readFileSync(join(root, '.env'), 'utf8')
    .split(/\r?\n/)
    .filter((l) => /^\w+=/.test(l))
    .map((l) => {
      const i = l.indexOf('=');
      return [l.slice(0, i), l.slice(i + 1).trim()];
    }),
);
if (!env.ELEVENLABS_API_KEY) throw new Error('ELEVENLABS_API_KEY is missing from .env');
const headers = { 'xi-api-key': env.ELEVENLABS_API_KEY, 'content-type': 'application/json' };

async function post(url, body, attempt = 0) {
  const r = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
  if (r.status === 429 && attempt < 5) {
    await new Promise((res) => setTimeout(res, 1500 * (attempt + 1)));
    return post(url, body, attempt + 1);
  }
  if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 300)}`);
  return Buffer.from(await r.arrayBuffer());
}

const jobs = [
  ...sfx.map((s) => ({
    id: s.id,
    file: join(sfxDir, `${s.id}.mp3`),
    run: () =>
      s.music
        ? post('https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128', {
            prompt: s.prompt,
            music_length_ms: s.seconds * 1000,
            model_id: 'music_v1',
            force_instrumental: true,
          })
        : post('https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128', {
        text: s.prompt,
        duration_seconds: s.seconds,
        prompt_influence: 0.7,
        model_id: 'eleven_text_to_sound_v2',
        ...(s.loop ? { loop: true } : {}),
      }),
  })),
].filter((j) => force || !existsSync(j.file));

mkdirSync(sfxDir, { recursive: true });
console.log(`recording ${jobs.length} files…`);
let done = 0;
const failed = [];
const queue = jobs.slice();
await Promise.all(
  Array.from({ length: 3 }, async () => {
    for (let j = queue.shift(); j; j = queue.shift()) {
      try {
        writeFileSync(j.file, await j.run());
        console.log(`[${++done}/${jobs.length}] ${j.id}`);
      } catch (e) {
        failed.push(j.id);
        console.error(`FAILED ${j.id}: ${e.message}`);
      }
    }
  }),
);

// the manifest lists every file that exists, so the game knows what it can play
const file = join(root, 'public/audio/manifest.json');
const manifest = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
// plus the car horn, which was tuned after recording (see sounds.mjs), so it is never recorded over from here
manifest.sfx = [...SFX.map((s) => s.id), 'car_horn'].filter((id) => existsSync(join(sfxDir, `${id}.mp3`)));
writeFileSync(file, JSON.stringify(manifest, null, 1));
console.log(`done: ${done} recorded, ${failed.length} failed; manifest has ${manifest.sfx.length} sounds`);
if (failed.length) process.exitCode = 1;
