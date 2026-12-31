import { Material, Mesh, Points, Texture, type Object3D } from 'three';

function disposeMaterial(m: Material): void {
  for (const v of Object.values(m)) if (v instanceof Texture) v.dispose();
  m.dispose();
}

/** Frees geometries, materials and textures of a whole subtree. */
export function disposeTree(root: Object3D): void {
  root.traverse((o) => {
    if (!(o instanceof Mesh || o instanceof Points)) return;
    o.geometry.dispose();
    const mats: Material[] = Array.isArray(o.material) ? o.material : [o.material];
    mats.forEach(disposeMaterial);
  });
  root.removeFromParent();
}
