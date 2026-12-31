import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CircleGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Quaternion, SphereGeometry, Vector3, type Camera,
} from 'three';
import { BALL, TABLE } from '../config';
import { canvasTexture } from './textures';

const TRAIL = 22;

/** Ball mesh with visible spin, motion trail and a contact shadow for depth perception. */
export class BallView {
  readonly group = new Group();
  private readonly ball: Mesh;
  private readonly shadow: Mesh<CircleGeometry, MeshBasicMaterial>;
  private readonly trail: Mesh<BufferGeometry, MeshBasicMaterial>;
  private readonly points = Array.from({ length: TRAIL }, () => new Vector3());
  private readonly dq = new Quaternion();
  private readonly tmp = new Vector3();
  private readonly side = new Vector3();
  private readonly view = new Vector3();

  constructor() {
    const map = canvasTexture(256, 128, (g, w, h) => {
      g.fillStyle = '#fdfdf8';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#d9d9d2';
      g.fillRect(0, h / 2 - 1, w, 2);
      // Printed mark, so that spin can actually be seen.
      g.fillStyle = '#1f4f9e';
      for (const x of [w * 0.25, w * 0.75]) {
        g.beginPath(); g.arc(x, h * 0.36, 13, 0, 7); g.fill();
        g.fillRect(x - 24, h * 0.6, 48, 7);
      }
    });
    this.ball = new Mesh(
      new SphereGeometry(BALL.radius * 1.08, 28, 20),
      new MeshStandardMaterial({ map, roughness: 0.38, emissive: '#ffffff', emissiveIntensity: 0.16 }),
    );
    this.ball.castShadow = true;

    this.shadow = new Mesh(
      new CircleGeometry(1, 24).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ color: '#000814', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }),
    );

    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(TRAIL * 6), 3));
    const colors = new Float32Array(TRAIL * 6);
    for (let i = 0; i < TRAIL; i++) colors.fill((1 - i / (TRAIL - 1)) ** 2, i * 6, i * 6 + 6);
    geo.setAttribute('color', new BufferAttribute(colors, 3));
    const index: number[] = [];
    for (let i = 0; i < TRAIL - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    geo.setIndex(index);
    this.trail = new Mesh(geo, new MeshBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.32, blending: AdditiveBlending, depthWrite: false, side: DoubleSide,
    }));
    this.trail.frustumCulled = false;
    this.group.add(this.ball, this.shadow, this.trail);
  }

  /** Call when the ball is repositioned so the trail does not streak across the table. */
  resetTrail(pos: Vector3): void {
    this.points.forEach((p) => p.copy(pos));
  }

  update(pos: Vector3, omega: Vector3, speed: number, camera: Camera, dt: number): void {
    this.ball.position.copy(pos);
    const w = omega.length();
    if (w > 0.01) {
      // Real spin aliases at 60 fps, so it is shown at a readable rate.
      const shown = Math.min(w, 60 + w * 0.12);
      this.dq.setFromAxisAngle(this.tmp.copy(omega).divideScalar(w), shown * dt);
      this.ball.quaternion.premultiply(this.dq);
    }

    const overTable = Math.abs(pos.x) < TABLE.halfWidth && Math.abs(pos.z) < TABLE.halfLength && pos.y > TABLE.height;
    const ground = overTable ? TABLE.height : 0;
    const h = pos.y - ground;
    this.shadow.position.set(pos.x, ground + 0.002, pos.z);
    this.shadow.scale.setScalar(BALL.radius * (1.1 + h * 1.3));
    this.shadow.material.opacity = 0.6 / (1 + h * 2.6);

    // Time-based resampling keeps the trail length independent of the frame rate.
    const follow = Math.min(1, dt * 110);
    for (let i = TRAIL - 1; i > 0; i--) this.points[i]!.lerp(this.points[i - 1]!, follow);
    this.points[0]!.copy(pos);
    const attr = this.trail.geometry.getAttribute('position') as BufferAttribute;
    camera.getWorldPosition(this.view);
    for (let i = 0; i < TRAIL; i++) {
      const p = this.points[i]!;
      const q = this.points[Math.min(TRAIL - 1, i + 1)]!;
      const prev = this.points[Math.max(0, i - 1)]!;
      this.side.copy(prev).sub(q).cross(this.tmp.copy(this.view).sub(p));
      const len = this.side.length();
      const width = BALL.radius * 0.85 * (1 - i / TRAIL);
      this.side.multiplyScalar(len > 1e-7 ? width / len : 0);
      attr.setXYZ(i * 2, p.x + this.side.x, p.y + this.side.y, p.z + this.side.z);
      attr.setXYZ(i * 2 + 1, p.x - this.side.x, p.y - this.side.y, p.z - this.side.z);
    }
    attr.needsUpdate = true;
    this.trail.visible = speed > 1.5;
  }
}
