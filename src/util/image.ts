import { Color, SRGBColorSpace } from 'three';

type Drawable = CanvasImageSource & { width: number; height: number };

/** Average colour of an image (ignoring near-transparent pixels), or null if it can't be read. */
export function averageColor(image: unknown): Color | null {
  const img = image as Drawable | undefined;
  if (!img || !img.width || !img.height) return null;
  try {
    const S = 64;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(img, 0, 0, S, S);
    const d = g.getImageData(0, 0, S, S).data;
    let r = 0;
    let gr = 0;
    let b = 0;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 128) continue;
      r += d[i];
      gr += d[i + 1];
      b += d[i + 2];
      n++;
    }
    if (!n) return null;
    return new Color().setRGB(r / n / 255, gr / n / 255, b / n / 255, SRGBColorSpace);
  } catch {
    return null;
  }
}
