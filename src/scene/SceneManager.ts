import {
  ACESFilmicToneMapping, Color, DirectionalLight, Fog, HemisphereLight, PCFShadowMap, PMREMGenerator, Scene,
  WebGLRenderer, type WebGLRenderTarget,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Arena } from './Arena';
import { CameraRig } from './CameraRig';
import { disposeTree } from './dispose';
import { createTable } from './Table';

export type Quality = 'low' | 'medium' | 'high';

const QUALITY: Record<Quality, { pixelRatio: number; shadow: number; crowd: number }> = {
  low: { pixelRatio: 1, shadow: 0, crowd: 0.35 },
  medium: { pixelRatio: 1.5, shadow: 1024, crowd: 0.75 },
  high: { pixelRatio: 2, shadow: 2048, crowd: 1 },
};

/** Owns renderer, lights and static scenery, and adapts resolution to the frame rate. */
export class SceneManager {
  readonly scene = new Scene();
  readonly renderer: WebGLRenderer;
  readonly rig = new CameraRig();
  readonly arena = new Arena();
  private readonly key = new DirectionalLight('#fff6e6', 2.5);
  private readonly env: WebGLRenderTarget;
  private quality: Quality = 'medium';
  /** Dynamic resolution multiplier, 0.55..1. */
  private scale = 1;
  private frameAvg = 1 / 60;
  private sinceChange = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.shadowMap.type = PCFShadowMap;

    const pmrem = new PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.env = pmrem.fromScene(room, 0.04);
    disposeTree(room);
    pmrem.dispose();
    this.scene.environment = this.env.texture;
    this.scene.environmentIntensity = 0.42;
    this.scene.background = new Color('#0c1016');
    this.scene.fog = new Fog('#0c1016', 11, 30);

    this.key.position.set(1.6, 7, 1.2);
    const cam = this.key.shadow.camera;
    cam.left = -3.4; cam.right = 3.4; cam.top = 4.2; cam.bottom = -4.2; cam.near = 2; cam.far = 11;
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.012;
    const fill = new DirectionalLight('#cfe0ff', 0.7);
    fill.position.set(-4, 5, 5);
    this.scene.add(this.key, fill, new HemisphereLight('#dfe9ff', '#4a2b2a', 0.75));
    this.scene.add(this.arena.group, createTable());
  }

  setQuality(q: Quality): void {
    this.quality = q;
    this.scale = 1;
    const cfg = QUALITY[q];
    this.key.castShadow = cfg.shadow > 0;
    this.renderer.shadowMap.enabled = cfg.shadow > 0;
    if (cfg.shadow > 0) {
      this.key.shadow.mapSize.set(cfg.shadow, cfg.shadow);
      this.key.shadow.map?.dispose();
      this.key.shadow.map = null;
    }
    this.arena.setCrowdDensity(cfg.crowd);
    this.resize();
  }

  resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, QUALITY[this.quality].pixelRatio) * this.scale);
    this.renderer.setSize(w, h, false);
    this.rig.resize(w / h);
  }

  render(dt: number): void {
    this.arena.update(dt);
    this.adapt(dt);
    this.renderer.render(this.scene, this.rig.camera);
  }

  /** Lowers the pixel ratio when frames are slow, raises it again when there is headroom. */
  private adapt(dt: number): void {
    if (dt > 0.2) return; // tab switch or loading hitch
    this.frameAvg += (dt - this.frameAvg) * 0.04;
    this.sinceChange += dt;
    if (this.sinceChange < 1.5) return;
    let next = this.scale;
    if (this.frameAvg > 1 / 45) next = Math.max(0.55, this.scale - 0.15);
    else if (this.frameAvg < 1 / 57) next = Math.min(1, this.scale + 0.1);
    this.sinceChange = 0;
    if (next === this.scale) return;
    this.scale = next;
    this.resize();
  }

  dispose(): void {
    this.rig.dispose();
    disposeTree(this.scene);
    this.env.dispose();
    this.key.dispose();
    this.renderer.dispose();
  }
}
