/**
 * Records the race caller's takes (tools/chant-lines.mjs) with ElevenLabs.
 *
 *   node tools/make-chant.mjs --only=n_barq,num    record these takes
 *   node tools/make-chant.mjs --all                record every take that is missing
 *   … --dry                                        say what would be recorded, and what it costs
 *   … --force                                      record a take again
 *
 * It writes public/audio/chant/<take>.mp3, and <take>.json with where each phrase begins and ends.
 * The key and the voice come from .env and never reach the game.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { takes } from './chant-lines.mjs';

const root = new URL('../', import.meta.url);
const out = new URL('public/audio/chant/', root);
const args = process.argv.slice(2);
const only = args.find((a) => a.startsWith('--only='))?.slice(7).split(',');
const has = (flag) => args.includes(flag);
if (!only && !has('--all')) {
  console.error('Name the takes with --only=…, or pass --all.');
  process.exit(1);
}

const env = Object.fromEntries(
  readFileSync(new URL('.env', root), 'utf8').split(/\r?\n/).filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]),
);

const all = takes();
const unknown = (only ?? []).filter((id) => !all.some((t) => t.id === id));
if (unknown.length) {
  console.error(`No such take: ${unknown.join(', ')}`);
  process.exit(1);
}
const file = (id, ext) => new URL(`${id}.${ext}`, out);
const todo = all.filter((t) => (!only || only.includes(t.id)) && (has('--force') || !existsSync(file(t.id, 'mp3'))));
console.log(`${todo.length} takes, ${todo.reduce((n, t) => n + t.text.length, 0)} characters: ${todo.map((t) => t.id).join(' ')}`);
if (has('--dry')) process.exit();

mkdirSync(fileURLToPath(out), { recursive: true });
async function record(take) {
  const ask = () => fetch(`https://api.elevenlabs.io/v1/text-to-speech/${env.ELEVENLABS_VOICE_ID_MALE}/with-timestamps?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': env.ELEVENLABS_API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ text: take.text, model_id: env.ELEVENLABS_MODEL_ID, language_code: 'ar' }),
  });
  let res = await ask();
  // too many at once: nothing was recorded, so wait and ask again
  for (let i = 0; res.status === 429 && i < 5; i++) {
    await new Promise((done) => setTimeout(done, 5000 * (i + 1)));
    res = await ask();
  }
  if (!res.ok) {
    throw new Error(`${take.id}: ${res.status} ${(await res.text()).slice(0, 300)}`);
  }
  const { audio_base64, alignment: a } = await res.json();
  writeFileSync(file(take.id, 'mp3'), Buffer.from(audio_base64, 'base64'));
  const said = a.characters.join('');
  let from = 0;
  const phrases = take.phrases.map((p) => {
    const at = said.indexOf(p.text, from);
    if (at < 0) throw new Error(`${take.id}: cannot find ${p.id} in the recording`);
    from = at + p.text.length;
    return { id: p.id, start: a.character_start_times_seconds[at], end: a.character_end_times_seconds[from - 1] };
  });
  writeFileSync(file(take.id, 'json'), JSON.stringify(phrases, null, 1));
  console.log(`${take.id}: ${phrases.length} phrases, ${phrases.at(-1).end.toFixed(1)} s`);
}

// three at a time; the first failure stops the rest from starting
const queue = [...todo];
let failed = false;
await Promise.all([1, 2, 3].map(async () => {
  while (queue.length && !failed) {
    try {
      await record(queue.shift());
    } catch (e) {
      failed = true;
      console.error(e.message);
    }
  }
}));
if (failed) process.exitCode = 1;

// the game reads which takes there are from the manifest
const list = new URL('public/audio/manifest.json', root);
const manifest = JSON.parse(readFileSync(list, 'utf8'));
manifest.chant = all.map((t) => t.id).filter((id) => existsSync(file(id, 'mp3')) && existsSync(file(id, 'json'))).sort();
writeFileSync(list, JSON.stringify(manifest, null, 1));
