/** Every recorded sound but the race caller (tools/chant-lines.mjs): `npm run audio` makes what is missing. */

/**
 * car_horn.mp3 isn't in the list: it is one take of "One single short honk of a classic dual-tone electric car horn, two steady notes sounding
 * together, warm mid-range tone, held for 0.7 seconds, clean stop. Close, dry, outdoors. No echo, no engine, no traffic" (1.3 s), played at two
 * pitches at once (371 and 453 Hz) and given the tone and length of the horn it took over from.
 */

/** Sound effects: { id, prompt, seconds, loop }, from ElevenLabs' sound model v2; `music` ones from its music model. */
export const SFX = [
  { id: 'music_loop', seconds: 32, music: true, prompt: 'Upbeat energetic Kuwaiti khaleeji pop song, instrumental only, classic 1990s and 2000s Gulf hit style: a full Arabic string section playing a soaring unison main melody, oud and qanun answering phrases, bright keyboard lead, deep bass, heavy driving mirwas and tabl Gulf drums in a bouncy danceable khaleeji groove, joyful, fervent and festive, around 115 BPM, consistent energy from start to end with no intro and no outro, seamless loop, no handclaps, no clapping, no vocals, no singing' },
  { id: 'atmosphere', seconds: 30, loop: true, prompt: 'Seamless looping ambience of a desert camel race venue: a large crowd of men chatting and murmuring at a distance, occasional claps and calls, a warm desert breeze, faint far-off car engines, open air, wide stereo, steady and continuous with no build-up or fade, no music, no announcer' },
  { id: 'crowd_cheer', seconds: 15, loop: true, prompt: 'A big outdoor crowd cheering continuously at the climax of a race: excited shouting, whistling and clapping, sustained roar, wide stereo, open air, no music, no announcer' },
  { id: 'crowd_roar', seconds: 6, loop: false, prompt: 'A huge outdoor crowd erupts in a roar of cheers, whistles and applause as the winner crosses the line, the cheering stays high, open air, no music' },
  { id: 'step_1', seconds: 0.5, loop: false, prompt: "A single soft muffled thump of a camel's padded foot landing on loose sand, low and dull, no hoof click, very short, close" },
  { id: 'step_2', seconds: 0.5, loop: false, prompt: "One soft heavy footfall of a running camel on sand, a dull low thud with a faint sand scuff, no hoof click, very short" },
  { id: 'step_3', seconds: 0.5, loop: false, prompt: "A camel's broad soft foot pressing into sand at a gallop, muffled low thump, very short, no click, close" },
  { id: 'step_4', seconds: 0.5, loop: false, prompt: "Single muted padded footstep in desert sand, deep soft thud and a little sand spray, very short, no hard surface" },
  { id: 'camel_grunt_1', seconds: 2, loop: false, prompt: 'A dromedary camel grumbling with a deep throaty gurgle, short, outdoors, natural' },
  { id: 'camel_grunt_2', seconds: 2, loop: false, prompt: 'A camel moaning and bellowing briefly, deep guttural growl, outdoors, natural' },
];
