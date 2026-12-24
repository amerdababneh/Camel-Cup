import { Frustum, type Material, Matrix4, type Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, SRGBColorSpace, Vector3, WebGLRenderer, WebGLRenderTarget } from 'three';

/** Metres at which the big screen is too small for anyone to see what is on it. */
const TOO_FAR = 450;
const inView = new Frustum();
const toClip = new Matrix4();

/**
 * Live TV picture on the big screen: a second camera tracks the action and renders into a small target every
 * few frames, as long as the screen is in the shot. The screen is hidden while its own picture is drawn, and
 * the sun's shadow map is reused, not re-rendered.
 */
export class ScreenFeed {
  readonly camera = new PerspectiveCamera(24, 16 / 9, 0.5, 4000);
  private readonly rt = new WebGLRenderTarget(512, 288, { colorSpace: SRGBColorSpace });
  private readonly look = new Vector3();
  private readonly at = new Vector3();
  private frame = 0;
  /** The idle picture, put back when the feed is switched off. */
  private readonly idle: Material | Material[];
  private readonly live = new MeshBasicMaterial({ map: this.rt.texture, color: '#f5f5f5', toneMapped: false });

  constructor(private readonly screen: Mesh) {
    // finished like the main picture (graded, in the screen's own colours), so the same shaders draw both;
    // three.js does that for the pictures it makes for headsets
    (this.rt as WebGLRenderTarget & { isXRRenderTarget?: boolean }).isXRRenderTarget = true;
    this.live.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', 'diffuseColor.rgb *= sRGBTransferEOTF( texture2D( map, vMapUv ) ).rgb;');
    };
    this.camera.layers.enable(1); // the static layer (objects whose shadows are baked)
    this.idle = screen.material;
    screen.material = this.live;
  }

  /** `focus`: what the TV director follows (the leader during the race, the player's camel before it). `main`: the camera of the shot. */
  update(renderer: WebGLRenderer, scene: Scene, main: PerspectiveCamera, focus: Vector3, time: number, every = 3) {
    const { screen, camera } = this;
    inView.setFromProjectionMatrix(toClip.multiplyMatrices(main.projectionMatrix, main.matrixWorldInverse));
    if (screen.getWorldPosition(this.at).distanceTo(main.position) > TOO_FAR || !inView.intersectsObject(screen)) {
      this.frame = 0;
      return;
    }
    // keep the camera moving smoothly every frame, render only every few frames
    const side = 24 + Math.sin(time * 0.05) * 4;
    camera.position.set(focus.x + side, 6.5, focus.z + 18);
    this.look.lerp(focus, this.frame === 0 ? 1 : 0.25);
    camera.lookAt(this.look.x, 1.6, this.look.z + 3);
    if (this.frame++ % every !== 0) return;
    const auto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    screen.visible = false;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.rt);
    renderer.render(scene, camera);
    renderer.setRenderTarget(prev);
    screen.visible = true;
    renderer.shadowMap.autoUpdate = auto;
  }

  dispose() {
    this.screen.material = this.idle;
    this.live.dispose();
    this.rt.dispose();
  }
}
