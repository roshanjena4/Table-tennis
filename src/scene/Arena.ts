import {
  BoxGeometry, BufferAttribute, CapsuleGeometry, Color, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PlaneGeometry, RepeatWrapping, SphereGeometry, type BufferGeometry, type IUniform,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { canvasTexture, grainTexture } from './textures';

const COURT = { halfX: 4.2, halfZ: 6.6 };
const ROWS = 7;
const SEAT_PITCH = 0.62;

/** Indoor hall: sprung wood floor, playing mat, barriers, stands, crowd and light rig. */
export class Arena {
  readonly group = new Group();
  private readonly time: IUniform<number> = { value: 0 };
  private readonly cheer: IUniform<number> = { value: 0.12 };
  private cheerTarget = 0.12;
  private readonly crowd: InstancedMesh[] = [];
  private crowdSize = 0;

  constructor() {
    this.buildFloor();
    this.buildBarriers();
    this.buildStands();
    this.buildShell();
  }

  /** @param amount 0 = quiet, 1 = on their feet. Decays back to a murmur. */
  excite(amount: number): void {
    this.cheer.value = Math.max(this.cheer.value, amount);
    this.cheerTarget = 0.12;
  }

  setCrowdDensity(fraction: number): void {
    for (const m of this.crowd) m.count = Math.floor(this.crowdSize * fraction);
  }

  update(dt: number): void {
    this.time.value += dt;
    this.cheer.value += (this.cheerTarget - this.cheer.value) * (1 - Math.exp(-0.8 * dt));
  }

  private buildFloor(): void {
    const planks = canvasTexture(1024, 1024, (g, w, h) => {
      const rows = 16;
      for (let i = 0; i < rows; i++) {
        let x = -((i * 137) % 300);
        while (x < w) {
          const len = 240 + ((x * 31 + i * 71) & 127);
          const l = 34 + ((x * 13 + i * 57) & 7);
          g.fillStyle = `hsl(28 34% ${l}%)`;
          g.fillRect(x, (i * h) / rows, len, h / rows);
          g.fillStyle = 'rgba(20,10,4,.35)';
          g.fillRect(x, (i * h) / rows, 1.5, h / rows);
          x += len;
        }
        g.fillStyle = 'rgba(20,10,4,.35)';
        g.fillRect(0, (i * h) / rows, w, 1.5);
      }
    });
    planks.wrapS = planks.wrapT = RepeatWrapping;
    planks.repeat.set(16, 16);
    const wood = new Mesh(new PlaneGeometry(46, 46).rotateX(-Math.PI / 2), new MeshStandardMaterial({ map: planks, roughness: 0.34 }));
    wood.position.y = -0.006;
    wood.receiveShadow = true;

    const mat = new Mesh(
      new PlaneGeometry(COURT.halfX * 2, COURT.halfZ * 2).rotateX(-Math.PI / 2),
      new MeshStandardMaterial({
        roughness: 0.72,
        map: canvasTexture(840, 1320, (g, w, h) => {
          g.fillStyle = '#641521';
          g.fillRect(0, 0, w, h);
          g.strokeStyle = 'rgba(255,240,235,.55)';
          g.lineWidth = 5;
          g.strokeRect(26, 26, w - 52, h - 52);
        }),
        bumpMap: grainTexture(256, 128, 110, 26), bumpScale: 0.5,
      }),
    );
    mat.receiveShadow = true;
    this.group.add(wood, mat);
  }

  private buildBarriers(): void {
    const panel = canvasTexture(512, 192, (g, w, h) => {
      g.fillStyle = '#10264a';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#f2b632';
      g.fillRect(0, h - 14, w, 14);
      g.fillStyle = '#eef2f7';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = '700 62px "Saira Condensed", "Arial Narrow", sans-serif';
      g.fillText('PING PONG 3D', w / 2, h / 2 - 6);
    });
    const face = new MeshStandardMaterial({ map: panel, roughness: 0.7 });
    const plain = new MeshStandardMaterial({ color: '#10264a', roughness: 0.7 });
    const frame = new MeshStandardMaterial({ color: '#0a1730', roughness: 0.7 });
    const geo = new BoxGeometry(1.86, 0.7, 0.05);
    const place = (x: number, z: number, ry: number, lettered: boolean): void => {
      const front = lettered ? face : plain;
      const m = new Mesh(geo, [frame, frame, frame, frame, front, front]);
      m.position.set(x, 0.35, z);
      m.rotation.y = ry;
      m.castShadow = m.receiveShadow = true;
      this.group.add(m);
    };
    for (let i = 0; i < 4; i++) {
      const x = (i - 1.5) * 1.9;
      place(x, -COURT.halfZ + 0.3, 0, i % 2 === 1);
      place(x, COURT.halfZ - 0.3, Math.PI, i % 2 === 0);
    }
    for (let i = 0; i < 6; i++) {
      const z = (i - 2.5) * 1.95;
      place(-COURT.halfX + 0.15, z, Math.PI / 2, i % 3 === 1);
      place(COURT.halfX - 0.15, z, -Math.PI / 2, i % 3 === 1);
    }
  }

  private buildStands(): void {
    const seats: Matrix4[] = [];
    const steps = new Group();
    const concrete = new MeshStandardMaterial({ color: '#1c2026', roughness: 0.92 });
    const stand = (cx: number, cz: number, ry: number, length: number): void => {
      const base = new Matrix4().makeRotationY(ry).setPosition(cx, 0, cz);
      for (let r = 0; r < ROWS; r++) {
        const y = 0.55 + r * 0.42;
        const step = new Mesh(new BoxGeometry(length, y, 0.86), concrete);
        step.position.set(0, y / 2, -r * 0.85).applyMatrix4(base);
        step.rotation.y = ry;
        step.receiveShadow = true;
        steps.add(step);
        const n = Math.floor(length / SEAT_PITCH);
        for (let i = 0; i < n; i++) {
          if (Math.abs(i - n / 2) < 1) continue; // aisle
          seats.push(new Matrix4().makeTranslation((i - (n - 1) / 2) * SEAT_PITCH, y, -r * 0.85).premultiply(base));
        }
      }
    };
    stand(0, -8.6, 0, 17);
    stand(-6.9, 0, Math.PI / 2, 15);
    stand(6.9, 0, -Math.PI / 2, 15);
    stand(0, 9.4, Math.PI, 17);
    this.group.add(steps);

    const seatGeo = mergeGeometries([
      new BoxGeometry(0.46, 0.05, 0.4).translate(0, 0.4, 0),
      new BoxGeometry(0.46, 0.42, 0.05).translate(0, 0.62, -0.2),
    ]);
    const seatMesh = new InstancedMesh(seatGeo, new MeshStandardMaterial({ color: '#12294f', roughness: 0.7, envMapIntensity: 0.5 }), seats.length);
    seats.forEach((m, i) => seatMesh.setMatrixAt(i, m));
    this.group.add(seatMesh);

    // Spectators: shuffled so that lowering the count thins the crowd evenly.
    const taken = seats.filter(() => Math.random() < 0.8);
    for (let i = taken.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [taken[i], taken[j]] = [taken[j]!, taken[i]!];
    }
    this.crowdSize = taken.length;
    const clothes = ['#5b626d', '#1f2c42', '#4a2229', '#6b604b', '#26382f', '#15171b', '#3d4858', '#573a26', '#77756f'];
    const skins = ['#8f6f5a', '#7c5840', '#573826', '#3a2519', '#957c6b'];
    const hairs = ['#0d0b09', '#1f150e', '#33241a', '#57482f', '#4b4b4b'];
    const body = mergeGeometries([
      new CapsuleGeometry(0.17, 0.3, 4, 10).scale(1.1, 1, 0.75).translate(0, 0.72, -0.04),
      new CapsuleGeometry(0.075, 0.3, 3, 8).rotateX(Math.PI / 2).translate(-0.1, 0.5, 0.14),
      new CapsuleGeometry(0.075, 0.3, 3, 8).rotateX(Math.PI / 2).translate(0.1, 0.5, 0.14),
      new CapsuleGeometry(0.05, 0.28, 3, 8).rotateX(0.5).translate(-0.23, 0.72, 0.05),
      new CapsuleGeometry(0.05, 0.28, 3, 8).rotateX(0.5).translate(0.23, 0.72, 0.05),
    ]);
    const head = new SphereGeometry(0.105, 14, 12).scale(0.9, 1.12, 1).translate(0, 1.16, 0);
    const hair = new SphereGeometry(0.113, 14, 8, 0, Math.PI * 2, 0, 1.75).scale(0.95, 1.1, 1.02).rotateX(-0.45).translate(0, 1.175, -0.012);
    this.addCrowdPart(body, taken, clothes);
    this.addCrowdPart(head, taken, skins);
    this.addCrowdPart(hair, taken, hairs);
  }

  private addCrowdPart(geo: BufferGeometry, places: Matrix4[], palette: string[]): void {
    const phase = new Float32Array(places.length);
    for (let i = 0; i < phase.length; i++) phase[i] = (i * 0.618) % 1;
    const material = new MeshStandardMaterial({ roughness: 0.9, envMapIntensity: 0.5 });
    material.onBeforeCompile = (s) => {
      s.uniforms.uTime = this.time;
      s.uniforms.uCheer = this.cheer;
      s.vertexShader = `uniform float uTime; uniform float uCheer;\n${s.vertexShader}`.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float ph = fract(sin(float(gl_InstanceID) * 12.9898) * 43758.5453);
        float hop = max(0.0, sin(uTime * (6.0 + ph * 3.0) + ph * 6.28));
        transformed.y += hop * uCheer * 0.16 * step(ph, 0.35 + uCheer);
        transformed.x += sin(uTime * (0.6 + ph) + ph * 20.0) * 0.025 * transformed.y;`,
      );
    };
    const mesh = new InstancedMesh(geo, material, places.length);
    const color = new Color();
    places.forEach((m, i) => {
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, color.set(palette[(i * 7 + (i >> 3)) % palette.length]!));
    });
    this.crowd.push(mesh);
    this.group.add(mesh);
  }

  private buildShell(): void {
    const wallMat = new MeshStandardMaterial({ color: '#1a212c', roughness: 0.95 });
    const wall = new PlaneGeometry(46, 11);
    for (let i = 0; i < 4; i++) {
      const m = new Mesh(wall, wallMat);
      m.rotation.y = (i * Math.PI) / 2;
      m.position.set(Math.sin(m.rotation.y) * -17, 5.5, Math.cos(m.rotation.y) * -17);
      this.group.add(m);
    }
    const ceiling = new Mesh(new PlaneGeometry(46, 46).rotateX(Math.PI / 2), new MeshStandardMaterial({ color: '#0e1218', roughness: 1 }));
    ceiling.position.y = 10;
    this.group.add(ceiling);

    const lamp = new PlaneGeometry(2.6, 0.55).rotateX(Math.PI / 2);
    const n = lamp.getAttribute('position').count;
    lamp.setAttribute('color', new BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    const glow = new MeshBasicMaterial({ color: new Color(3, 2.95, 2.8) });
    const truss = new MeshStandardMaterial({ color: '#3a414c', roughness: 0.5, metalness: 0.7 });
    for (const z of [-6, -2, 2, 6]) {
      const bar = new Mesh(new BoxGeometry(17, 0.14, 0.14), truss);
      bar.position.set(0, 7.5, z);
      this.group.add(bar);
      for (const x of [-5.4, -1.8, 1.8, 5.4]) {
        const l = new Mesh(lamp, glow);
        l.position.set(x, 7.3, z);
        this.group.add(l);
      }
    }
  }
}
