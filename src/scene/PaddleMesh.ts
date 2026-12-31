import { CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshStandardMaterial, Shape } from 'three';
import { PADDLE } from '../config';

/** Distance from blade centre to the middle of the handle, along local -y. */
export const GRIP_OFFSET = 0.112;

/**
 * Shakehand racket. Local axes: +y points from the handle to the tip,
 * -z is the forehand (red) face, +z the backhand (black) face.
 */
export function createPaddleMesh(): Group {
  const r = PADDLE.radius;
  const outline = (scale: number, shoulder: boolean): Shape => {
    const s = new Shape();
    const a = 0.32; // half opening at the handle, radians from -y
    s.absarc(0, 0, r * scale, -Math.PI / 2 + a, Math.PI * 1.5 - a, false);
    if (shoulder) {
      s.quadraticCurveTo(-0.014, -r * 1.02, -0.013, -r * 1.16);
      s.lineTo(0.013, -r * 1.16);
      s.quadraticCurveTo(0.014, -r * 1.02, Math.sin(a) * r * scale, -Math.cos(a) * r * scale);
    }
    return s;
  };
  const group = new Group();
  const wood = new MeshStandardMaterial({ color: '#c89a62', roughness: 0.55 });
  const slab = (shape: Shape, depth: number, z: number, mat: MeshStandardMaterial): void => {
    const m = new Mesh(new ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 40 }), mat);
    m.position.z = z;
    m.castShadow = true;
    group.add(m);
  };
  slab(outline(1, true), 0.006, -0.003, wood);
  slab(outline(0.985, false), 0.0035, -0.0065, new MeshStandardMaterial({ color: '#c2182b', roughness: 0.5 }));
  slab(outline(0.985, false), 0.0035, 0.003, new MeshStandardMaterial({ color: '#17181a', roughness: 0.5 }));

  const handle = new Mesh(
    new CylinderGeometry(0.0125, 0.0155, 0.1, 20),
    new MeshStandardMaterial({ color: '#23374f', roughness: 0.6 }),
  );
  handle.scale.z = 0.82;
  handle.position.y = -r - 0.05;
  handle.castShadow = true;
  group.add(handle);
  return group;
}
