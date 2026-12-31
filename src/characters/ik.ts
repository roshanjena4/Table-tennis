import { MathUtils, Quaternion, Vector3, type Object3D } from 'three';

const pq = new Quaternion();
const dq = new Quaternion();
const a = new Vector3();
const b = new Vector3();
const c = new Vector3();
const dir = new Vector3();
const bend = new Vector3();
const elbow = new Vector3();
const from = new Vector3();
const to = new Vector3();

/** Applies a world-space rotation to a bone, whatever its local axes are. */
export function rotateWorld(bone: Object3D, worldDelta: Quaternion): void {
  bone.parent?.getWorldQuaternion(pq);
  bone.quaternion.premultiply(pq).premultiply(worldDelta).premultiply(pq.invert());
  bone.updateWorldMatrix(false, true);
}

/** Blends a bone's world orientation towards a target. */
export function setWorldQuaternion(bone: Object3D, target: Quaternion, weight: number): void {
  bone.parent?.getWorldQuaternion(pq);
  bone.quaternion.slerp(pq.invert().multiply(target), weight);
  bone.updateWorldMatrix(false, true);
}

function aim(bone: Object3D, current: Vector3, wanted: Vector3, weight: number): void {
  dq.setFromUnitVectors(current.normalize(), wanted.normalize());
  if (weight < 1) dq.slerp(new Quaternion(), 1 - weight);
  rotateWorld(bone, dq);
}

/** Two-bone IK: root -> mid -> tip reaches for target, with mid bending towards hint direction. */
export function solveTwoBone(
  root: Object3D, mid: Object3D, tip: Object3D, target: Vector3, hint: Vector3, weight: number,
): void {
  if (weight <= 0.001) return;
  root.getWorldPosition(a);
  mid.getWorldPosition(b);
  tip.getWorldPosition(c);
  const upper = a.distanceTo(b);
  const lower = b.distanceTo(c);
  dir.copy(target).sub(a);
  const dist = MathUtils.clamp(dir.length(), Math.abs(upper - lower) + 0.01, (upper + lower) * 0.995);
  dir.normalize();
  const cos = MathUtils.clamp((upper * upper + dist * dist - lower * lower) / (2 * upper * dist), -1, 1);
  bend.copy(hint).addScaledVector(dir, -hint.dot(dir)).normalize();
  elbow.copy(a).addScaledVector(dir, cos * upper).addScaledVector(bend, Math.sqrt(1 - cos * cos) * upper);
  to.copy(a).addScaledVector(dir, dist);

  aim(root, from.copy(b).sub(a), bend.copy(elbow).sub(a), weight);
  mid.getWorldPosition(b);
  tip.getWorldPosition(c);
  aim(mid, from.copy(c).sub(b), bend.copy(to).sub(b), weight);
}
