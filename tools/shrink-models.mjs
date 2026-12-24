// Asset authoring step: the models as the game downloads them. Reads assets/models/*/*.glb (the originals, kept as
// they are), writes assets/generated/*.glb: fewer triangles where nobody can tell, simpler versions for the distance,
// 16- and 8-bit vertex data packed with meshopt, and WebP pictures. Run it after changing a model:
//   node tools/shrink-models.mjs        (needs Playwright with Chrome, for the pictures)
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { MeshoptEncoder } from 'meshoptimizer/encoder';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';

const { chromium } = createRequire(import.meta.url)('playwright');

/**
 * `levels`: triangles of each version as a share of the original; the first is the model itself.
 * `share`: the simpler versions reuse the first one's corners (the camel's saddle cloth is fitted to them).
 * `size`, `quality`: longest side and WebP quality of its pictures. `skip`: parts left out.
 */
const MODELS = {
  'camel/camel': { levels: [1, 0.45], share: true, size: 1024, quality: 0.84 },
  'people/fahad': { levels: [0.3], size: 1024, quality: 0.82 },
  'people/omar': { levels: [0.3], size: 1024, quality: 0.82 },
  'props/rifle': { levels: [0.14], size: 512, quality: 0.82 },
  'plants/date-palm': { levels: [1, 0.3, 0.08], size: 512, quality: 0.84, skip: /shadow/ },
  'plants/bush-large': { levels: [1], size: 512, quality: 0.84 },
  'plants/bushes': { levels: [1], size: 512, quality: 0.84 },
};

const TYPES = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

function open(glb) {
  const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  const n = view.getUint32(12, true);
  const json = JSON.parse(glb.subarray(20, 20 + n).toString('utf8'));
  const bin = glb.subarray(20 + n + 8);
  const bytes = (i) => {
    const v = json.bufferViews[i];
    return bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
  };
  const read = (i) => {
    const a = json.accessors[i];
    const Type = TYPES[a.componentType];
    const w = SIZES[a.type];
    const src = bytes(a.bufferView);
    const stride = json.bufferViews[a.bufferView].byteStride ?? w * Type.BYTES_PER_ELEMENT;
    const out = new Type(a.count * w);
    for (let k = 0; k < a.count; k++) {
      const at = (a.byteOffset ?? 0) + k * stride;
      out.set(new Type(src.buffer.slice(src.byteOffset + at, src.byteOffset + at + w * Type.BYTES_PER_ELEMENT)), k * w);
    }
    return { data: out, width: w, count: a.count };
  };
  return { json, bytes, read };
}

/** The picture at most `size` pixels on its longest side, as WebP. */
async function webp(page, data, mime, size, quality) {
  const out = await page.evaluate(async ({ b64, mime, size, quality }) => {
    const blob = await (await fetch(`data:${mime};base64,${b64}`)).blob();
    const img = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const k = Math.min(1, size / Math.max(img.width, img.height));
    const c = new OffscreenCanvas(Math.round(img.width * k), Math.round(img.height * k));
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    const bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/webp', quality })).arrayBuffer());
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }, { b64: Buffer.from(data).toString('base64'), mime, size, quality });
  return Buffer.from(out, 'base64');
}

function simplify(index, prim, share) {
  if (share >= 1) return index;
  const { position, normal, uv } = prim;
  const n = position.count;
  const extra = new Float32Array(n * 5);
  for (let i = 0; i < n; i++) {
    extra.set(normal.data.subarray(i * 3, i * 3 + 3), i * 5);
    extra.set(uv.data.subarray(i * 2, i * 2 + 2), i * 5 + 3);
  }
  const target = Math.max(3, Math.round((index.length * share) / 3) * 3);
  const flags = share < 0.2 ? ['Permissive'] : [];
  const [out] = MeshoptSimplifier.simplifyWithAttributes(index, position.data, 3, extra, 5, [0.4, 0.4, 0.4, 0.6, 0.6], null, target, 1, flags);
  return out;
}

