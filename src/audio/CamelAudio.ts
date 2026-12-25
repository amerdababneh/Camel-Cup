import { isTouchDevice } from '../util/device';

/** Where the recorded sounds live (made by `npm run audio`, listed in public/audio/manifest.json). */
export const AUDIO_BASE = `${import.meta.env.BASE_URL}audio/`;

export interface AudioManifest {
  /** The race caller's takes (public/audio/chant). */
  chant?: string[];
  sfx: string[];
}

function peakOf(buf: AudioBuffer): number {
  const d = buf.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
  return peak;
}


/** Loops are matched by loudness (RMS), one-shots by peak, and one-shots start where the sound does. */
function trim(buf: AudioBuffer, id: string): { gain: number; offset: number } {
  const d = buf.getChannelData(0);
  let peak = 0;
  let sum = 0;
  let onset = -1;
  // every fourth sample tells as much about a level, and there are millions
  for (let i = 0; i < d.length; i += 4) {
    const a = Math.abs(d[i]);
    if (a > peak) peak = a;
    sum += a * a;
    if (onset < 0 && a > 0.04) onset = i;
  }
  const rms = Math.sqrt((sum * 4) / d.length);
  const loop = id === 'atmosphere' || id === 'crowd_cheer' || id === 'music_loop';
  if (loop) return { gain: rms > 1e-4 ? Math.min(20, 0.2 / rms) : 1, offset: 0 };
  return { gain: peak > 1e-3 ? Math.min(6, 0.9 / peak) : 1, offset: Math.max(0, onset / buf.sampleRate - 0.004) };
}

/**
 * Game sound with Web Audio. Recorded crowd, camel footsteps and grunts (public/audio/sfx) are used when
 * they are there; until then everything falls back to synthesised placeholders: crowd, convoy engines, padded
 * footfalls, car horns, start horn and barrier. The commentary plays on its own bus and ducks the ambience.
 */
