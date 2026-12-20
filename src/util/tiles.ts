import { BufferGeometry, Color, InstancedMesh, Material, Matrix4 } from 'three';

export interface TileItem {
  matrix: Matrix4;
  color?: Color;
}

/**
 * Instanced meshes split into square tiles of the ground (x/z), one InstancedMesh per tile.
 * A single InstancedMesh spread over a kilometre has one huge bounding sphere, so it is never
 * frustum-culled and every instance is drawn (and shadow-rendered) every frame. Tiles keep the
 * draw-call count low while letting three.js skip whatever is behind or beside the camera.
 */
export function tiledInstances(
  geometry: BufferGeometry,
  material: Material,
  items: TileItem[],
  tile = 120,
  shadows = false,
): InstancedMesh[] {
  const groups = new Map<string, TileItem[]>();
  for (const it of items) {
    const e = it.matrix.elements;
    const key = `${Math.floor(e[12] / tile)},${Math.floor(e[14] / tile)}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = []));
    g.push(it);
  }
  const out: InstancedMesh[] = [];
  for (const list of groups.values()) {
    const im = new InstancedMesh(geometry, material, list.length);
    list.forEach((it, i) => {
      im.setMatrixAt(i, it.matrix);
      if (it.color) im.setColorAt(i, it.color);
    });
    im.castShadow = shadows;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    out.push(im);
  }
  return out;
}
