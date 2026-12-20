import { HalfFloatType, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Scene, Vector3, WebGLRenderer, WebGLRenderTarget } from 'three';

/**
 * Live TV picture on the big screen: a second camera tracks the action and renders into a small
 * HDR target every few frames (tone mapping happens once, with the main frame). The screen is
 * hidden while its own picture is drawn, and the sun's shadow map is reused, not re-rendered.
 */
export class ScreenFeed {
  readonly camera = new PerspectiveCamera(24, 16 / 9, 0.5, 4000);
  private readonly rt = new WebGLRenderTarget(512, 288, { type: HalfFloatType });
  private readonly look = new Vector3();
  private frame = 0;
  /** The idle picture, put back when the feed is switched off. */
  private readonly idle: { map: MeshBasicMaterial['map']; color: number };

  constructor(private readonly screen: Mesh<PlaneGeometry, MeshBasicMaterial>) {
    this.camera.layers.enable(1); // the static layer (objects whose shadows are baked)
    this.idle = { map: screen.material.map, color: screen.material.color.getHex() };
    screen.material.map = this.rt.texture;
    screen.material.color.setScalar(0.92);
    screen.material.needsUpdate = true;
  }

  /** `focus`: what the TV director follows (the leader during the race, the player's camel before it). */
  update(renderer: WebGLRenderer, scene: Scene, focus: Vector3, time: number, every = 3) {
    // keep the camera moving smoothly every frame, render only every few frames
    const side = 24 + Math.sin(time * 0.05) * 4;
    this.camera.position.set(focus.x + side, 6.5, focus.z + 18);
    this.look.lerp(focus, this.frame === 0 ? 1 : 0.25);
    this.camera.lookAt(this.look.x, 1.6, this.look.z + 3);
    if (this.frame++ % every !== 0) return;
    const auto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    this.screen.visible = false;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.rt);
    renderer.render(scene, this.camera);
    renderer.setRenderTarget(prev);
    this.screen.visible = true;
    renderer.shadowMap.autoUpdate = auto;
  }

  dispose() {
    const m = this.screen.material;
    m.map = this.idle.map;
    m.color.setHex(this.idle.color);
    m.needsUpdate = true;
    this.rt.dispose();
  }
}
