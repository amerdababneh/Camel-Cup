import { BufferAttribute, BufferGeometry } from 'three';

/**
 * A mesh over a grid of heights, kept row by row. `xs`, `zs`: where the grid's columns and rows run. `shade` writes the
 * colour of grid point `k` at `out[at]`. The light comes from the slopes.
 */
export function heightField(xs: number[], zs: number[], height: Float32Array, shade: (k: number, out: Float32Array, at: number) => void): BufferGeometry {
  const nx = xs.length;
  const nz = zs.length;
  const position = new Float32Array(nx * nz * 3);
  const normal = new Float32Array(nx * nz * 3);
  const color = new Float32Array(nx * nz * 3);
  const index = new Uint16Array((nx - 1) * (nz - 1) * 6);
  let k = 0;
  let at = 0;
  let t = 0;
  for (let j = 0; j < nz; j++) {
    const back = j ? 1 : 0;
    const front = j < nz - 1 ? 1 : 0;
    for (let i = 0; i < nx; i++, k++, at += 3) {
      const left = i ? 1 : 0;
      const right = i < nx - 1 ? 1 : 0;
      position[at] = xs[i];
      position[at + 1] = height[k];
      position[at + 2] = zs[j];
      const sx = (height[k + right] - height[k - left]) / (xs[i + right] - xs[i - left]);
      const sz = (height[k + front * nx] - height[k - back * nx]) / (zs[j + front] - zs[j - back]);
      const up = 1 / Math.sqrt(sx * sx + 1 + sz * sz);
      normal[at] = -sx * up;
      normal[at + 1] = up;
      normal[at + 2] = -sz * up;
      shade(k, color, at);
      if (!i || !j) continue;
      const a = k - nx - 1;
      index[t++] = a; index[t++] = k - 1; index[t++] = k;
      index[t++] = a; index[t++] = k; index[t++] = a + 1;
    }
  }
  return new BufferGeometry()
    .setAttribute('position', new BufferAttribute(position, 3))
    .setAttribute('normal', new BufferAttribute(normal, 3))
    .setAttribute('color', new BufferAttribute(color, 3))
    .setIndex(new BufferAttribute(index, 1));
}
