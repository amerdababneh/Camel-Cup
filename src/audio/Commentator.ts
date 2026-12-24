import { AUDIO_BASE, type AudioManifest, type CamelAudio } from './CamelAudio';
import { cutTake, type Cue, type Phrase } from './chantTake';

/** How much a phrase matters: 1 normal, 2 important, 3 urgent (comes in at the next breath), 4 the winner. */
export type Priority = 1 | 2 | 3 | 4;

interface Item {
  ids: string[];
  priority: Priority;
  /** Audio-clock time it was asked for: stale phrases are dropped. */
  at: number;
}

interface Playing {
  src: AudioBufferSourceNode;
  gain: GainNode;
  priority: number;
  phrase: Phrase;
  startedAt: number;
}

/** Phrases older than this are dropped unless they matter (the race has moved on). */
const MAX_AGE = 3.5;
const MAX_AGE_IMPORTANT = 6;
/** The breath between phrases, seconds. */
const BREATH = 0.1;
/** Speech is decoded at this rate: all the track loudspeaker lets through, for half the memory. */
const RATE = 22050;

/**
 * The race caller's voice: phrases cut out of the long takes in public/audio/chant (made by `npm run chant`),
 * strung together with only a breath between them and heard through the track's loudspeakers. Urgent phrases
 * come in at the caller's next breath rather than mid-word. Without recordings it stays silent.
 */
export class Commentator {
  private takes: Promise<Set<string>> | null = null;
  private wanted = new Set<string>();
  private readonly phrases = new Map<string, Phrase>();
  private readonly loading = new Set<string>();
  private readonly lastUsed = new Map<string, number>();
  private queue: Item[] = [];
  private playing: Playing | null = null;
  /** Audio-clock time the phrase being said ends. */
  private endsAt = 0;
  private speaker: AudioNode | null = null;

  constructor(private readonly audio: CamelAudio) {}

  /** The takes this race needs, the first ones first. They load in the background, and the names of the last field are let go. */
  load(takes: string[]) {
    this.wanted = new Set(takes);
    for (const id of this.phrases.keys()) if (!takes.some((t) => id.startsWith(`${t}_`))) this.phrases.delete(id);
    this.takes ??= fetch(`${AUDIO_BASE}manifest.json`)
      .then((r) => (r.ok ? (r.json() as Promise<AudioManifest>) : null))
      .then((m) => new Set(m?.chant ?? []))
      .catch(() => new Set<string>());
    void this.takes.then((recorded) => {
      const left = takes.filter((t) => recorded.has(t));
      const lane = async () => {
        for (let t = left.shift(); t; t = left.shift()) if (this.wanted.has(t)) await this.loadTake(t);
      };
      void lane();
      void lane();
    });
  }

  has(id: string): boolean {
    return this.phrases.has(id);
  }

  /** Seconds since a phrase was last said (Infinity if never). */
  since(id: string): number {
    const t = this.lastUsed.get(id);
    return t === undefined ? Infinity : this.now - t;
  }

  /** Of these phrases, the one said longest ago (any of those not said yet). */
  freshest(ids: string[]): string | null {
    let best: string | null = null;
    let bestT = Infinity;
    for (const id of ids) {
      if (!this.phrases.has(id)) continue;
      const t = (this.lastUsed.get(id) ?? -1e6) + Math.random();
      if (t < bestT) {
        bestT = t;
        best = id;
      }
    }
    return best;
  }

  /** One phrase of a general take (`fill1` → fill1_1, fill1_2, …), the one said longest ago. */
  pick(take: string): string | null {
    return this.freshest(Array.from({ length: 9 }, (_, i) => `${take}_${i + 1}`));
  }

  /** Ask for a phrase, or several in a row. Any that aren't there are skipped. */
  say(ids: string | (string | null)[] | null, priority: Priority) {
    const list = [ids].flat().filter((id): id is string => !!id && this.phrases.has(id));
    if (!this.audio.context || this.audio.away || !list.length) return;
    if (priority >= 3) {
      this.queue = this.queue.filter((q) => q.priority >= priority - 1); // small talk makes way
      if (this.playing && this.playing.priority < priority) this.breakOff(priority);
    }
    this.queue.push({ ids: list, priority, at: this.now });
    this.queue.sort((a, b) => b.priority - a.priority || a.at - b.at);
    if (this.queue.length > 3) this.queue.length = 3;
  }

  /** Silence now (pause, back to the menu). */
  stop() {
    this.queue = [];
    this.fade(this.now);
    this.playing = null;
    this.endsAt = 0;
    this.audio.duck(false);
  }

