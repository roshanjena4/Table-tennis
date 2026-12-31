import { AnimationClip, Quaternion, QuaternionKeyframeTrack, Vector3, type Object3D } from 'three';
import { rotateWorld } from './ik';

/** Torso key in character space (radians). Character faces +z, so negative twist opens to the right. */
interface TorsoKey {
  t: number;
  twist: number;
  lean: number;
  side: number;
}

export type StrokeClip = 'ready' | 'forehand' | 'backhand' | 'serve';

const READY: Omit<TorsoKey, 't'> = { twist: -0.08, lean: 0.46, side: 0 };

const KEYS: Record<StrokeClip, TorsoKey[]> = {
  ready: [
    { t: 0, ...READY },
    { t: 0.7, twist: -0.05, lean: 0.49, side: 0.012 },
    { t: 1.4, ...READY },
  ],
  forehand: [
    { t: 0, ...READY },
    { t: 0.17, twist: -0.55, lean: 0.46, side: -0.1 },
    { t: 0.32, twist: 0.08, lean: 0.42, side: 0.02 },
    { t: 0.48, twist: 0.38, lean: 0.38, side: 0.05 },
    { t: 0.85, ...READY },
  ],
  backhand: [
    { t: 0, ...READY },
    { t: 0.17, twist: 0.36, lean: 0.44, side: 0.04 },
    { t: 0.32, twist: 0.05, lean: 0.38, side: 0 },
    { t: 0.48, twist: -0.22, lean: 0.33, side: -0.02 },
    { t: 0.8, ...READY },
  ],
  serve: [
    { t: 0, twist: -0.12, lean: 0.4, side: 0 },
    { t: 0.32, twist: -0.42, lean: 0.24, side: -0.06 },
    { t: 0.55, twist: 0.14, lean: 0.46, side: 0.02 },
    { t: 0.75, twist: 0.26, lean: 0.4, side: 0.03 },
    { t: 1.1, ...READY },
  ],
};

const UP = new Vector3(0, 1, 0);

/**
 * Authors a stroke clip on top of the character's own idle pose. Arms and legs are
 * finished by IK at runtime, so clips only carry body rotation and the finger grip.
 */
export function buildStrokeClip(
  name: StrokeClip, root: Object3D, bones: Map<string, Object3D>, basePose: Map<string, Quaternion>,
): AnimationClip {
  const keys = KEYS[name];
  const spine = ['Bip01_Spine', 'Bip01_Spine1', 'Bip01_Spine2'];
  const times = keys.map((k) => k.t);
  const values = new Map<string, number[]>([...spine, 'Bip01_Neck'].map((n) => [n, []]));
  const right = new Vector3(1, 0, 0);
  const forward = new Vector3(0, 0, 1);
  const q = new Quaternion();

  for (const k of keys) {
    basePose.forEach((quat, bone) => bones.get(bone)?.quaternion.copy(quat));
    root.updateMatrixWorld(true);
    for (const boneName of spine) {
      const bone = bones.get(boneName)!;
      rotateWorld(bone, q.setFromAxisAngle(right, k.lean / 3));
      rotateWorld(bone, q.setFromAxisAngle(forward, k.side / 3));
      rotateWorld(bone, q.setFromAxisAngle(UP, k.twist / 3));
    }
    // The head stays level and on the ball while the shoulders turn.
    const neck = bones.get('Bip01_Neck')!;
    rotateWorld(neck, q.setFromAxisAngle(UP, -k.twist * 0.8));
    rotateWorld(neck, q.setFromAxisAngle(right, -k.lean * 0.75));
    values.forEach((v, n) => v.push(...bones.get(n)!.quaternion.toArray()));
  }

  const tracks: QuaternionKeyframeTrack[] = [];
  basePose.forEach((quat, bone) => {
    const animated = values.get(bone);
    tracks.push(new QuaternionKeyframeTrack(`${bone}.quaternion`, animated ? times : [0], animated ?? quat.toArray()));
  });
  basePose.forEach((quat, bone) => bones.get(bone)?.quaternion.copy(quat));
  return new AnimationClip(name, keys[keys.length - 1]!.t, tracks);
}

const FLEX_AXIS = new Vector3(0, 0, 1);

/** Curls the right hand's fingers around the racket handle (Biped fingers flex about local +z). */
export function applyGrip(bones: Map<string, Object3D>): void {
  const q = new Quaternion();
  // Index finger rests along the blade; the others wrap the handle.
  const flex: Array<[string, number]> = [
    ['1', 0.25], ['11', 0.4], ['12', 0.2],
    ['2', 0.85], ['21', 1.05], ['22', 0.6],
    ['3', 0.95], ['31', 1.1], ['32', 0.6],
    ['4', 1.0], ['41', 1.1], ['42', 0.6],
    ['01', 0.3], ['02', 0.35],
  ];
  for (const [finger, angle] of flex) {
    bones.get(`Bip01_R_Finger${finger}`)?.quaternion.multiply(q.setFromAxisAngle(FLEX_AXIS, angle));
  }
}
