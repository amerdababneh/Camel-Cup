/** A phrase of the race caller, inside the take it was recorded in. */
export interface Phrase {
  take: Take;
  /** Seconds into the take. */
  from: number;
  to: number;
  /** Breaths inside the phrase (seconds into the take): places where it can stop early and still sound natural. */
  breaths: number[];
}

export interface Take {
  buffer: AudioBuffer;
  /** Brings every take to the same loudness. */
  gain: number;
}

/** Where the recorder says each phrase begins and ends (public/audio/chant/<take>.json). */
export interface Cue {
  id: string;
  start: number;
  end: number;
  /** Said in the take but not wanted: cut around, never played. */
  held?: boolean;
}

const HOP = 0.01;
const db = (d: number) => 10 ** (d / 20);

/**
 * Cuts a long take into its phrases. The recorder's timings are only near the mark, so each cut moves to the
 * quietest moment close by, and the silence around every phrase is trimmed: phrases can then follow each other
 * with no gap but the one the caller wants.
 */
export function cutTake(buffer: AudioBuffer, cues: Cue[]): Map<string, Phrase> {
  const data = buffer.getChannelData(0);
  const hop = Math.round(buffer.sampleRate * HOP);
  const loudness = new Float32Array(Math.floor(data.length / hop));
  for (let i = 0; i < loudness.length; i++) {
    let sum = 0;
    for (let k = i * hop; k < (i + 1) * hop; k++) sum += data[k] * data[k];
    loudness[i] = Math.sqrt(sum / hop);
  }
  const speech = loudness.slice().sort()[Math.floor(loudness.length * 0.8)] || 1;
  const at = (t: number) => Math.max(0, Math.min(loudness.length - 1, Math.round(t / HOP)));

  const cuts = [0];
  for (let i = 1; i < cues.length; i++) {
    const a = cues[i - 1].end;
    const b = cues[i].start;
    let best = at(Math.min(a, b) - 0.25);
    for (let k = best; k <= at(Math.max(a, b) + 0.15); k++) if (loudness[k] < loudness[best]) best = k;
    cuts.push(best);
  }
  cuts.push(loudness.length);

  const take: Take = { buffer, gain: 0.3 / speech };
  const out = new Map<string, Phrase>();
  cues.forEach((cue, i) => {
    if (cue.held) return;
    let a = cuts[i];
    let b = cuts[i + 1];
    while (a < b && loudness[a] < speech * db(-30)) a++;
    while (b > a && loudness[b - 1] < speech * db(-30)) b--;
    if (b - a < 20) return; // nothing was said
    const breaths: number[] = [];
    let quiet = 0;
    for (let k = a; k < b; k++) {
      quiet = loudness[k] < speech * db(-22) ? quiet + 1 : 0;
      if (quiet === 5) breaths.push(k * HOP);
    }
    out.set(cue.id, { take, from: Math.max(0, a * HOP - 0.02), to: Math.min(buffer.duration, b * HOP + 0.04), breaths });
  });
  return out;
}
