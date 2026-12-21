/**
 * Records the commentary and sound effects listed in tools/audio-lines.mjs with ElevenLabs, into
 * public/audio/voice, public/audio/sfx and public/audio/manifest.json (which the game reads).
 *
 *   npm run audio -- --dry          list everything and count characters, record nothing
 *   npm run audio                   record whatever is missing (existing files are kept)
 *   npm run audio -- --only=g_intro record only ids starting with this (repeatable, comma separated)
 *   npm run audio -- --force        record again even if the file exists
 *
 * Reads ELEVENLABS_API_KEY, ELEVENLABS_VOICE_ID_MALE and ELEVENLABS_MODEL_ID from .env. The key never
 * leaves this script: the game only ships the recorded MP3 files.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SFX, voiceLines } from './audio-lines.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const dry = args.includes('--dry');
const force = args.includes('--force');
const only = args.filter((a) => a.startsWith('--only=')).flatMap((a) => a.slice(7).split(',')).filter(Boolean);
const wanted = (id) => !only.length || only.some((p) => id.startsWith(p));

const voice = voiceLines().filter((l) => wanted(l.id));
const sfx = SFX.filter((s) => wanted(s.id));
const voiceDir = join(root, 'public/audio/voice');
const sfxDir = join(root, 'public/audio/sfx');

if (dry) {
  for (const l of voice) console.log(`${l.id.padEnd(22)} ${l.text}`);
  for (const s of sfx) console.log(`${s.id.padEnd(22)} [${s.seconds}s${s.loop ? ', loop' : ''}] ${s.prompt}`);
  const chars = voice.reduce((n, l) => n + l.text.length, 0);
  console.log(`\n${voice.length} voice lines (${chars} characters), ${sfx.length} sound effects`);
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
for (const k of ['ELEVENLABS_API_KEY', 'ELEVENLABS_VOICE_ID_MALE', 'ELEVENLABS_MODEL_ID'])
  if (!env[k]) throw new Error(`${k} is missing from .env`);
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
  ...voice.map((l) => ({
    id: l.id,
    file: join(voiceDir, `${l.id}.mp3`),
    run: () =>
      post(`https://api.elevenlabs.io/v1/text-to-speech/${env.ELEVENLABS_VOICE_ID_MALE}?output_format=mp3_44100_128`, {
        text: l.text,
        model_id: env.ELEVENLABS_MODEL_ID,
        language_code: 'ar',
      }),
  })),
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

mkdirSync(voiceDir, { recursive: true });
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
const manifest = {
  voice: voiceLines().map((l) => l.id).filter((id) => existsSync(join(voiceDir, `${id}.mp3`))),
  // plus recorded sounds that were added by hand, not generated (the car horn)
  sfx: [...SFX.map((s) => s.id), 'car_horn'].filter((id) => existsSync(join(sfxDir, `${id}.mp3`))),
};
writeFileSync(join(root, 'public/audio/manifest.json'), JSON.stringify(manifest, null, 1));
console.log(`done: ${done} recorded, ${failed.length} failed; manifest has ${manifest.voice.length} voice, ${manifest.sfx.length} sfx`);
if (failed.length) process.exitCode = 1;
