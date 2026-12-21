import type { PerspectiveCamera } from 'three';

/** On the selection screen the camel cards fill the bottom: shift the view so the camel stands in the space above. */
export class MenuFraming {
  private shifted = false;

  constructor(private readonly camera: PerspectiveCamera) {}

  update(inMenu: boolean) {
    if (inMenu) {
      const sideways = innerWidth > innerHeight && innerHeight <= 520; // phones held sideways: cards take more of the height
      this.camera.setViewOffset(innerWidth, innerHeight, 0, innerHeight * (sideways ? 0.16 : innerWidth < 720 ? Math.min(0.2, 120 / innerHeight) : 0.12), innerWidth, innerHeight);
    } else if (this.shifted) {
      this.camera.clearViewOffset();
    }
    this.shifted = inMenu;
  }
}
