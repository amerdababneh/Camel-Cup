import { BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, Material, Matrix4, MeshStandardMaterial, Object3D, Vector3 } from 'three';
import { finishes, paintedCopies, whiteTints } from './painted';

export interface FieldItem {
  matrix: Matrix4;
  color?: Color;
}

/** One level of detail: the meshes that draw an item, up to `until` metres away. */
export interface FieldLevel {
  parts: { geometry: BufferGeometry; material: Material }[];
  until: number;
}

/** Only the baked shadow camera looks at this layer: stand-ins that cast shadows and are never drawn. */
export const BAKE_LAYER = 2;

/** Half the widest view the cameras take, with room to turn before the next sort. */
const CONE = Math.cos((64 * Math.PI) / 180);
const CONE_SIN = Math.sin((64 * Math.PI) / 180);
const at = new Vector3();
const dir = new Vector3();

/**
 * Many copies of one thing (posts, palms, shrubs, rocks) spread along the course, drawn with one call per level of
 * detail. Whenever the camera has moved or turned a little, the copies in front of it are sorted by distance into
 * those levels; the ones behind it or past the last level are not drawn at all.
 */
export class InstanceField {
  readonly group = new Group();
  private readonly n: number;
  private readonly source: Float32Array;
  /** Null: nothing is tinted (the copies then share one white tint, so tinted and untinted fields share a shader). */
  private readonly colors: Float32Array | null;
  /** x, y, z and radius of each item. */
  private readonly balls: Float32Array;
  private readonly levels: { until: number; meshes: InstancedMesh[]; matrices: InstancedBufferAttribute; colors: InstancedBufferAttribute | null; count: number }[] = [];
  private readonly lastPos = new Vector3(Infinity, 0, 0);
  private readonly lastDir = new Vector3();

  /** `radius`: of the untransformed thing, about its origin. `step`: metres the camera may move before a new sort. */
  constructor(items: FieldItem[], levels: FieldLevel[], radius: number, private readonly step = 3) {
    const n = (this.n = items.length);
    this.source = new Float32Array(n * 16);
    this.balls = new Float32Array(n * 4);
    this.colors = items.some((i) => i.color) ? new Float32Array(n * 3) : null;
    items.forEach(({ matrix, color }, i) => {
      matrix.toArray(this.source, i * 16);
      const e = matrix.elements;
      this.balls.set([e[12], e[13], e[14], radius * matrix.getMaxScaleOnAxis()], i * 4);
      if (this.colors) (color ?? new Color(1, 1, 1)).toArray(this.colors, i * 3);
    });
    const white = this.colors ? null : whiteTints(n);
    for (const { parts, until } of levels) {
      const matrices = new InstancedBufferAttribute(new Float32Array(n * 16), 16).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
      const colors = this.colors && (new InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(DynamicDrawUsage) as InstancedBufferAttribute);
      const meshes = parts.map(({ geometry, material }) => {
        const mesh = new InstancedMesh(geometry, material, 0);
        mesh.instanceMatrix = matrices; // the parts of one level stand together: one upload
        mesh.instanceColor = colors ?? white;
        mesh.frustumCulled = false; // sorted out here
        mesh.receiveShadow = true;
        this.group.add(mesh);
        return mesh;
      });
      this.levels.push({ until, meshes, matrices, colors, count: 0 });
    }
  }

  /** One copy of each level, wherever the camera is: for handing them all to the graphics chip before the race. The next update sorts again. */
  sample() {
    for (const l of this.levels) {
      (l.matrices.array as Float32Array).set(this.source.subarray(0, 16));
      l.matrices.needsUpdate = true;
      for (const mesh of l.meshes) {
        mesh.count = 1;
        mesh.visible = true;
      }
    }
    this.lastPos.x = Infinity;
  }

  update(camera: Object3D) {
    camera.getWorldDirection(dir);
    at.setFromMatrixPosition(camera.matrixWorld);
    if (at.distanceToSquared(this.lastPos) < this.step * this.step && dir.dot(this.lastDir) > 0.995) return;
    this.lastPos.copy(at);
    this.lastDir.copy(dir);
    const { balls, source, levels, colors } = this;
    for (const l of levels) l.count = 0;
    for (let i = 0; i < this.n; i++) {
      const b = i * 4;
      const dx = balls[b] - at.x;
      const dy = balls[b + 1] - at.y;
      const dz = balls[b + 2] - at.z;
      const r = balls[b + 3];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d > r + 4) {
        // in front of the camera, or near enough to the edge of its view to show
        const ahead = dx * dir.x + dy * dir.y + dz * dir.z;
        const aside = Math.sqrt(Math.max(0, d * d - ahead * ahead));
        if (aside * CONE - ahead * CONE_SIN > r) continue;
      }
      let level = 0;
      while (level < levels.length && d - r > levels[level].until) level++;
      if (level === levels.length) continue;
      const l = levels[level];
      const to = l.count++;
      const m = l.matrices.array;
      for (let k = 0, a = to * 16, c = i * 16; k < 16; k++) m[a + k] = source[c + k];
      if (colors) for (let k = 0; k < 3; k++) l.colors!.array[to * 3 + k] = colors[i * 3 + k];
    }
    for (const l of levels) {
      for (const mesh of l.meshes) {
        mesh.count = l.count;
        mesh.visible = l.count > 0;
      }
      if (!l.count) continue;
      for (const [a, size] of [[l.matrices, 16], [l.colors, 3]] as const) {
        if (!a) continue;
        a.clearUpdateRanges();
        a.addUpdateRange(0, l.count * size);
        a.needsUpdate = true;
      }
    }
  }
}

/** Copies that only cast shadows into the baked map: a simple shape will do, and it is never drawn. `leaves`: open shapes, cast from both sides. */
export function shadowOnly(items: FieldItem[], shapes: BufferGeometry[], leaves = false): Object3D[] {
  return shapes.map((geometry) => {
    const mesh = paintedCopies(geometry, items.length);
    if (leaves) mesh.material = finishes(new MeshStandardMaterial({ vertexColors: true, shadowSide: DoubleSide })); // the painted shader again
    items.forEach((it, i) => mesh.setMatrixAt(i, it.matrix));
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    mesh.layers.set(BAKE_LAYER);
    return mesh;
  });
}