/** The same triangles in the order the vertex cache likes. */
function bestOrder(index) {
  const out = index.slice();
  const [remap] = MeshoptEncoder.reorderMesh(out, true, true);
  const back = new Uint32Array(remap.length);
  remap.forEach((to, from) => to !== 0xffffffff && (back[to] = from));
  return out.map((i) => back[i]);
}

const snorm = (v, max) => Math.round(Math.max(-1, Math.min(1, v)) * max);

async function shrink(page, name, opts) {
  const src = open(await readFile(`assets/models/${name}.glb`));
  const { json } = src;
  const chunks = [];
  let packed = 0;
  let loose = 0; // size once unpacked: the buffer glTF pretends the packed views live in
  const out = { ...json, accessors: [], bufferViews: [], images: [], meshes: [] };
  const push = (bytes) => {
    const at = packed;
    chunks.push(bytes);
    packed += bytes.length;
    const pad = (4 - (packed % 4)) % 4;
    if (pad) chunks.push(Buffer.alloc(pad));
    packed += pad;
    return at;
  };
  const accessor = (data, width, stride, props, mode = 'ATTRIBUTES') => {
    const count = data.byteLength / stride;
    const bytes = MeshoptEncoder.encodeGltfBuffer(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), count, stride, mode);
    out.bufferViews.push({
      buffer: 1, byteOffset: loose, byteLength: data.byteLength, ...(mode === 'ATTRIBUTES' ? { byteStride: stride, target: 34962 } : { target: 34963 }),
      extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: push(bytes), byteLength: bytes.length, byteStride: stride, count, mode } },
    });
    loose += (data.byteLength + 3) & ~3;
    out.accessors.push({ bufferView: out.bufferViews.length - 1, count, type: width, ...props });
    return out.accessors.length - 1;
  };
  const plain = (i) => {
    // small tables (the skeleton's bind matrices): as they were
    const { data, count } = src.read(i);
    const at = push(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
    out.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: data.byteLength });
    out.accessors.push({ bufferView: out.bufferViews.length - 1, count, type: json.accessors[i].type, componentType: json.accessors[i].componentType });
    return out.accessors.length - 1;
  };

  const report = [];
  const write = (prim, levels) => {
    // triangles in the order that packs and draws best (each version on its own), then corners in the order the
    // triangles use them, unused ones left out
    const all = new Uint32Array(levels.reduce((n, l) => n + l.length, 0));
    let at = 0;
    for (const l of levels) (all.set(bestOrder(l), at), (at += l.length));
    const [remap, unique] = MeshoptEncoder.reorderMesh(all, false, false);
    let from = 0;
    const lists = levels.map((l) => all.slice(from, (from += l.length)));
    const place = (a, make, stride) => {
      const o = new make(new ArrayBuffer(unique * stride));
      const w = stride / make.BYTES_PER_ELEMENT;
      return [o, (i, k, v) => (o[remap[i] * w + k] = v), a];
    };
    const each = (a, fn) => {
      for (let i = 0; i < a.count; i++) if (remap[i] !== 0xffffffff) for (let k = 0; k < a.width; k++) fn(i, k, a.data[i * a.width + k]);
    };
    const attributes = {};
    {
      const a = prim.position;
      const lo = [Infinity, Infinity, Infinity];
      const hi = [-Infinity, -Infinity, -Infinity];
      each(a, (i, k, v) => ((lo[k] = Math.min(lo[k], v)), (hi[k] = Math.max(hi[k], v))));
      if (Math.max(...hi.map(Math.abs), ...lo.map(Math.abs)) > 1) {
        // larger than the 16-bit range (−1…1): kept as floats, rounded to 1/16000 of the size
        const step = Math.max(...hi.map((h, k) => h - lo[k])) / 16000;
        const [o, set] = place(a, Float32Array, 12);
        each(a, (i, k, v) => set(i, k, Math.round(v / step) * step));
        attributes.POSITION = accessor(o, 'VEC3', 12, { componentType: 5126, min: lo, max: hi });
      } else {
        const [o, set] = place(a, Int16Array, 8);
        each(a, (i, k, v) => set(i, k, snorm(v, 32767)));
        attributes.POSITION = accessor(o, 'VEC3', 8, { componentType: 5122, normalized: true, min: lo.map((v) => snorm(v, 32767)), max: hi.map((v) => snorm(v, 32767)) });
      }
    }
    if (prim.normal) {
      const [o, set] = place(prim.normal, Int8Array, 4);
      each(prim.normal, (i, k, v) => set(i, k, snorm(v, 127)));
      attributes.NORMAL = accessor(o, 'VEC3', 4, { componentType: 5120, normalized: true });
    }
    if (prim.uv) {
      const inside = prim.uv.data.every((v) => v >= 0 && v <= 1);
      if (inside) {
        const [o, set] = place(prim.uv, Uint16Array, 4);
        each(prim.uv, (i, k, v) => set(i, k, Math.round(v * 65535)));
        attributes.TEXCOORD_0 = accessor(o, 'VEC2', 4, { componentType: 5123, normalized: true });
      } else {
        const [o, set] = place(prim.uv, Float32Array, 8);
        each(prim.uv, (i, k, v) => set(i, k, Math.round(v * 8192) / 8192));
        attributes.TEXCOORD_0 = accessor(o, 'VEC2', 8, { componentType: 5126 });
      }
    }
    if (prim.joints) {
      const [o, set] = place(prim.joints, Uint8Array, 4);
      each(prim.joints, set);
      attributes.JOINTS_0 = accessor(o, 'VEC4', 4, { componentType: 5121 });
      const [w, setW] = place(prim.weights, Uint8Array, 4);
      const { data } = prim.weights;
      for (let i = 0; i < prim.weights.count; i++) {
        if (remap[i] === 0xffffffff) continue;
        const q = [0, 1, 2, 3].map((k) => Math.round(data[i * 4 + k] * 255));
        q[q.indexOf(Math.max(...q))] += 255 - (q[0] + q[1] + q[2] + q[3]); // they add up to exactly one
        q.forEach((v, k) => setW(i, k, v));
      }
      attributes.WEIGHTS_0 = accessor(w, 'VEC4', 4, { componentType: 5121, normalized: true });
    }
    return lists.map((l) => ({
      attributes,
      indices: accessor(unique > 65535 ? l : new Uint16Array(l), 'SCALAR', unique > 65535 ? 4 : 2, { componentType: unique > 65535 ? 5125 : 5123 }, 'TRIANGLES'),
      material: prim.material,
    }));
  };

  // meshes: one per original mesh, and one per simpler version of it, named <mesh>_1, <mesh>_2
  const versions = json.meshes.map((mesh) => {
    const made = opts.levels.map(() => []);
    for (const p of mesh.primitives) {
      const a = p.attributes;
      const prim = {
        position: src.read(a.POSITION), normal: src.read(a.NORMAL), uv: src.read(a.TEXCOORD_0), material: p.material,
        joints: a.JOINTS_0 === undefined ? null : src.read(a.JOINTS_0), weights: a.WEIGHTS_0 === undefined ? null : src.read(a.WEIGHTS_0),
      };
      const index = new Uint32Array(src.read(p.indices).data);
      const levels = opts.levels.map((share) => simplify(index, prim, share));
      report.push(`${mesh.name} ${index.length / 3} → ${levels.map((l) => l.length / 3).join(' / ')} triangles`);
      if (opts.share) write(prim, levels).forEach((q, i) => made[i].push(q));
      else levels.forEach((l, i) => made[i].push(...write(prim, [l])));
    }
    return made.map((primitives, i) => out.meshes.push({ name: i ? `${mesh.name}_${i}` : mesh.name, primitives }) - 1);
  });
  out.nodes = json.nodes.map((n) => ({ ...n, children: n.children?.slice() }));
  json.nodes.forEach((n, i) => {
    if (n.mesh === undefined) return;
    if (opts.skip?.test(n.name ?? '')) {
      delete out.nodes[i].mesh;
      return;
    }
    const [first, ...rest] = versions[n.mesh];
    out.nodes[i].mesh = first;
    const parent = out.nodes.find((q) => q.children?.includes(i)) ?? null;
    for (const [k, mesh] of rest.entries()) {
      out.nodes.push({ ...out.nodes[i], name: `${n.name}_${k + 1}`, mesh, children: undefined, extras: { level: k + 1, of: n.name } });
      if (parent) parent.children.push(out.nodes.length - 1);
      else out.scenes[out.scene ?? 0].nodes.push(out.nodes.length - 1);
    }
  });
  if (json.skins) out.skins = json.skins.map((s) => ({ ...s, inverseBindMatrices: plain(s.inverseBindMatrices) }));

  // only the pictures a material still shows
  const used = new Set();
  const drawn = new Set(out.nodes.flatMap((n) => (n.mesh === undefined ? [] : out.meshes[n.mesh].primitives.map((p) => p.material))));
  json.materials.forEach((m, i) => drawn.has(i) && JSON.stringify(m, (k, v) => (v && typeof v === 'object' && typeof v.index === 'number' && used.add(v.index), v)));
  out.textures = json.textures.map((t) => ({ sampler: t.sampler }));
  for (const i of used) {
    const image = json.images[json.textures[i].source];
    const bytes = await webp(page, src.bytes(image.bufferView), image.mimeType, opts.size, opts.quality);
    out.bufferViews.push({ buffer: 0, byteOffset: push(bytes), byteLength: bytes.length });
    out.images.push({ name: image.name, mimeType: 'image/webp', bufferView: out.bufferViews.length - 1 });
    out.textures[i].extensions = { EXT_texture_webp: { source: out.images.length - 1 } };
    report.push(`${image.name}: ${Math.round(src.bytes(image.bufferView).length / 1024)} → ${Math.round(bytes.length / 1024)} KB`);
  }
  out.textures.forEach((t, i) => used.has(i) || Object.assign(t, { source: 0, extensions: { EXT_texture_webp: { source: 0 } } }));
  out.extensionsUsed = [...new Set([...(json.extensionsUsed ?? []), 'EXT_meshopt_compression', 'KHR_mesh_quantization', 'EXT_texture_webp'])];
  out.extensionsRequired = ['EXT_meshopt_compression', 'KHR_mesh_quantization', 'EXT_texture_webp'];
  delete out.animations;
  out.buffers = [{ byteLength: packed }, { byteLength: loose, extensions: { EXT_meshopt_compression: { fallback: true } } }];

  let head = Buffer.from(JSON.stringify(out));
  head = Buffer.concat([head, Buffer.alloc((4 - (head.length % 4)) % 4, 0x20)]);
  const body = Buffer.concat(chunks);
  const glb = Buffer.concat([Buffer.alloc(20), head, Buffer.alloc(8), body]);
  glb.writeUInt32LE(0x46546c67, 0);
  glb.writeUInt32LE(2, 4);
  glb.writeUInt32LE(glb.length, 8);
  glb.writeUInt32LE(head.length, 12);
  glb.writeUInt32LE(0x4e4f534a, 16);
  glb.writeUInt32LE(body.length, 20 + head.length);
  glb.writeUInt32LE(0x004e4942, 24 + head.length);
  const file = `assets/generated/${name.split('/')[1]}.glb`;
  await writeFile(file, glb);
  const before = (await readFile(`assets/models/${name}.glb`)).length;
  console.log(`${file}: ${Math.round(before / 1024)} → ${Math.round(glb.length / 1024)} KB\n  ${report.join('\n  ')}`);
}

await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
await mkdir('assets/generated', { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
const only = process.argv.slice(2);
for (const [name, opts] of Object.entries(MODELS)) if (!only.length || only.some((o) => name.includes(o))) await shrink(page, name, opts);
await browser.close();