  /** Every frame. `next` is asked for something to say whenever nothing is waiting, which keeps the chant going. */
  update(next?: () => string | null) {
    const now = this.now;
    if (!this.audio.context || this.audio.away || now < this.endsAt + BREATH) return;
    this.playing = null;
    this.queue = this.queue.filter((q) => now - q.at < (q.priority >= 2 ? MAX_AGE_IMPORTANT : MAX_AGE));
    while (this.queue.length) {
      const item = this.queue[0];
      const id = item.ids.shift()!;
      item.at = now; // the rest of a run doesn't grow stale while it is being said
      if (!item.ids.length) this.queue.shift();
      if (this.phrases.has(id) && this.since(id) > 8) return this.play(id, item.priority); // else just said
    }
    const id = next?.();
    if (id && this.phrases.has(id)) this.play(id, 0);
    else this.audio.duck(false);
  }

  private get now(): number {
    return this.audio.context?.currentTime ?? 0;
  }

  private play(id: string, priority: number) {
    const phrase = this.phrases.get(id);
    if (!phrase) return; // its field has gone
    const ctx = this.audio.context!;
    const t = ctx.currentTime;
    const length = phrase.to - phrase.from;
    const src = ctx.createBufferSource();
    src.buffer = phrase.take.buffer;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(phrase.take.gain, t + 0.01);
    gain.gain.setValueAtTime(phrase.take.gain, t + length - 0.02);
    gain.gain.linearRampToValueAtTime(0, t + length);
    src.connect(gain).connect((this.speaker ??= this.loudspeaker(ctx)));
    src.start(t, phrase.from, length);
    this.playing = { src, gain, priority, phrase, startedAt: t };
    this.endsAt = t + length;
    this.lastUsed.set(id, t);
    this.audio.duck(true);
  }

  /** Something urgent: stop at the next breath, or almost at once when none is near (or for the winner). */
  private breakOff(priority: Priority) {
    const p = this.playing!;
    const now = this.now;
    if (this.endsAt - now < 0.3) return;
    const into = p.phrase.from + (now - p.startedAt);
    const wait = priority === 4 ? 0.35 : 1.5;
    const breath = p.phrase.breaths.find((b) => b > into + 0.03 && b < into + wait);
    this.fade(breath === undefined ? now : now + breath - into);
    p.priority = priority;
  }

  private fade(at: number) {
    const p = this.playing;
    if (!p) return;
    p.gain.gain.cancelScheduledValues(at);
    p.gain.gain.setValueAtTime(p.phrase.take.gain, at);
    p.gain.gain.linearRampToValueAtTime(0, at + 0.05);
    p.src.stop(at + 0.06);
    this.endsAt = at + 0.05;
  }

  /** The horn speakers along the track: no lows or highs, driven hard, with a slap of echo off the stands. */
  private loudspeaker(ctx: AudioContext): AudioNode {
    const low = ctx.createBiquadFilter();
    low.type = 'highpass';
    low.frequency.value = 260;
    const high = ctx.createBiquadFilter();
    high.type = 'lowpass';
    high.frequency.value = 5200;
    const drive = ctx.createWaveShaper();
    drive.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * 2.2));
    const out = ctx.createGain();
    out.gain.value = 0.45;
    low.connect(high).connect(drive).connect(out).connect(this.audio.voiceOut!);
    for (const [seconds, level] of [[0.09, 0.16], [0.17, 0.09]]) {
      const echo = ctx.createDelay(0.5);
      echo.delayTime.value = seconds;
      const g = ctx.createGain();
      g.gain.value = level;
      drive.connect(echo).connect(g).connect(out);
    }
    return low;
  }

  private async loadTake(take: string) {
    if (this.loading.has(take) || [...this.phrases.keys()].some((id) => id.startsWith(`${take}_`))) return;
    this.loading.add(take);
    try {
      const url = `${AUDIO_BASE}chant/${take}`;
      const [mp3, cues] = await Promise.all([fetch(`${url}.mp3`).then((r) => r.arrayBuffer()), fetch(`${url}.json`).then((r) => r.json() as Promise<Cue[]>)]);
      const buffer = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(mp3);
      if (this.wanted.has(take)) for (const [id, phrase] of cutTake(buffer, cues)) this.phrases.set(id, phrase);
    } catch {
      /* that take stays unsaid */
    } finally {
      this.loading.delete(take);
    }
  }
}
