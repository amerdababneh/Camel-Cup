import { CanvasTexture, ClampToEdgeWrapping, RepeatWrapping, SRGBColorSpace, Texture } from 'three';
import { arabicDigits } from '../util/format';
import type { Ground, Picture } from './surfaces';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function paintSurface(w: number, h: number): Ctx {
  if (typeof OffscreenCanvas !== 'undefined') {
    const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
    if (ctx) return ctx;
  }
  return makeCanvas(w, h)[1];
}

function makeCanvas(w: number, h = w): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })!];
}

const ground = new Map<keyof Ground, Texture>();
/** One of the ground's pictures, repeating along it. */
export function surfaceMap(pictures: Ground, name: keyof Ground, clampAcross = false): Texture {
  const texture = reliefMap(clampAcross);
  texture.colorSpace = SRGBColorSpace;
  fill(texture, pictures[name]);
  ground.set(name, texture);
  return texture;
}

/** The ground's pictures in another size. */
export function repaintGround(pictures: Ground) {
  for (const [name, texture] of ground) {
    texture.dispose(); // graphics memory of the old size
    fill(texture, pictures[name]);
  }
}

/** The ground's relief: its picture comes later (`fill`), if it is shown at all. */
export function reliefMap(clampAcross = false): Texture {
  const texture = new Texture();
  texture.wrapS = clampAcross ? ClampToEdgeWrapping : RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

/** Uses decoded pictures directly. Only those made on this device need a canvas copy. */
export function fill(texture: Texture, image: Picture) {
  if (image instanceof ImageData) {
    const [canvas, ctx] = makeCanvas(image.width, image.height);
    ctx.putImageData(image, 0, 0);
    texture.image = canvas;
  } else {
    texture.image = image;
    if ('close' in image) texture.flipY = false; // a bitmap comes turned already
  }
  texture.needsUpdate = true;
}

function toTexture(c: HTMLCanvasElement, repeat = true): CanvasTexture {
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Random ellipse splats, drawn wrapped so the texture tiles seamlessly. */
function splats(g: Ctx, w: number, h: number, count: number, colors: string[], rMin: number, rMax: number, alpha: number, stretch = 1) {
  for (let i = 0; i < count; i++) {
    const r = rMin + Math.random() * (rMax - rMin);
    const reach = r * Math.max(1, stretch);
    const x = Math.random() * w;
    const y = Math.random() * h;
    const rot = Math.random() * Math.PI;
    g.globalAlpha = alpha * (0.4 + Math.random() * 0.6);
    g.fillStyle = colors[(Math.random() * colors.length) | 0];
    for (const ox of [-w, 0, w]) {
      for (const oy of [-h, 0, h]) {
        const cx = x + ox, cy = y + oy;
        if (cx + reach < 0 || cx - reach > w || cy + reach < 0 || cy - reach > h) continue;
        g.beginPath();
        g.ellipse(cx, cy, r * stretch, r, rot, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  g.globalAlpha = 1;
}

function grain(g: Ctx, w: number, h: number, amount: number) {
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * amount;
    d[i] += n;
    d[i + 1] += n;
    d[i + 2] += n;
  }
  return img;
}

/** Open desert: red-orange sand with wind ripples. */
export function sandTexture(): ImageData {
  const S = 512;
  const g = paintSurface(S, S);
  g.fillStyle = '#c4865c';
  g.fillRect(0, 0, S, S);
  splats(g, S, S, 60, ['#b67650', '#d29a70', '#bf7c52'], 40, 120, 0.16);
  // wind ripples: wavy bands that tile in both directions
  for (let i = 0; i < 70; i++) {
    const y0 = Math.random() * S;
    const amp = 3 + Math.random() * 6;
    const k = (1 + ((Math.random() * 3) | 0)) * ((Math.PI * 2) / S);
    const ph = Math.random() * 6;
    g.globalAlpha = 0.05 + Math.random() * 0.07;
    g.strokeStyle = Math.random() < 0.5 ? '#9c6342' : '#e0b08a';
    g.lineWidth = 1.5 + Math.random() * 2.5;
    for (const oy of [-S, 0, S]) {
      g.beginPath();
      for (let x = 0; x <= S; x += 8) {
        const y = y0 + oy + Math.sin(x * k + ph) * amp;
        if (x === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    }
  }
  g.globalAlpha = 1;
  // soft fine sand: low contrast, so it doesn't speckle at a distance or up close
  splats(g, S, S, 2200, ['#b97d56', '#d3a07a', '#c38660', '#d8a882'], 0.8, 2.4, 0.22);
  return grain(g, S, S, 6);
}


/**
 * Racing number painted on both sides of the neck. Mapped onto an open cylinder whose
 * U runs around the neck (0 = throat, 0.25 = left side, 0.5 = crest) and V runs toward the head,
 * so each side's digits are drawn rotated to read upright from that side.
 */
export function neckNumberTexture(num: number): CanvasTexture {
  const [c, g] = makeCanvas(512, 256);
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 512, 256);
  g.fillStyle = '#141110';
  g.font = 'bold 118px Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const [cx, rot] of [[128, Math.PI / 2], [384, -Math.PI / 2]] as const) {
    g.save();
    g.translate(cx, 132);
    g.rotate(rot);
    g.globalAlpha = 0.92;
    g.fillText(String(num), 0, 6);
    g.restore();
  }
  g.globalAlpha = 1;
  // brushed paint: knock a few speckles out of the digits
  splats(g, 512, 256, 260, ['#ffffff'], 0.6, 1.8, 0.35);
  return toTexture(c, false);
}

/** All the distance-to-go boards on one picture, four across. `cell(i)`: where board i sits on it (u, v, width, height). */
export function signTexture(metres: number[]): { texture: CanvasTexture; cell: (i: number) => [number, number, number, number] } {
  const rows = Math.ceil(metres.length / 4);
  const [c, g] = makeCanvas(1024, rows * 160);
  metres.forEach((m, i) => {
    g.save();
    g.translate((i % 4) * 256, Math.floor(i / 4) * 160);
    signBoard(g, m);
    g.restore();
  });
  // a hair inside each board, so its neighbour never shows along the edge
  const pad = 1.5;
  return {
    texture: toTexture(c, false),
    cell: (i) => [((i % 4) * 256 + pad) / 1024, 1 - (Math.floor(i / 4) * 160 + 160 - pad) / (rows * 160), (256 - 2 * pad) / 1024, (160 - 2 * pad) / (rows * 160)],
  };
}

/** One board, e.g. "400" with Arabic-Indic digits underneath. */
function signBoard(g: Ctx, metres: number) {
  g.fillStyle = '#f7f3ea';
  g.fillRect(0, 0, 256, 160);
  g.strokeStyle = '#a3262a';
  g.lineWidth = 12;
  g.strokeRect(6, 6, 244, 148);
  g.fillStyle = '#1d1a17';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'bold 74px Arial, sans-serif';
  g.fillText(String(metres), 128, 64);
  g.fillStyle = '#a3262a';
  g.font = 'bold 38px Tahoma, Arial, sans-serif';
  g.fillText(`${arabicDigits(metres)} م`, 128, 122);
}

/** Eight-point star lattice used on banners and trackside boards. */
function starPattern(g: Ctx, x0: number, y0: number, w: number, h: number, cell: number, bg: string, fg: string, alpha = 1) {
  g.save();
  g.beginPath();
  g.rect(x0, y0, w, h);
  g.clip();
  g.fillStyle = bg;
  g.fillRect(x0, y0, w, h);
  g.globalAlpha = alpha;
  g.strokeStyle = fg;
  g.lineWidth = cell * 0.07;
  const r = cell * 0.36;
  for (let y = y0 + cell / 2; y < y0 + h + cell; y += cell) {
    for (let x = x0 + cell / 2; x < x0 + w + cell; x += cell) {
      for (const rot of [0, Math.PI / 4]) {
        g.save();
        g.translate(x, y);
        g.rotate(rot);
        g.strokeRect(-r, -r, 2 * r, 2 * r);
        g.restore();
      }
    }
  }
  g.restore();
}

/** Gantry banner: pattern border, Latin + Arabic caption. */
export function bannerTexture(latin: string, arabic: string, bg: string): CanvasTexture {
  const [c, g] = makeCanvas(1024, 128);
  starPattern(g, 0, 0, 1024, 128, 32, bg, '#e9c46a', 0.35);
  const panel = g.createLinearGradient(0, 14, 0, 114);
  panel.addColorStop(0, latin === 'START' ? '#aa3930' : '#21735a');
  panel.addColorStop(0.48, bg);
  panel.addColorStop(1, latin === 'START' ? '#4d1324' : '#092e2b');
  g.fillStyle = panel;
  g.fillRect(150, 14, 724, 100);
  g.strokeStyle = '#e9c46a';
  g.lineWidth = 4;
  g.strokeRect(150, 14, 724, 100);
  g.fillStyle = '#ffffff';
  g.textBaseline = 'middle';
  g.font = 'bold 64px Arial, sans-serif';
  g.textAlign = 'left';
  g.fillText(latin, 180, 66);
  g.textAlign = 'right';
  g.font = 'bold 60px Tahoma, Arial, sans-serif';
  g.fillText(arabic, 844, 68);
  return toTexture(c, false);
}

/** Trackside hoarding with a geometric pattern (no brands). */
export function boardTexture(bg: string, fg: string): CanvasTexture {
  const [c, g] = makeCanvas(512, 128);
  starPattern(g, 0, 0, 512, 128, 64, bg, fg, 0.9);
  g.fillStyle = fg;
  g.fillRect(0, 0, 512, 8);
  g.fillRect(0, 120, 512, 8);
  return toTexture(c, false);
}

/** Red/white bands for the start booms. */
export function stripeTexture(): CanvasTexture {
  const [c, g] = makeCanvas(256, 16);
  for (let i = 0; i < 8; i++) {
    g.fillStyle = i % 2 ? '#f5f2ea' : '#c62828';
    g.fillRect(i * 32, 0, 32, 16);
  }
  const t = toTexture(c);
  t.wrapT = RepeatWrapping;
  return t;
}

// ---------------------------------------------------------------- normal maps

/** Value noise that tiles with the given integer period. */
function tileNoise(x: number, y: number, period: number): number {
  return noise2(x, y, period, period);
}

/** Tangent-space normal map from a tileable height function over [0,1)². */
function normalMap(S: number, height: (u: number, v: number) => number, strength: number): ImageData {
  const hgt = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) hgt[y * S + x] = height(x / S, y / S);
  const img = new ImageData(S, S);
  const d = img.data;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const l = hgt[y * S + ((x + S - 1) % S)];
      const r = hgt[y * S + ((x + 1) % S)];
      const t = hgt[((y + S - 1) % S) * S + x];
      const b = hgt[((y + 1) % S) * S + x];
      let nx = (l - r) * strength;
      let ny = (b - t) * strength; // canvas y runs down, texture v runs up
      let nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      const k = (y * S + x) * 4;
      d[k] = (nx * 0.5 + 0.5) * 255;
      d[k + 1] = (ny * 0.5 + 0.5) * 255;
      d[k + 2] = (nz * 0.5 + 0.5) * 255;
      d[k + 3] = 255;
    }
  }
  return img;
}

/** Wind ripples with fine grain: catches the low sun on the open desert. */
export function sandNormalTexture(): ImageData {
  return normalMap(
    512,
    (u, v) => {
      const warp = tileNoise(u * 6, v * 6, 6) * 0.9 + tileNoise(u * 13, v * 13, 13) * 0.25;
      const t = (v * 14 + warp) % 1;
      const ripple = t < 0.78 ? t / 0.78 : (1 - t) / 0.22; // gentle windward slope, steep lee face
      return ripple * 0.55 + tileNoise(u * 128, v * 128, 128) * 0.1 + tileNoise(u * 40, v * 40, 40) * 0.2;
    },
    6,
  );
}


// ---------------------------------------------------------------- racing surface and roads

// All tiles reuse the same lattice. Compute each sine once instead of six per sample.
const lattice: Float64Array[] = [];
function latticeValue(i: number, j: number) {
  const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function row(j: number) {
  return lattice[j] ??= Float64Array.from({ length: 256 }, (_, i) => latticeValue(i, j));
}

function noise2(x: number, y: number, px: number, py: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const u = x - xi;
  const v = y - yi;
  const fu = u * u * (3 - 2 * u);
  const fv = v * v * (3 - 2 * v);
  const x0 = ((xi % px) + px) % px;
  const x1 = (x0 + 1) % px;
  const y0 = ((yi % py) + py) % py;
  const top = row(y0);
  const bottom = row((y0 + 1) % py);
  const a = top[x0] + (top[x1] - top[x0]) * fu;
  const b = bottom[x0] + (bottom[x1] - bottom[x0]) * fu;
  return a + (b - a) * fv;
}

const smooth01 = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** A random 1-D profile of thin lines across the width (the groomer's tines), scaled to unit spread. */
function lineProfile(n: number, density: number, wMin: number, wMax: number): Float32Array {
  const p = new Float32Array(n);
  const count = Math.round(n * density);
  for (let i = 0; i < count; i++) {
    const x = Math.random() * n;
    const w = wMin + Math.random() * (wMax - wMin);
    const a = (Math.random() < 0.5 ? -1 : 1) * (0.3 + Math.random() * 0.7);
    for (let k = Math.max(0, Math.floor(x - 3 * w)); k <= Math.min(n - 1, Math.ceil(x + 3 * w)); k++) {
      const d = (k - x) / w;
      p[k] += a * Math.exp(-d * d);
    }
  }
  let s = 0;
  for (let k = 0; k < n; k++) s += p[k] * p[k];
  const inv = 1 / Math.sqrt(s / n || 1);
  for (let k = 0; k < n; k++) p[k] *= inv;
  return p;
}

/** Relief → tangent-space normals (x across, y along; canvas y runs down while texture v runs up). */
function reliefNormals(H: Float32Array, SX: number, SY: number, strength: number, aspect: number): ImageData {
  const img = new ImageData(SX, SY);
  const d = img.data;
  for (let y = 0; y < SY; y++) {
    for (let x = 0; x < SX; x++) {
      const l = H[y * SX + Math.max(0, x - 1)];
      const r = H[y * SX + Math.min(SX - 1, x + 1)];
      const t = H[((y + SY - 1) % SY) * SX + x];
      const b = H[((y + 1) % SY) * SX + x];
      let nx = (l - r) * strength;
      let ny = (b - t) * strength * aspect;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      const k = (y * SX + x) * 4;
      d[k] = (nx * 0.5 + 0.5) * 255;
      d[k + 1] = (ny * 0.5 + 0.5) * 255;
      d[k + 2] = (nz * 0.5 + 0.5) * 255;
      d[k + 3] = 255;
    }
  }
  return img;
}

/**
 * Groomed racing sand, after a real track: smooth and pale, combed into fine lines along the course by the
 * groomer's tines, its tyres leaving a few soft compacted bands, packed darker sand along the inside rail,
 * and shallow pad prints along the running lanes. Colour and relief come from the same fields, so they
 * agree. Spans the surface width once (`widthM`, rails `railM` in from each edge) and repeats along the
 * course every `tileM` metres. Contrast stays low, so the surface is calm in motion instead of stripy.
 */
export function trackTextures(widthM: number, tileM: number, railM: number, lanes: number[]): { map: ImageData; normalMap: ImageData } {
  const SX = 1024; // across the track
  const SY = 1024; // along one tile
  const pxX = SX / widthM; // pixels per metre
  const pxY = SY / tileM;
  const H = new Float32Array(SX * SY); // relief
  const C = new Float32Array(SX * SY); // brightness offset
  const P = new Float32Array(SX * SY); // packed or trodden sand, 0…1: darker and a touch redder
  const tines = [lineProfile(SX, 0.3, 0.5, 1.6), lineProfile(SX, 0.3, 0.5, 1.6)];
  const coarse = lineProfile(SX, 0.05, 2.5, 6);
  // the groomer's tyre tracks: soft compacted bands that wander a little (whole cycles per tile, so it repeats)
  const tyres = Array.from({ length: 4 }, () => ({
    x: railM + 1.2 + Math.random() * (widthM - 2 * railM - 2.4),
    amp: 0.08 + Math.random() * 0.15,
    k: 1 + ((Math.random() * 2) | 0),
    ph: Math.random() * Math.PI * 2,
    w: 0.16 + Math.random() * 0.08,
    s: 0.5 + Math.random() * 0.5,
  }));
  for (let y = 0; y < SY; y++) {
    const v = y / SY;
    for (let x = 0; x < SX; x++) {
      const u = x / SX;
      const k = y * SX + x;
      const xm = x / pxX;
      // the tines drift a few pixels, and their lines come and go along the course
      const xi = Math.min(SX - 1, Math.max(0, Math.round(x + (noise2(u * 2, v * 3, 2, 3) - 0.5) * 8)));
      const t = noise2(u * 3, v * 2, 3, 2);
      const fade = 0.45 + 0.55 * noise2(u * 6, v * 5, 6, 5);
      let tyre = 0;
      for (const ty of tyres) {
        const d = (xm - ty.x - Math.sin(v * Math.PI * 2 * ty.k + ty.ph) * ty.amp) / ty.w;
        tyre = Math.max(tyre, Math.exp(-d * d) * ty.s);
      }
      const comb = (tines[0][xi] * (1 - t) + tines[1][xi] * t) * fade * (1 - tyre * 0.7); // tyres press the lines flat
      H[k] = comb * 0.05 + coarse[xi] * 0.04 - tyre * 0.06 + (noise2(u * 9, v * 8, 9, 8) - 0.5) * 0.3 + (noise2(u * 64, v * 56, 64, 56) - 0.5) * 0.08;
      C[k] = comb * 0.03 + coarse[xi] * 0.02;
      // packed sand along the left (inside) rail and a little along the right; loose sand beyond the rails
      const inRails = xm >= railM && xm <= widthM - railM;
      const inside = inRails ? 1 - smooth01((widthM - railM - xm) / 1.9) : 0;
      const outside = inRails ? 1 - smooth01((xm - railM) / 1.1) : 0;
      P[k] = Math.max(inRails ? tyre * 0.6 : 0, inside * 0.9, outside * 0.45);
    }
  }
  // pad prints along each lane (wrapped along the course so the tile repeats seamlessly): shallow soft
  // hollows, a little sand thrown out behind each (canvas +y runs with the race, towards the finish)
  const stamp = (cx: number, cy: number, rx: number, ry: number, depth: number) => {
    const x0 = Math.floor(cx - rx * 2.2);
    const x1 = Math.ceil(cx + rx * 2.2);
    const y0 = Math.floor(cy - ry * 3.2);
    const y1 = Math.ceil(cy + ry * 2.2);
    for (let y = y0; y <= y1; y++) {
      const yy = ((y % SY) + SY) % SY;
      for (let x = Math.max(0, x0); x <= Math.min(SX - 1, x1); x++) {
        const dx = (x - cx) / rx;
        const dy = (y - cy) / ry;
        const bowl = Math.exp(-(dx * dx + dy * dy) * 1.5);
        const spray = Math.exp(-(dx * dx * 1.6 + (dy + 1.6) * (dy + 1.6) * 0.9));
        const k = yy * SX + x;
        H[k] += depth * (-bowl + 0.3 * spray);
        P[k] = Math.max(P[k], bowl * 0.7);
      }
    }
  };
  for (const lane of lanes) {
    let along = Math.random() * 1.5;
    while (along < tileM) {
      const lat = lane + (Math.random() - 0.5) * 0.9;
      // texture u runs from the right-hand edge (−x) to the left (+x); lateral is measured from the left rail
      const cx = (widthM - railM - lat) * pxX;
      const cy = along * pxY;
      const side = Math.random() < 0.5 ? -1 : 1;
      stamp(cx + side * 0.17 * pxX, cy, 0.11 * pxX, 0.15 * pxY, 0.22 + Math.random() * 0.12);
      if (Math.random() < 0.6) stamp(cx - side * 0.17 * pxX, cy + 0.4 * pxY, 0.11 * pxX, 0.15 * pxY, 0.18 + Math.random() * 0.12);
      along += 2.2 + Math.random() * 3;
    }
  }
  for (let i = 0; i < 45; i++) stamp((railM + 0.6 + Math.random() * (widthM - 2 * railM - 1.2)) * pxX, Math.random() * SY, 0.11 * pxX, 0.15 * pxY, 0.1 + Math.random() * 0.1);

  // colour: pale groomed sand; packed and trodden sand darker, loose sand outside the rails a touch lighter
  const img = new ImageData(SX, SY);
  const px = img.data;
  const base = [192, 142, 104];
  for (let y = 0; y < SY; y++) {
    const v = y / SY;
    for (let x = 0; x < SX; x++) {
      const k = y * SX + x;
      const u = x / SX;
      const xm = x / pxX;
      const loose = xm < railM || xm > widthM - railM ? 0.04 : 0;
      let f = 1 + C[k] + H[k] * 0.04 + (noise2(u * 5, v * 4, 5, 4) - 0.5) * 0.07 + (noise2(u * 26, v * 22, 26, 22) - 0.5) * 0.035 - P[k] * 0.09 + loose + (Math.random() - 0.5) * (0.03 + loose);
      f = Math.max(0.6, Math.min(1.25, f));
      const red = P[k] * 0.05;
      px[k * 4] = Math.min(255, base[0] * f * (1 + red));
      px[k * 4 + 1] = Math.min(255, base[1] * f * (1 - red * 0.4));
      px[k * 4 + 2] = Math.min(255, base[2] * f * (1 - red));
      px[k * 4 + 3] = 255;
    }
  }
  return { map: img, normalMap: reliefNormals(H, SX, SY, 2.4, pxY / pxX) };
}

/**
 * Sun-bleached asphalt for an owners' road. Spans the road plane's width once (`widthM`, with sand shoulders
 * `shoulderM` wide on both sides) and repeats every `tileM` metres along it: coarse aggregate, polished wheel
 * paths in each lane, a few repairs and sealed cracks, wind-blown sand drifting in from the edges, solid edge
 * lines and dashed lane lines (3 m dashes every 9 m, so `tileM` should be a multiple of 9).
 */
export function roadTexture(widthM: number, shoulderM: number, lanes: number, tileM: number): ImageData {
  const SX = 1024;
  const SY = 1024;
  const pxX = SX / widthM;
  const a0 = shoulderM; // asphalt edges, metres from the plane's −x edge
  const a1 = widthM - shoulderM;
  const laneW = (a1 - a0) / lanes;
  const asphalt = [104, 102, 99];
  const sand = [198, 150, 110];
  const paint = [236, 232, 220];
  // repairs: rectangles of fresher or older asphalt, wrapped along the road
  const patches = Array.from({ length: 5 }, () => {
    const w = 0.8 + Math.random() * 2.2;
    const x0 = a0 + 0.6 + Math.random() * Math.max(0, a1 - a0 - 1.2 - w);
    return { x0, x1: x0 + w, y0: Math.random() * tileM, h: 1.2 + Math.random() * 4, shade: (Math.random() - 0.5) * 0.14 };
  });
  const img = new ImageData(SX, SY);
  const d = img.data;
  for (let y = 0; y < SY; y++) {
    const v = y / SY;
    const ym = v * tileM;
    // the asphalt's edges are a little ragged
    const e0 = a0 + (noise2(0.5, v * 24, 2, 24) - 0.5) * 0.16;
    const e1 = a1 + (noise2(1.5, v * 24, 2, 24) - 0.5) * 0.16;
    for (let x = 0; x < SX; x++) {
      const u = x / SX;
      const xm = x / pxX;
      let f = 1 + (Math.random() - 0.5) * 0.14 + (noise2(u * 6, v * 5, 6, 5) - 0.5) * 0.08 + (noise2(u * 40, v * 36, 40, 36) - 0.5) * 0.05;
      const chip = Math.random();
      if (chip < 0.018) f += 0.18 + Math.random() * 0.2;
      else if (chip < 0.03) f -= 0.15;
      // two polished wheel paths per lane
      const cl = a0 + (Math.floor((xm - a0) / laneW) + 0.5) * laneW;
      for (const off of [-0.85, 0.85]) {
        const q = (xm - cl - off) / 0.32;
        f -= Math.exp(-q * q) * 0.06;
      }
      for (const p of patches) {
        if (xm < p.x0 || xm > p.x1) continue;
        const dy = (((ym - p.y0) % tileM) + tileM) % tileM;
        if (dy > p.h) continue;
        f += Math.min(xm - p.x0, p.x1 - xm, dy, p.h - dy) < 0.035 ? -0.2 : p.shade; // sealed seam round each
      }
      let r = asphalt[0] * f;
      let gg = asphalt[1] * f;
      let b = asphalt[2] * f;
      // paint, a little worn
      let on = Math.abs(xm - (a0 + 0.3)) < 0.075 || Math.abs(xm - (a1 - 0.3)) < 0.075;
      for (let i = 1; i < lanes && !on; i++) on = Math.abs(xm - (a0 + i * laneW)) < 0.06 && (ym + 1.5) % 9 < 3;
      if (on) {
        const w = Math.max(0, Math.min(1, 0.95 - Math.max(0, noise2(u * 90, v * 70, 90, 70) - 0.55) * 1.6 - Math.random() * 0.12));
        r += (paint[0] - r) * w;
        gg += (paint[1] - gg) * w;
        b += (paint[2] - b) * w;
      }
      // wind-blown sand: covers the shoulders, drifts in from both edges, a thin dusting elsewhere
      const into = Math.min(xm - e0, e1 - xm);
      const drift = noise2(u * 28, v * 30, 28, 30);
      let cov = into < 0 ? 1 : Math.max(0, Math.min(1, 1 - into / (0.5 + drift * 1.1) + (drift - 0.5) * 0.4));
      cov = Math.max(cov * cov, 0.04 + Math.max(0, noise2(u * 9, v * 7, 9, 7) - 0.62) * 0.5);
      const sf = 1 + (Math.random() - 0.5) * 0.08;
      r += (sand[0] * sf - r) * cov;
      gg += (sand[1] * sf - gg) * cov;
      b += (sand[2] * sf - b) * cov;
      const k = (y * SX + x) * 4;
      d[k] = Math.max(0, Math.min(255, r));
      d[k + 1] = Math.max(0, Math.min(255, gg));
      d[k + 2] = Math.max(0, Math.min(255, b));
      d[k + 3] = 255;
    }
  }
  const g = paintSurface(SX, SY);
  g.putImageData(img, 0, 0);
  // sealed cracks: thin dark meandering lines, drawn three times so they wrap along the road
  g.strokeStyle = 'rgba(38, 36, 34, 0.5)';
  g.lineWidth = 1.3;
  for (let i = 0; i < 7; i++) {
    const pts: [number, number][] = [];
    let x = (a0 + 1 + Math.random() * (a1 - a0 - 2)) * pxX;
    let y = Math.random() * SY;
    let dir = Math.random() < 0.7 ? Math.PI / 2 : 0; // mostly along the road
    const n = 14 + ((Math.random() * 18) | 0);
    for (let s = 0; s < n; s++) {
      pts.push([x, y]);
      dir += (Math.random() - 0.5) * 0.9;
      x = Math.max((a0 + 1) * pxX, Math.min((a1 - 1) * pxX, x + Math.cos(dir) * 9));
      y += Math.sin(dir) * 9;
    }
    for (const oy of [-SY, 0, SY]) {
      g.beginPath();
      pts.forEach(([qx, qy], j) => (j ? g.lineTo(qx, qy + oy) : g.moveTo(qx, qy + oy)));
      g.stroke();
    }
  }
  return g.getImageData(0, 0, SX, SY);
}

/** Asphalt aggregate: fine grain with the odd proud stone. Tile it every couple of metres. */
export function asphaltNormalTexture(): ImageData {
  return normalMap(
    512,
    (u, v) => tileNoise(u * 200, v * 200, 200) * 0.5 + Math.max(0, tileNoise(u * 96, v * 96, 96) - 0.55) * 1.4 + tileNoise(u * 28, v * 28, 28) * 0.2,
    4,
  );
}

// ---------------------------------------------------------------- flags

/**
 * Flag of Saudi Arabia (2:3): the shahada in white over a sword whose blade points to the hoist (left)
 * and whose hilt sits toward the fly. Shown unmirrored from both sides by the flag material.
 */
export function saudiFlagTexture(): CanvasTexture {
  const w = 768;
  const h = 512;
  const [c, g] = makeCanvas(w, h);
  g.fillStyle = '#006c35';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#ffffff';
  g.strokeStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if ('direction' in g) g.direction = 'rtl';
  const text = 'لا إله إلا الله محمد رسول الله';
  const fam = '"Sakkal Majalla", "Traditional Arabic", "Arabic Typesetting", "Noto Naskh Arabic", "Geeza Pro", "Times New Roman", serif';
  let size = 124;
  g.font = `bold ${size}px ${fam}`;
  while (g.measureText(text).width > w * 0.8 && size > 24) {
    size -= 4;
    g.font = `bold ${size}px ${fam}`;
  }
  // drawn taller than the font, for the weight of the flag's thuluth calligraphy
  g.save();
  g.translate(w / 2, h * 0.38);
  g.scale(1, 1.9);
  g.fillText(text, 0, 0);
  g.restore();
  // sword: a gently curved blade, tip toward the hoist
  const y = h * 0.7;
  g.beginPath();
  g.moveTo(150, y + 2);
  g.quadraticCurveTo(330, y - 20, 545, y - 11);
  g.lineTo(545, y + 11);
  g.quadraticCurveTo(330, y + 6, 150, y + 2);
  g.fill();
  // guard, grip and a pommel hooking down at the fly end
  g.beginPath();
  g.roundRect(543, y - 25, 13, 50, 5);
  g.fill();
  g.fillRect(554, y - 7, 62, 14);
  g.lineWidth = 11;
  g.lineCap = 'round';
  g.beginPath();
  g.arc(612, y + 9, 15, -Math.PI / 2, Math.PI * 0.45);
  g.stroke();
  return toTexture(c, false);
}
