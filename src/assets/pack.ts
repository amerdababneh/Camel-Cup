/**
 * A small binary container for prepared geometry (see tools/bake-models.cjs): the values as JSON, with every
 * typed array cut out and stored once. Float arrays are kept as 16-bit steps between their smallest and largest
 * value (3 hundredths of a millimetre on a two-metre person), normals and masks as 8-bit ones.
 *
 * Layout: header length (uint32), header JSON, then the arrays, each on a 4-byte boundary.
 */
type Raw = 'Uint16Array' | 'Uint32Array';
/** Offset and length of an array, then its integer type, or the bits, smallest value and step of a float array. */
type Entry = [offset: number, length: number, type: Raw] | [offset: number, length: number, bits: 8 | 16, min: number, step: number];
interface Header {
  arrays: Entry[];
  values: unknown;
}

const REF = '$array';
/** What 8 bits are plenty for. */
const COARSE = new Set(['normal', 'aMask', 'shade']);
const align = (n: number) => (n + 3) & ~3;

export function pack(values: unknown): Uint8Array<ArrayBuffer> {
  const arrays: Entry[] = [];
  const chunks: Uint8Array[] = [];
  const stored = new Map<string, number>();
  let size = 0;

  const store = (a: ArrayBufferView, coarse: boolean): number => {
    let rest: [Raw] | [8 | 16, number, number];
    let data: Uint8Array | Uint16Array | Uint32Array;
    if (a instanceof Float32Array) {
      let min = Infinity;
      let max = -Infinity;
      for (const v of a) {
        min = Math.min(min, v);
        max = Math.max(max, v);
      }
      const bits = coarse ? 8 : 16;
      const step = (max - min) / (2 ** bits - 1) || 1;
      data = coarse ? new Uint8Array(a.length) : new Uint16Array(a.length);
      for (let i = 0; i < a.length; i++) data[i] = Math.round((a[i] - min) / step);
      rest = [bits, min, step];
    } else if (a instanceof Uint16Array || a instanceof Uint32Array) {
      data = a;
      rest = [a.constructor.name as Raw];
    } else throw new Error(`Cannot pack a ${a.constructor.name}`);
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    // the poses of one person share their texture coordinates, masks and triangles
    const id = `${rest}:${data.length}:${bytes.join()}`;
    const known = stored.get(id);
    if (known !== undefined) return known;
    arrays.push([size, data.length, ...rest] as Entry);
    chunks.push(bytes);
    size = align(size + bytes.length);
    stored.set(id, arrays.length - 1);
    return arrays.length - 1;
  };
  const walk = (v: unknown, coarse = false): unknown => {
    if (ArrayBuffer.isView(v)) return { [REF]: store(v, coarse) };
    if (Array.isArray(v)) return v.map((x) => walk(x, coarse || COARSE.has(v[0])));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, coarse || COARSE.has(k))]));
    return v;
  };

  const header = new TextEncoder().encode(JSON.stringify({ values: walk(values), arrays } satisfies Header));
  const start = align(4 + header.length);
  const out = new Uint8Array(start + size);
  new DataView(out.buffer).setUint32(0, header.length, true);
  out.set(header, 4);
  chunks.forEach((c, i) => out.set(c, start + arrays[i][0]));
  return out;
}

export function unpack(buffer: ArrayBuffer): unknown {
  const length = new DataView(buffer).getUint32(0, true);
  const { arrays, values } = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length))) as Header;
  const start = align(4 + length);
  const load = (i: number) => {
    const [offset, n, type, min = 0, step = 1] = arrays[i];
    const at = start + offset;
    if (type === 'Uint16Array') return new Uint16Array(buffer, at, n);
    if (type === 'Uint32Array') return new Uint32Array(buffer, at, n);
    const data = type === 8 ? new Uint8Array(buffer, at, n) : new Uint16Array(buffer, at, n);
    const out = new Float32Array(n);
    for (let k = 0; k < n; k++) out[k] = min + data[k] * step;
    return out;
  };
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== 'object') return v;
    const ref = (v as Record<string, unknown>)[REF];
    if (typeof ref === 'number') return load(ref);
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
  };
  return walk(values);
}
