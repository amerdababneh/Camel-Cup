import { ACESFilmicToneMapping, PCFShadowMap, WebGLRenderer } from 'three';
import type { QualityPreset } from '../settings';

/**
 * The WebGL renderer plus window sizing and adaptive resolution: the render scale drops when frames
 * are slow and climbs back when there's headroom. Listeners hear about every size change.
 */
export class RenderSurface {
  readonly renderer: WebGLRenderer;
  private maxPixelRatio!: number;
  private minPixelRatio!: number;
  private pixelRatio!: number;
  private readonly listeners: ((w: number, h: number, pixelRatio: number) => void)[] = [];
  private perfAcc = 0;
  private perfFrames = 0;
  /** Consecutive slow two-second windows: one slow moment (loading, a tab switch) must not drop the resolution. */
  private slowWindows = 0;
  /** Consecutive windows that no lower resolution would save. */
  private lateWindows = 0;
  /** Told when this device can't keep up with the graphics level: under 20 frames a second for six seconds, or under 28 at its lowest resolution. */
  onTooSlow: (() => void) | null = null;

  constructor(container: HTMLElement, q: QualityPreset) {
    this.setScale(q);
    // the canvas's own MSAA (chosen once: a context can't change it; a Graphics switch to or from Low applies it on the next load)
    const renderer = new WebGLRenderer({ antialias: q.msaa > 0, powerPreference: 'high-performance' });
    renderer.debug.checkShaderErrors = import.meta.env.DEV; // asking makes the page wait for every shader in turn
    renderer.setPixelRatio(this.pixelRatio);
    renderer.setSize(innerWidth, innerHeight);
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.88;
    renderer.shadowMap.enabled = true; // the baked static shadows are on at every quality
    renderer.shadowMap.type = PCFShadowMap;
    container.appendChild(renderer.domElement);
    const vignette = document.createElement('div');
    vignette.className = 'vignette';
    container.appendChild(vignette);
    this.renderer = renderer;
    addEventListener('resize', () => this.resize());
  }

  /** Live quality change: new resolution cap. */
  setQuality(q: QualityPreset) {
    this.setScale(q);
    this.resize();
  }

  /** Sharpness of the preset, and how far it may drop: never below 0.85, which looked pixelated. */
  private setScale(q: QualityPreset) {
    this.maxPixelRatio = this.pixelRatio = Math.min(devicePixelRatio, q.pixelRatio);
    this.minPixelRatio = Math.min(this.maxPixelRatio, Math.max(0.85, (this.maxPixelRatio * q.minPixelRatio) / q.pixelRatio));
    this.perfAcc = this.perfFrames = this.slowWindows = this.lateWindows = 0;
  }

  onResize(fn: (w: number, h: number, pixelRatio: number) => void) {
    this.listeners.push(fn);
  }

  /** Feed the real (unscaled, unclamped) time in seconds of every frame that drew the race or the line-up. */
  sample(real: number) {
    if (real <= 0 || real > 1) return; // ignore stalls and background-tab throttling
    this.perfAcc += real;
    this.perfFrames++;
    if (this.perfAcc < 2) return;
    const avg = this.perfAcc / this.perfFrames;
    this.perfAcc = 0;
    this.perfFrames = 0;
    let next = this.pixelRatio;
    const lowest = this.pixelRatio < this.minPixelRatio + 0.01;
    this.lateWindows = avg > 1 / 20 || (lowest && avg > 1 / 28) ? this.lateWindows + 1 : 0;
    if (this.lateWindows === 3) this.onTooSlow?.();
    this.slowWindows = avg > 1 / 40 ? this.slowWindows + 1 : 0;
    if (this.slowWindows >= 2) next = Math.max(this.minPixelRatio, this.pixelRatio - (avg > 1 / 30 ? 0.25 : 0.1));
    else if (avg < 1 / 55) next = Math.min(this.maxPixelRatio, this.pixelRatio + 0.1);
    if (Math.abs(next - this.pixelRatio) > 0.01) {
      this.pixelRatio = next;
      this.resize();
    }
  }

  resize() {
    // a hidden or collapsed view reports 0×0; keep the last size rather than make zero-sized render targets
    if (innerWidth < 2 || innerHeight < 2) return;
    const w = innerWidth;
    const h = innerHeight;
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(w, h);
    for (const fn of this.listeners) fn(w, h, this.pixelRatio);
  }
}
