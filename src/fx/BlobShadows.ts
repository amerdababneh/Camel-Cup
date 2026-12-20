/**
 * Low quality's stand-in for the live shadow map: a soft dark oval on the ground under each camel and car.
 * One instanced mesh, one draw call, no shadow pass.
 */
import { CanvasTexture, InstancedMesh, Matrix4, MeshBasicMaterial, PlaneGeometry, Quaternion, Vector3 } from 'three';

export interface BlobSpot {
  x: number;
  z: number;
  yaw: number;
  /** Width and length of the oval, metres. */
  w: number;
  l: number;
}

function blobTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.75)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new CanvasTexture(c);
}

export class BlobShadows {
  readonly mesh: InstancedMesh;
  private readonly m = new Matrix4();
  private readonly p = new Vector3();
  private readonly q = new Quaternion();
  private readonly s = new Vector3();
  private readonly up = new Vector3(0, 1, 0);

  constructor(private readonly max = 40) {
    const mat = new MeshBasicMaterial({
      color: '#000000',
      map: blobTexture(),
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    this.mesh = new InstancedMesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  update(spots: BlobSpot[]) {
    const n = Math.min(this.max, spots.length);
    for (let i = 0; i < n; i++) {
      const b = spots[i];
      this.q.setFromAxisAngle(this.up, b.yaw);
      this.mesh.setMatrixAt(i, this.m.compose(this.p.set(b.x, 0.05, b.z), this.q, this.s.set(b.w, 1, b.l)));
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
