import { Color, DirectionalLight, Fog, HemisphereLight, Mesh, MeshLambertMaterial, PlaneGeometry, Scene } from 'three';
import type { Showcase } from './Showcase';
import type { ContactShadows } from '../fx/ContactShadows';

/** Temporary stage for the real lineup while the race scene is still being assembled. */
export class LineupPreview {
  readonly scene = new Scene();
  private readonly floor = new Mesh(new PlaneGeometry(280, 280), new MeshLambertMaterial({ color: '#d9a66c' }));

  constructor(lineup: Showcase, contact: ContactShadows) {
    this.scene.background = new Color('#9cd4ff');
    this.scene.fog = new Fog('#ffe2ba', 15, 90);
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.set(0, 0.02, -210);
    const sun = new DirectionalLight('#fff3db', 2.3);
    sun.position.set(6, 9, -4);
    this.scene.add(this.floor, sun, new HemisphereLight('#fffafa', '#d89c66', 1.6), lineup.group, contact.mesh);
  }

  dispose() {
    this.scene.clear();
    this.floor.geometry.dispose();
    this.floor.material.dispose();
  }
}
