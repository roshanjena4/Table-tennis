import {
  BoxGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshStandardMaterial, RepeatWrapping, type Material,
} from 'three';
import { TABLE } from '../config';
import { canvasTexture, grainTexture } from './textures';

const TOP = 0.025;

/** Regulation table (2.74 x 1.525 x 0.76 m) with markings, net, posts and steel frame. */
export function createTable(): Group {
  const group = new Group();
  const add = (geo: BoxGeometry | CylinderGeometry, mat: Material | Material[], x: number, y: number, z: number): Mesh => {
    const m = new Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    group.add(m);
    return m;
  };

  const px = 1024 / TABLE.length;
  const surface = canvasTexture(Math.round(TABLE.width * px), 1024, (g, w, h) => {
    g.fillStyle = '#0b4192';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#f4f6f8';
    g.lineWidth = 0.02 * px * 2;
    g.strokeRect(0, 0, w, h);
    g.fillStyle = '#f4f6f8';
    g.fillRect(w / 2 - 0.0025 * px, 0, 0.005 * px, h);
  });
  const top = new MeshStandardMaterial({
    map: surface, roughness: 0.42, bumpMap: grainTexture(128, 128, 60, 10), bumpScale: 0.15,
  });
  const edge = new MeshStandardMaterial({ color: '#0b3a7d', roughness: 0.6 });
  const steel = new MeshStandardMaterial({ color: '#20252c', roughness: 0.42, metalness: 0.75 });
  const rubber = new MeshStandardMaterial({ color: '#111316', roughness: 0.9 });

  add(new BoxGeometry(TABLE.width, TOP, TABLE.length), [edge, edge, top, edge, edge, edge], 0, TABLE.height - TOP / 2, 0);

  // Apron and undercarriage
  const y = TABLE.height - TOP - 0.03;
  for (const s of [-1, 1]) {
    add(new BoxGeometry(0.03, 0.06, TABLE.length - 0.1), steel, s * (TABLE.halfWidth - 0.05), y, 0);
    add(new BoxGeometry(TABLE.width - 0.1, 0.06, 0.03), steel, 0, y, s * (TABLE.halfLength - 0.05));
    add(new BoxGeometry(TABLE.width - 0.1, 0.05, 0.03), steel, 0, y, s * 0.12);
    for (const x of [-1, 1]) {
      const legX = x * (TABLE.halfWidth - 0.16);
      const legZ = s * (TABLE.halfLength - 0.38);
      add(new BoxGeometry(0.05, TABLE.height - 0.1, 0.05), steel, legX, (TABLE.height - 0.1) / 2 + 0.05, legZ);
      const wheel = add(new CylinderGeometry(0.045, 0.045, 0.03, 20), rubber, legX, 0.045, legZ);
      wheel.rotation.z = Math.PI / 2;
    }
    add(new BoxGeometry(TABLE.width - 0.32, 0.035, 0.035), steel, 0, 0.2, s * (TABLE.halfLength - 0.38));
  }

  group.add(createNet(steel));
  return group;
}

function createNet(steel: Material): Group {
  const net = new Group();
  const halfW = TABLE.halfWidth + TABLE.netOverhang;
  const width = halfW * 2;
  const y = TABLE.height + TABLE.netHeight / 2;

  const mesh = canvasTexture(64, 64, (g) => {
    g.clearRect(0, 0, 64, 64);
    g.strokeStyle = '#0c1522';
    g.lineWidth = 7;
    for (const p of [0, 32, 64]) {
      g.beginPath();
      g.moveTo(p, 0); g.lineTo(p, 64);
      g.moveTo(0, p); g.lineTo(64, p);
      g.stroke();
    }
  });
  mesh.wrapS = mesh.wrapT = RepeatWrapping;
  mesh.repeat.set(width / 0.03, TABLE.netHeight / 0.03);
  const cloth = new Mesh(
    new BoxGeometry(width, TABLE.netHeight - 0.012, 0.002),
    new MeshStandardMaterial({ map: mesh, transparent: true, alphaTest: 0.08, side: DoubleSide, roughness: 0.9 }),
  );
  cloth.position.set(0, y - 0.006, 0);
  const tape = new Mesh(new BoxGeometry(width, 0.014, 0.007), new MeshStandardMaterial({ color: '#f7f7f4', roughness: 0.8 }));
  tape.position.set(0, TABLE.height + TABLE.netHeight - 0.007, 0);
  net.add(cloth, tape);

  for (const s of [-1, 1]) {
    const post = new Mesh(new CylinderGeometry(0.009, 0.009, TABLE.netHeight + 0.05, 16), steel);
    post.position.set(s * halfW, y - 0.02, 0);
    const arm = new Mesh(new BoxGeometry(TABLE.netOverhang + 0.05, 0.022, 0.04), steel);
    arm.position.set(s * (TABLE.halfWidth + TABLE.netOverhang / 2 - 0.02), TABLE.height - 0.035, 0);
    post.castShadow = arm.castShadow = true;
    net.add(post, arm);
  }
  tape.castShadow = true;
  return net;
}