export class CamelAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  /** Crowd murmur and convoy engines. */
  private ambienceBus!: GainNode;
  /** Ducks the ambience while the commentator speaks. */
  private duckGain!: GainNode;
  /** Horns, hooves, barrier, countdown. */
  private sfxBus!: GainNode;
  /** Commentary. */
  private voiceBus!: GainNode;
  private voiceVol = 1;
  private readonly samples = new Map<string, AudioBuffer>();
  /** Per-sample level correction and start offset (recordings come out at very different levels). */
  private readonly sampleTrim = new Map<string, { gain: number; offset: number }>();
  /** Recorded footsteps good enough to use. */
  private readonly steps: string[] = [];
  private sampleLoad: Promise<void> | null = null;
  private crowdCheer: GainNode | null = null;
  private atmosphere: GainNode | null = null;
  private crowd!: GainNode;
  private engines!: GainNode;
  private engineOsc: OscillatorNode[] = [];
  /** Null until the sounds load. */
  private noise: AudioBuffer | null = null;
  private wanted = false;
  private ambienceVol = 0.8;
  private sfxVol = 0.9;
  muted = false;
  private focused = true;
  /** The player is elsewhere (another tab, window or app, or the phone is locked): all sound stops where it is and goes on from there on return. */
  away = document.hidden;
  /** True where the sound goes on while another window of this computer is in use: it then only stops with the page out of sight. */
  keepsOn = () => false;

  constructor() {
    const check = (focused: boolean) => {
      this.focused = focused;
      this.away = document.hidden || (!focused && !isTouchDevice() && !this.keepsOn()); // on a phone the page can lose the focus while it is being played
      this.follow();
    };
    document.addEventListener('visibilitychange', () => check(this.focused));
    addEventListener('blur', () => check(false));
    // a touch or a key means the player is here, whatever the browser said; and an iPhone may only let the sound go on with one
    for (const type of ['focus', 'pointerdown', 'pointerup', 'keydown']) addEventListener(type, () => check(true), true);
  }

  /** Brings the sound in line with `away`: called on every change, also when one the browser was still busy with comes out late. */
  private readonly follow = () => {
    const ctx = this.ctx;
    if (ctx && (ctx.state === 'running') === this.away) void (this.away ? ctx.suspend() : ctx.resume()).catch(() => {});
  };

  /** Must be called from a user gesture (browser autoplay rules). The sounds themselves come with `load`. */
  start() {
    if (this.ctx) return this.follow();
    const ctx = new AudioContext();
    this.ctx = ctx;
    ctx.addEventListener('statechange', this.follow);
    this.follow();
    this.master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);
    this.ambienceBus = ctx.createGain();
    this.duckGain = ctx.createGain();
    this.sfxBus = ctx.createGain();
    this.voiceBus = ctx.createGain();
    this.ambienceBus.connect(this.duckGain).connect(this.master);
    this.sfxBus.connect(this.master);
    this.voiceBus.connect(ctx.destination); // past the compressor, so the crowd can't pump the voice
    this.applyVolumes();
    this.crowd = ctx.createGain();
    this.crowd.gain.value = 0;
    this.engines = ctx.createGain();
    this.engines.gain.value = 0;
    if (this.wanted) this.fill();
  }

  /** Lets the sounds load (as soon as sound is allowed): called when what the player is waiting to see is there. */
  load() {
    if (this.wanted) return;
    this.wanted = true;
    if (this.ctx) this.fill();
  }

  private fill() {
    const ctx = this.ctx!;
    // three seconds of noise, at a rate that covers what is made of it (nothing above 3 kHz)
    const rate = 12000;
    this.noise = ctx.createBuffer(1, rate * 3, rate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    // crowd murmur: band-passed noise
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 800;
    bp.Q.value = 0.55;
    this.loop(1).connect(bp).connect(this.crowd).connect(this.ambienceBus);

    // convoy: low saw drones plus rumble noise
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 320;
    lp.connect(this.engines).connect(this.ambienceBus);
    for (const f of [52, 77, 104]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = 0.12;
      o.connect(g).connect(lp);
      o.start();
      this.engineOsc.push(o);
    }
    const rl = ctx.createBiquadFilter();
    rl.type = 'lowpass';
    rl.frequency.value = 180;
    const rg = ctx.createGain();
    rg.gain.value = 0.9;
    this.loop(0.6).connect(rl).connect(rg).connect(this.engines);
    void this.loadSamples();
  }

  /** The audio context once started (the commentator decodes its clips with it). */
  get context(): AudioContext | null {
    return this.ctx;
  }

  /** For a sound of the moment: null while the player is away, or all of them would come at once on return. */
  private get live(): AudioContext | null {
    return this.away ? null : this.ctx;
  }

  /** Fetch and decode the recorded sound effects, then swap the synthesised crowd for them. */
  private loadSamples(): Promise<void> {
    if (this.sampleLoad) return this.sampleLoad;
    this.sampleLoad = (async () => {
      const ctx = this.ctx!;
      let manifest: AudioManifest;
      try {
        manifest = await (await fetch(`${AUDIO_BASE}manifest.json`)).json();
      } catch {
        return; // nothing recorded yet: keep the placeholders
      }
      await Promise.all(
        manifest.sfx.map(async (id) => {
          try {
            const data = await (await fetch(`${AUDIO_BASE}sfx/${id}.mp3`)).arrayBuffer();
            const buf = await ctx.decodeAudioData(data);
            this.samples.set(id, buf);
            this.sampleTrim.set(id, trim(buf, id));
            // a footstep that came out near-silent would only be amplified hiss
            if (id.startsWith('step_') && peakOf(buf) >= 0.05) this.steps.push(id);
          } catch {
            /* skip a broken file */
          }
        }),
      );
      const bed = (id: string, level: number) => {
        const buf = this.samples.get(id);
        if (!buf) return null;
        const s = ctx.createBufferSource();
        s.buffer = buf;
        s.loop = true;
        const g = ctx.createGain();
        g.gain.value = level;
        const norm = ctx.createGain();
        norm.gain.value = this.sampleTrim.get(id)?.gain ?? 1;
        s.connect(norm).connect(g).connect(this.ambienceBus);
        s.start(ctx.currentTime, Math.random() * buf.duration);
        return g;
      };
      // the venue bed (crowd, breeze, far engines) low and steady; the recorded cheering rises with the race
      this.atmosphere = bed('atmosphere', 0.1);
      this.crowdCheer = bed('crowd_cheer', 0);
      this.startMusic();
      if (this.crowdCheer) this.crowd.gain.cancelScheduledValues(0);
    })();
    return this.sampleLoad;
  }

  /**
   * Background music over the atmosphere, kept low under the crowd and the commentator. Generated music
   * doesn't loop cleanly, so each pass crossfades into the next over a couple of seconds.
   */
  private startMusic() {
    const ctx = this.ctx!;
    const buf = this.samples.get('music_loop');
    if (!buf) return;
    const out = ctx.createGain();
    out.gain.value = 0.1 * (this.sampleTrim.get('music_loop')?.gain ?? 1); // low: a bed under the crowd and the commentator
    out.connect(this.ambienceBus);
    const XF = 2.5;
    const lead = this.sampleTrim.get('music_loop')?.offset ?? 0;
    const len = buf.duration - lead;
    const pass = (at: number) => {
      const s = ctx.createBufferSource();
      s.buffer = buf;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(1, at + XF);
      g.gain.setValueAtTime(1, at + len - XF);
      g.gain.linearRampToValueAtTime(0, at + len);
      s.connect(g).connect(out);
      s.start(at, lead);
      s.stop(at + len + 0.05);
      // schedule the next pass a little before this one starts fading
      const next = at + len - XF;
      setTimeout(() => pass(next), Math.max(0, (next - ctx.currentTime - 1) * 1000));
    };
    pass(ctx.currentTime + 0.05);
  }

  /** Play a recorded one-shot sample. Returns false if it isn't loaded. */
  private sample(id: string, volume: number, rate = 1, pan = 0, bus: GainNode = this.sfxBus): boolean {
    const ctx = this.live;
    const buf = this.samples.get(id);
    if (!ctx || !buf) return false;
    const s = ctx.createBufferSource();
    s.buffer = buf;
    s.playbackRate.value = rate;
    const t = this.sampleTrim.get(id) ?? { gain: 1, offset: 0 };
    const g = ctx.createGain();
    g.gain.value = volume * t.gain;
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    s.connect(g).connect(p).connect(bus);
    s.start(ctx.currentTime, t.offset);
    return true;
  }

  private loop(rate: number): AudioBufferSourceNode {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.playbackRate.value = rate;
    s.start();
    return s;
  }

  /** Crowd excitement 0..1: murmur at rest, cheering as it rises, never below `floor` (the race's steady roar under the caller). */
  setCrowd(level: number, floor = 0) {
    const t = this.live?.currentTime;
    if (t === undefined) return;
    if (this.crowdCheer) {
      // recorded crowd: the venue bed stays at 0.1, the cheering rises with the race (the synthesised murmur stays off)
      this.crowd.gain.setTargetAtTime(0, t, 0.3);
      this.atmosphere?.gain.setTargetAtTime(0.1, t, 0.4);
      const cheer = Math.max(0, (level - 0.25) / 0.75);
      this.crowdCheer.gain.setTargetAtTime(Math.max(floor, cheer * cheer * 0.9), t, 0.5);
      return;
    }
    this.crowd.gain.setTargetAtTime(0.04 + level * 0.32, t, 0.3);
  }

  /** The crowd erupts (a winner crosses the line). */
  roar() {
    this.sample('crowd_roar', 0.9, 1, 0, this.ambienceBus);
  }

  /** A camel grumbling somewhere near the start line. */
  grunt(volume: number, pan = 0) {
    this.sample(Math.random() < 0.5 ? 'camel_grunt_1' : 'camel_grunt_2', volume, 0.92 + Math.random() * 0.16, pan);
  }

  /** Commentator speaking: duck the crowd and engines a little. */
  duck(on: boolean) {
    if (!this.ctx) return;
    this.duckGain.gain.setTargetAtTime(on ? 0.55 : 1, this.ctx.currentTime, on ? 0.08 : 0.5);
  }

  /** Bus the commentator plays into (null until audio has started). */
  get voiceOut(): GainNode | null {
    return this.ctx ? this.voiceBus : null;
  }

  /** level 0..1 (how many cars are near), speed m/s (engine pitch). */
  setEngines(level: number, speed: number) {
    const t = this.live?.currentTime;
    if (t === undefined) return;
    this.engines.gain.setTargetAtTime(level * 0.55, t, 0.2);
    const k = 1 + Math.min(1.2, speed / 14) * 0.9;
    this.engineOsc.forEach((o, i) => o.frequency.setTargetAtTime([52, 77, 104][i] * k, t, 0.4));
  }

  /**
   * One recorded step, kept clean: only its first fifth of a second (the clips carry a hissy tail), faded
   * out, low-passed so no hiss gets through, and never boosted more than 2× (quiet clips were amplified
   * up to 6×, hiss and all). Many overlapping footfalls then stay a soft patter instead of a wash of noise.
   */
  private stepSample(id: string, volume: number, rate: number, pan: number): boolean {
    const ctx = this.live;
    const buf = this.samples.get(id);
    if (!ctx || !buf) return false;
    const trimmed = this.sampleTrim.get(id) ?? { gain: 1, offset: 0 };
    const t = ctx.currentTime;
    const LEN = 0.2;
    const s = ctx.createBufferSource();
    s.buffer = buf;
    s.playbackRate.value = rate;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1300;
    const g = ctx.createGain();
    const peak = volume * Math.min(2, trimmed.gain);
    g.gain.setValueAtTime(peak, t);
    g.gain.setValueAtTime(peak, t + LEN * 0.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t + LEN);
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    s.connect(lp).connect(g).connect(p).connect(this.sfxBus);
    s.start(t, trimmed.offset, LEN * rate + 0.02);
    return true;
  }

  /** Padded footfall on sand: a recorded step when there are some, else a synthesised thud. */
  footfall(volume: number, pan = 0) {
    const ctx = this.live;
    if (!ctx || volume <= 0.01) return;
    const step = this.steps[(Math.random() * this.steps.length) | 0];
    if (step && this.stepSample(step, 0.5 * volume, 0.88 + Math.random() * 0.24, pan)) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 280 + Math.random() * 160;
    const g = this.env(t, 0.5 * volume, 0.006, 0.11);
    src.connect(f).connect(g).connect(this.sfxBus);
    src.start(t, Math.random() * 2, 0.14);
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(85, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.1);
    const og = this.env(t, 0.45 * volume, 0.006, 0.13);
    o.connect(og).connect(this.sfxBus);
    o.start(t);
    o.stop(t + 0.16);
  }

  /**
   * Two-tone car horn. volume 0..1, pan -1..1, pitch multiplier;
   * `double` gives the owner's "beep-beep".
   */
  horn(volume: number, pan = 0, pitch = 1, double = false) {
    const ctx = this.live;
    if (!ctx || volume <= 0.02) return;
    // the recorded horn when it loaded (each car a little different in pitch); else the synthesised one
    if (this.sample('car_horn', 0.81 * volume, pitch, pan)) return;
    const t0 = ctx.currentTime;
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2600;
    lp.connect(p).connect(this.sfxBus);
    const blasts = double ? [[0, 0.16], [0.24, 0.42]] : [[0, 0.3 + Math.random() * 0.3]];
    for (const [start, len] of blasts) {
      const t = t0 + start;
      for (const f of [415, 523]) {
        const o = ctx.createOscillator();
        o.type = 'square';
        o.frequency.value = f * pitch;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.07 * volume, t + 0.015);
        g.gain.setValueAtTime(0.07 * volume, t + len);
        g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.05);
        o.connect(g).connect(lp);
        o.start(t);
        o.stop(t + len + 0.07);
      }
    }
  }

  /** Official start: a long low horn. */
  startHorn() {
    const ctx = this.live;
    if (!ctx) return;
    const t = ctx.currentTime;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1400;
    lp.connect(this.sfxBus);
    for (const f of [233, 311, 349]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      const g = this.env(t, 0.09, 0.03, 1.1);
      o.connect(g).connect(lp);
      o.start(t);
      o.stop(t + 1.2);
    }
  }

  /** Booms swinging up: metallic clank. */
  barrier() {
    const ctx = this.live;
    if (!ctx) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1300;
    bp.Q.value = 3;
    const g = this.env(t, 0.6, 0.002, 0.2);
    src.connect(bp).connect(g).connect(this.sfxBus);
    src.start(t, 0, 0.25);
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = 620;
    const og = this.env(t, 0.12, 0.002, 0.35);
    o.connect(og).connect(this.sfxBus);
    o.start(t);
    o.stop(t + 0.4);
  }

  /** The stamina logo taken: four quick rising notes and a shimmer on the last. */
  pickup() {
    const ctx = this.live;
    if (!ctx) return;
    [523, 659, 784, 1047, 2093].forEach((f, i) => {
      const last = i > 3;
      const t = ctx.currentTime + Math.min(i, 3) * 0.075;
      const o = ctx.createOscillator();
      o.type = last ? 'sine' : 'triangle';
      o.frequency.value = f;
      const decay = i < 3 ? 0.16 : 0.7;
      o.connect(this.env(t, last ? 0.08 : 0.26, 0.008, decay)).connect(this.sfxBus);
      o.start(t);
      o.stop(t + decay + 0.1);
    });
  }

  beep(high = false) {
    const ctx = this.live;
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.frequency.value = high ? 1046 : 660;
    const g = this.env(t, 0.18, 0.005, high ? 0.45 : 0.18);
    o.connect(g).connect(this.sfxBus);
    o.start(t);
    o.stop(t + 0.5);
  }

  /** Ambience, sound-effect and commentary levels 0..1 (player settings). */
  setVolumes(ambience: number, sfx: number, voice = this.voiceVol) {
    this.ambienceVol = ambience;
    this.sfxVol = sfx;
    this.voiceVol = voice;
    this.applyVolumes();
  }

  setMuted(m: boolean) {
    this.muted = m;
    this.applyVolumes();
  }

  private applyVolumes() {
    if (!this.ctx) return;
    this.master.gain.value = this.muted ? 0 : 1;
    this.ambienceBus.gain.value = this.ambienceVol;
    this.sfxBus.gain.value = this.sfxVol;
    this.voiceBus.gain.value = this.muted ? 0 : this.voiceVol;
  }

  private env(t: number, peak: number, attack: number, decay: number): GainNode {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    return g;
  }
}
