import { AUDIO_BASE, type AudioManifest, type CamelAudio } from './CamelAudio';

/** How much a line matters: 0 filler, 1 normal, 2 important, 3 urgent (cuts in), 4 the winner (cuts anything). */
export type Priority = 0 | 1 | 2 | 3 | 4;

interface Item {
  ids: string[];
  priority: Priority;
  /** Audio-clock time it was asked for: stale lines are dropped. */
  at: number;
}

interface Playing {
  src: AudioBufferSourceNode;
  gain: GainNode;
  priority: Priority;
}

/** Lines older than this are dropped unless they matter (the race has moved on). */
const MAX_AGE = 2.2;
const MAX_AGE_IMPORTANT = 4;

/**
 * Plays the recorded commentary clips (public/audio/voice, made by `npm run audio`): one line at a time,
 * urgent lines cutting in, stale ones dropped, several clips of one line (a roll call) back to back.
 * Without recordings it stays silent.
 */
export class Commentator {
  private readonly ids = new Set<string>();
  private readonly raw = new Map<string, Promise<ArrayBuffer | null>>();
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly decoding = new Set<string>();
  private readonly lastUsed = new Map<string, number>();
  private queue: Item[] = [];
  private playing: Playing | null = null;
  /** The rest of a multi-clip line still to play. */
  private rest: string[] = [];
  private gapUntil = 0;

  constructor(private readonly audio: CamelAudio) {
    void fetch(`${AUDIO_BASE}manifest.json`)
      .then((r) => (r.ok ? (r.json() as Promise<AudioManifest>) : null))
      .then((m) => m?.voice.forEach((id) => this.ids.add(id)))
      .catch(() => {});
  }

  get available(): boolean {
    return this.ids.size > 0;
  }

  get busy(): boolean {
    return !!this.playing || this.queue.length > 0 || this.rest.length > 0;
  }

  has(id: string): boolean {
    return this.ids.has(id);
  }

  /** One recorded variant of a generic group (g_<group>_N), the one used longest ago. */
  pick(group: string): string | null {
    let best: string | null = null;
    let bestT = Infinity;
    for (let i = 1; i < 10; i++) {
      const id = `g_${group}_${i}`;
      if (!this.ids.has(id)) continue;
      const t = (this.lastUsed.get(id) ?? -1e9) + Math.random(); // random among the unused
      if (t < bestT) {
        bestT = t;
        best = id;
      }
    }
    return best;
  }

  /** Seconds since a clip last played (Infinity if never). */
  since(id: string): number {
    const ctx = this.audio.context;
    const t = this.lastUsed.get(id);
    return ctx && t !== undefined ? ctx.currentTime - t : Infinity;
  }

  /** Start downloading clips so they are ready when needed. */
  preload(ids: Iterable<string>) {
    for (const id of ids) if (this.ids.has(id)) this.fetchRaw(id);
  }

  /** Ask for a line (one clip, or several played back to back). Missing clips are skipped. */
  say(ids: string | (string | null)[], priority: Priority) {
    const ctx = this.audio.context;
    const list = (typeof ids === 'string' ? [ids] : ids).filter((id): id is string => !!id && this.ids.has(id));
    if (!ctx || !list.length) return;
    list.forEach((id) => this.decode(id));
    const cur = this.playing?.priority ?? -1;
    if (this.playing && priority >= 3 && priority > cur) {
      this.cut();
      this.queue = this.queue.filter((q) => q.priority >= priority);
    } else if (this.busy && priority === 0) {
      return; // filler only fills silence
    }
    this.queue.push({ ids: list, priority, at: ctx.currentTime });
    this.queue.sort((a, b) => b.priority - a.priority || a.at - b.at);
    if (this.queue.length > 3) this.queue.length = 3;
  }

  /** Silence now (back to the menu, results). */
  stop() {
    this.cut();
    this.queue = [];
  }

  update() {
    const ctx = this.audio.context;
    if (!ctx || this.playing || ctx.currentTime < this.gapUntil) return;
    if (this.rest.length) {
      const id = this.rest[0];
      const buf = this.buffers.get(id);
      if (buf) {
        this.rest.shift();
        this.play(id, buf, 2);
      } else if (!this.decoding.has(id)) this.rest.shift(); // failed to load
      return;
    }
    const now = ctx.currentTime;
    this.queue = this.queue.filter((q) => now - q.at < (q.priority >= 2 ? MAX_AGE_IMPORTANT : MAX_AGE));
    const next = this.queue[0];
    if (!next) {
      this.audio.duck(false);
      return;
    }
    const first = next.ids[0];
    const buf = this.buffers.get(first);
    if (!buf) {
      if (!this.decoding.has(first)) this.queue.shift();
      return; // still decoding: wait (it ages out if it takes too long)
    }
    this.queue.shift();
    this.rest = next.ids.slice(1);
    this.play(first, buf, next.priority);
  }

  private play(id: string, buf: AudioBuffer, priority: Priority) {
    const ctx = this.audio.context!;
    const out = this.audio.voiceOut!;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    src.connect(gain).connect(out);
    src.start();
    this.lastUsed.set(id, ctx.currentTime);
    this.audio.duck(true);
    const p: Playing = { src, gain, priority };
    this.playing = p;
    src.onended = () => {
      if (this.playing !== p) return;
      this.playing = null;
      this.gapUntil = ctx.currentTime + (this.rest.length ? 0.05 : 0.35);
    };
  }

  private cut() {
    const p = this.playing;
    this.rest = [];
    if (!p) return;
    this.playing = null;
    const ctx = this.audio.context!;
    p.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.04);
    p.src.stop(ctx.currentTime + 0.2);
  }

  private fetchRaw(id: string): Promise<ArrayBuffer | null> {
    let p = this.raw.get(id);
    if (!p) {
      p = fetch(`${AUDIO_BASE}voice/${id}.mp3`)
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .catch(() => null);
      this.raw.set(id, p);
    }
    return p;
  }

  private decode(id: string) {
    const ctx = this.audio.context;
    if (!ctx || this.buffers.has(id) || this.decoding.has(id)) return;
    this.decoding.add(id);
    void this.fetchRaw(id)
      .then((data) => (data ? ctx.decodeAudioData(data.slice(0)) : null))
      .then((buf) => {
        if (buf) this.buffers.set(id, buf);
      })
      .catch(() => {})
      .finally(() => this.decoding.delete(id));
  }
}
