import {
  AnimationMixer, Box3, Group, LoopOnce, LoopRepeat, MathUtils, Matrix4, Mesh, Quaternion, SkinnedMesh, Vector3,
  MeshBasicMaterial, type AnimationAction, type AnimationClip, type Material, type Object3D,
} from 'three';
import { TABLE, sideSign, type Side } from '../config';
import { createPaddleMesh, GRIP_OFFSET } from '../scene/PaddleMesh';
import { disposeTree } from '../scene/dispose';
import { applyGrip, buildStrokeClip, type StrokeClip } from './clips';
import { rotateWorld, setWorldQuaternion, solveTwoBone } from './ik';

export type Mood = 'idle' | 'play' | 'miss' | 'victory' | 'defeat';
type ClipName = 'idle' | 'miss' | 'victory' | 'defeat' | StrokeClip;

interface Foot {
  thigh: Object3D;
  calf: Object3D;
  foot: Object3D;
  /** -1 = left, 1 = right. */
  sign: 1 | -1;
  planted: Vector3;
  from: Vector3;
  progress: number;
}

export interface CharacterFrame {
  paddlePos: Vector3;
  paddleNormal: Vector3;
  ballPos: Vector3;
  /** Ball rests in this character's free hand. */
  holdsBall: boolean;
}

const UP = new Vector3(0, 1, 0);
const STEP_TIME = 0.17;
const CROUCH = 0.13;
/** Seconds of the mocap clips worth showing (source takes are 15-30 s long). */
const CLIP_START: Partial<Record<ClipName, number>> = { victory: 0.4, defeat: 1.2 };

/** An animated human: mocap for emotions, authored strokes, and IK that keeps hand, paddle and feet honest. */
export class Character {
  readonly root = new Group();
  readonly paddle = createPaddleMesh();
  private readonly mixer: AnimationMixer;
  private readonly actions = new Map<ClipName, AnimationAction>();
  private readonly bones = new Map<string, Object3D>();
  /** Pose as written by the mixer, before IK modifies it. */
  private readonly animated: Array<{ bone: Object3D; quat: Quaternion }> = [];
  private readonly feet: Foot[];
  private readonly s: 1 | -1;
  private active: ClipName = 'idle';
  private mood: Mood = 'idle';
  /** 1 = body follows the physics paddle, 0 = pure animation. */
  private control = 0;
  private stroke: 'forehand' | 'backhand' = 'forehand';
  private readonly footRest = { height: 0.09, quat: [new Quaternion(), new Quaternion()] };

  // Racket grip expressed in the hand bone's local frame.
  private readonly fingerAxis = new Vector3();
  private readonly palmAxis = new Vector3();
  private readonly paddleInHand = new Quaternion();
  private readonly leftFinger = new Vector3();
  private readonly leftPalm = new Vector3();
  private readonly paddleQuat = new Quaternion();
  private readonly freeHand = new Vector3();

  private readonly fade: { opacity: number; materials: Material[]; prepass: SkinnedMesh[] } = { opacity: 1, materials: [], prepass: [] };

  private readonly v1 = new Vector3();
  private readonly v2 = new Vector3();
  private readonly v3 = new Vector3();
  private readonly q1 = new Quaternion();
  private readonly q2 = new Quaternion();
  private readonly m1 = new Matrix4();

  constructor(readonly side: Side, private readonly model: Object3D, clips: AnimationClip[], height: number) {
    this.s = sideSign(side);
    this.root.add(model);
    model.updateMatrixWorld(true);
    const size = new Box3().setFromObject(model, true).getSize(this.v1);
    model.scale.multiplyScalar(height / size.y);
    model.traverse((o) => {
      this.bones.set(o.name, o);
      if (o instanceof Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
      // Animated bounds are not updated by three.js, so skip culling for skinned parts.
      if (o instanceof SkinnedMesh) o.frustumCulled = false;
    });
    this.root.updateMatrixWorld(true);
    this.measureHands();

    this.mixer = new AnimationMixer(model);
    const idle = clips.find((c) => c.name === 'idle');
    if (!idle) throw new Error('Character model has no idle clip');
    const base = this.captureBasePose(idle);
    const strokes = (['ready', 'forehand', 'backhand', 'serve'] as const)
      .map((n) => buildStrokeClip(n, this.root, this.bones, base));
    for (const clip of [...clips, ...strokes]) this.actions.set(clip.name as ClipName, this.mixer.clipAction(clip));
    base.forEach((quat, name) => this.animated.push({ bone: this.bone(name), quat: quat.clone() }));
    this.play('idle', 0);

    const foot = (sign: 1 | -1): Foot => {
      const p = sign === 1 ? 'Bip01_R_' : 'Bip01_L_';
      return {
        thigh: this.bone(`${p}Thigh`), calf: this.bone(`${p}Calf`), foot: this.bone(`${p}Foot`),
        sign, planted: new Vector3(), from: new Vector3(), progress: 1,
      };
    };
    this.feet = [foot(-1), foot(1)];
    this.footRest.height = this.bone('Bip01_L_Foot').getWorldPosition(this.v1).y;
    this.feet.forEach((f, i) => f.foot.getWorldQuaternion(this.footRest.quat[i]!));

    this.root.rotation.y = this.s === 1 ? Math.PI : 0;
    this.place(0, 1.95 * this.s);
  }

  private bone(name: string): Object3D {
    const b = this.bones.get(name);
    if (!b) throw new Error(`Bone ${name} not found`);
    return b;
  }

  /** Derives finger and palm directions from the bind pose instead of assuming bone axes. */
  private measureHands(): void {
    const axes = (p: 'R' | 'L', finger: Vector3, palm: Vector3): void => {
      const hand = this.bone(`Bip01_${p}_Hand`);
      const inv = new Matrix4().copy(hand.matrixWorld).invert();
      const local = (n: string): Vector3 => this.bone(n).getWorldPosition(new Vector3()).applyMatrix4(inv).normalize();
      finger.copy(local(`Bip01_${p}_Finger2`));
      // Knuckle line from little finger to index finger spans the palm together with the fingers.
      const at = (n: string): Vector3 => this.bone(n).getWorldPosition(new Vector3()).applyMatrix4(inv);
      const across = at(`Bip01_${p}_Finger1`).sub(at(`Bip01_${p}_Finger4`));
      if (p === 'R') palm.crossVectors(across, finger).normalize();
      else palm.crossVectors(finger, across).normalize();
    };
    axes('R', this.fingerAxis, this.palmAxis);
    axes('L', this.leftFinger, this.leftPalm);
    // Shakehand grip: the blade continues diagonally between fingers and thumb.
    const thumbSide = new Vector3().crossVectors(this.fingerAxis, this.palmAxis).normalize();
    const blade = this.fingerAxis.clone().multiplyScalar(0.72).addScaledVector(thumbSide, 0.69).normalize();
    this.quatFromFace(blade, this.palmAxis, this.paddleInHand);
  }

  /** Prepares a depth-only copy so the faded body shows as one surface, without inner faces. */
  private setUpFade(): void {
    const skins: SkinnedMesh[] = [];
    this.model.traverse((o) => { if (o instanceof SkinnedMesh) skins.push(o); });
    const depthOnly = new MeshBasicMaterial({ colorWrite: false });
    for (const mesh of skins) {
      this.fade.materials.push(...(Array.isArray(mesh.material) ? mesh.material : [mesh.material]));
      const pre = mesh.clone();
      pre.material = depthOnly;
      pre.castShadow = pre.receiveShadow = false;
      pre.visible = false;
      pre.renderOrder = 1;
      mesh.renderOrder = 2;
      mesh.parent?.add(pre);
      this.fade.prepass.push(pre);
    }
  }

  /** Makes the body translucent while it would hide a point from the camera. */
  updateFade(camera: Vector3, points: Vector3[], dt: number): void {
    if (this.fade.materials.length === 0) this.setUpFade();
    const body = this.root.position;
    const hidden = this.mood === 'play' && points.some((p) => {
      const k = (body.z - camera.z) / (p.z - camera.z || 1e-6);
      if (k <= 0 || k >= 1) return false;
      const x = camera.x + (p.x - camera.x) * k;
      const y = camera.y + (p.y - camera.y) * k;
      return Math.abs(x - body.x) < 0.33 && y < 1.75;
    });
    const f = this.fade;
    f.opacity = MathUtils.damp(f.opacity, hidden ? 0.36 : 1, hidden ? 14 : 5, dt);
    if (!hidden && f.opacity > 0.985) f.opacity = 1;
    const faded = f.opacity < 1;
    for (const m of f.materials) {
      if (m.transparent !== faded) {
        m.transparent = faded;
        m.needsUpdate = true;
      }
      m.opacity = f.opacity;
    }
    for (const p of f.prepass) p.visible = faded;
  }

  /** Orientation whose local +y is `head` and local -z is `face`. */
  private quatFromFace(head: Vector3, face: Vector3, out: Quaternion): Quaternion {
    const z = this.v2.copy(face).negate();
    const x = this.v3.crossVectors(head, z).normalize();
    return out.setFromRotationMatrix(this.m1.makeBasis(x, head, z));
  }

  private captureBasePose(idle: AnimationClip): Map<string, Quaternion> {
    const action = this.mixer.clipAction(idle);
    action.play();
    this.mixer.update(0);
    applyGrip(this.bones);
    const pose = new Map<string, Quaternion>();
    for (const t of idle.tracks) {
      const [name, prop] = t.name.split('.');
      const b = name ? this.bones.get(name) : undefined;
      if (name && b && prop === 'quaternion') pose.set(name, b.quaternion.clone());
    }
    action.stop();
    return pose;
  }

  setMood(mood: Mood): void {
    if (mood === this.mood) return;
    this.mood = mood;
    this.play(mood === 'play' ? 'ready' : mood, 0.35);
  }

  /** Starts a stroke animation. `offset` skips the backswing for reactive player hits. */
  swing(stroke: 'forehand' | 'backhand' | 'serve', offset = 0): void {
    if (this.mood !== 'play') return;
    if (stroke !== 'serve') this.stroke = stroke;
    this.play(stroke, 0.08, offset);
  }

  /** Chooses which side of the body the paddle is carried on. */
  prefer(stroke: 'forehand' | 'backhand'): void {
    this.stroke = stroke;
  }

  /** Paddle position relative to the body, positive towards the racket arm. */
  lateral(x: number): number {
    return (x - this.root.position.x) * this.s;
  }

  private play(name: ClipName, fade: number, offset = 0): void {
    const next = this.actions.get(name);
    if (!next) return;
    const prev = this.actions.get(this.active);
    const once = name === 'forehand' || name === 'backhand' || name === 'serve';
    next.reset().setLoop(once ? LoopOnce : LoopRepeat, Infinity);
    next.clampWhenFinished = once;
    next.time = offset + (CLIP_START[name] ?? 0);
    next.setEffectiveWeight(1).play();
    if (prev && prev !== next) next.crossFadeFrom(prev, Math.max(fade, 0.001), false);
    this.active = name;
  }

  place(x: number, z: number): void {
    this.root.position.set(x, 0, z);
    this.root.updateMatrixWorld(true);
    for (const f of this.feet) {
      f.planted.copy(this.footHome(f, this.v1));
      f.progress = 1;
    }
  }

  private footHome(f: Foot, out: Vector3): Vector3 {
    // Local +x is the character's left. The racket-side foot sits slightly further back.
    out.set(-f.sign * 0.2, 0, f.sign === 1 ? -0.06 : 0.08);
    return out.applyQuaternion(this.root.quaternion).add(this.root.position);
  }

  update(dt: number, frame: CharacterFrame): void {
    const wanted = this.mood === 'play' ? 1 : 0;
    this.control = MathUtils.damp(this.control, wanted, 7, dt);
    if (Math.abs(this.control - wanted) < 0.004) this.control = wanted;

    const current = this.actions.get(this.active);
    if (current && !current.isRunning() && current.loop === LoopOnce) this.play('ready', 0.2);

    if (this.control > 0) this.moveBody(frame.paddlePos, dt);
    this.model.position.y = -CROUCH * this.control;
    // The mixer skips tracks whose value did not change, so last frame's IK must be undone first.
    for (const a of this.animated) a.bone.quaternion.copy(a.quat);
    this.mixer.update(dt);
    for (const a of this.animated) a.quat.copy(a.bone.quaternion);
    this.root.updateMatrixWorld(true);

    if (this.control > 0) {
      this.reach(frame, dt);
      this.stepFeet(dt);
      this.poseFreeArm(frame, dt);
    }
    this.lookAt(frame.ballPos);
    this.attachPaddle(frame);
  }

  /** The body follows the paddle, keeping it on the forehand or backhand side. */
  private moveBody(paddle: Vector3, dt: number): void {
    const offset = this.stroke === 'forehand' ? 0.4 : -0.33;
    const x = paddle.x - this.s * offset;
    const z = Math.max(TABLE.halfLength + 0.34, Math.abs(paddle.z) + 0.36) * this.s;
    const p = this.root.position;
    const maxStep = 3.4 * dt;
    p.x += MathUtils.clamp((x - p.x) * (1 - Math.exp(-9 * dt)), -maxStep, maxStep);
    p.z += MathUtils.clamp((z - p.z) * (1 - Math.exp(-6 * dt)), -maxStep, maxStep);
  }

  private reach(frame: CharacterFrame, dt: number): void {
    const w = this.control;
    const n = this.v1.copy(frame.paddleNormal);
    // Blade direction: out to the side for forehands, across and up for backhands.
    const lift = MathUtils.clamp((frame.paddlePos.y - 0.85) * 1.6, -0.5, 0.75);
    const head = new Vector3(this.stroke === 'forehand' ? this.s : -this.s * 0.8, this.stroke === 'forehand' ? lift : 0.35 + lift * 0.5, 0);
    head.addScaledVector(n, -head.dot(n)).normalize();
    const face = n.clone();
    if (this.stroke === 'backhand') face.negate();
    this.quatFromFace(head, face, this.q1);
    this.paddleQuat.slerp(this.q1, 1 - Math.exp(-15 * dt));

    const handQuat = this.q2.copy(this.paddleQuat).multiply(this.q1.copy(this.paddleInHand).invert()).clone();
    const wrist = this.wristFor(frame.paddlePos, handQuat);

    const upper = this.bone('Bip01_R_UpperArm');
    const fore = this.bone('Bip01_R_Forearm');
    const hand = this.bone('Bip01_R_Hand');
    const spine = this.bone('Bip01_Spine');
    const arm = upper.getWorldPosition(new Vector3()).distanceTo(fore.getWorldPosition(this.v2)) +
      this.v2.distanceTo(hand.getWorldPosition(this.v3));
    // Lean the torso when the ball is further away than the arm can reach.
    for (let i = 0; i < 3; i++) {
      const shoulder = upper.getWorldPosition(new Vector3());
      const lack = shoulder.distanceTo(wrist) - arm * 0.96;
      if (lack <= 0) break;
      const pivot = spine.getWorldPosition(this.v2);
      const axis = shoulder.clone().sub(pivot).cross(wrist.clone().sub(shoulder)).normalize();
      rotateWorld(spine, this.q1.setFromAxisAngle(axis, Math.min(0.38, lack * 1.7) * w));
    }

    const right = this.v2.set(this.s, 0, 0);
    const hint = this.stroke === 'forehand'
      ? new Vector3(0, -0.8, this.s * 0.55).addScaledVector(right, 0.35)
      : new Vector3(0, -0.45, -this.s * 0.1).addScaledVector(right, 0.8);
    solveTwoBone(upper, fore, hand, wrist, hint, w);
    setWorldQuaternion(hand, handQuat, w);
  }

  private wristFor(paddlePos: Vector3, handQuat: Quaternion): Vector3 {
    const grip = new Vector3(0, -GRIP_OFFSET, 0).applyQuaternion(this.paddleQuat).add(paddlePos);
    return grip.sub(this.gripInHand(new Vector3()).applyQuaternion(handQuat));
  }

  private gripInHand(out: Vector3): Vector3 {
    return out.copy(this.fingerAxis).multiplyScalar(0.075).addScaledVector(this.palmAxis, 0.022);
  }

  private stepFeet(dt: number): void {
    const [l, r] = this.feet as [Foot, Foot];
    for (const f of this.feet) {
      const home = this.footHome(f, this.v1).clone();
      const otherMoving = (f === l ? r : l).progress < 1;
      const error = Math.hypot(home.x - f.planted.x, home.z - f.planted.z);
      if (f.progress >= 1 && error > 0.09 && (!otherMoving || error > 0.32)) {
        f.from.copy(f.planted);
        f.progress = 0;
      }
      const target = f.planted.clone();
      if (f.progress < 1) {
        f.progress = Math.min(1, f.progress + dt / STEP_TIME);
        const k = MathUtils.smoothstep(f.progress, 0, 1);
        target.lerpVectors(f.from, home, k);
        target.y = Math.sin(k * Math.PI) * 0.045;
        if (f.progress >= 1) f.planted.copy(home).setY(0);
      }
      target.y += this.footRest.height;
      const knee = new Vector3(-f.sign * 0.28, 0.1, 1).applyQuaternion(this.root.quaternion);
      solveTwoBone(f.thigh, f.calf, f.foot, target, knee, this.control);
      const rest = this.q1.copy(this.footRest.quat[f === l ? 0 : 1]!).premultiply(this.root.quaternion);
      setWorldQuaternion(f.foot, rest, this.control);
    }
  }

  private poseFreeArm(frame: CharacterFrame, dt: number): void {
    const hand = this.bone('Bip01_L_Hand');
    const target = this.v1;
    if (frame.holdsBall) {
      target.copy(frame.ballPos).setY(frame.ballPos.y - 0.045);
      target.z += this.s * 0.085;
    } else {
      target.set(0.3, 1.0, 0.36).applyQuaternion(this.root.quaternion).add(this.root.position);
    }
    if (this.freeHand.distanceToSquared(target) > 1) this.freeHand.copy(target);
    this.freeHand.lerp(target, 1 - Math.exp(-(frame.holdsBall ? 18 : 6) * dt));
    const hint = new Vector3(0.4, -0.85, -0.35).applyQuaternion(this.root.quaternion);
    const upper = this.bone('Bip01_L_UpperArm');
    solveTwoBone(upper, this.bone('Bip01_L_Forearm'), hand, this.freeHand, hint, this.control);
    if (frame.holdsBall) {
      // Open palm facing up, fingers pointing at the opponent, as the service rule asks.
      const want = new Matrix4().makeBasis(
        new Vector3(0, 0, -this.s), UP, new Vector3().crossVectors(new Vector3(0, 0, -this.s), UP));
      const have = new Matrix4().makeBasis(
        this.leftFinger, this.leftPalm, new Vector3().crossVectors(this.leftFinger, this.leftPalm));
      setWorldQuaternion(hand, this.q1.setFromRotationMatrix(want.multiply(have.invert())), this.control);
    }
  }

  /** Limited head turn towards the ball. */
  private lookAt(ball: Vector3): void {
    if (this.control < 0.05) return;
    const head = this.bone('Bip01_Head');
    const pos = head.getWorldPosition(this.v1);
    const to = this.v2.copy(ball).sub(pos).applyQuaternion(this.q1.copy(this.root.quaternion).invert());
    const yaw = MathUtils.clamp(Math.atan2(to.x, Math.max(0.3, to.z)), -0.7, 0.7);
    const pitch = MathUtils.clamp(Math.atan2(-to.y, Math.hypot(to.x, to.z)), -0.25, 0.5) - 0.1;
    rotateWorld(head, this.q1.setFromAxisAngle(UP, yaw * 0.6 * this.control));
    this.v3.set(1, 0, 0).applyQuaternion(this.root.quaternion);
    rotateWorld(head, this.q1.setFromAxisAngle(this.v3, pitch * 0.6 * this.control));
  }

  /** Under control the paddle is the physics paddle; otherwise it hangs in the animated hand. */
  private attachPaddle(frame: CharacterFrame): void {
    const hand = this.bone('Bip01_R_Hand');
    hand.getWorldQuaternion(this.q1);
    const inHand = this.q2.copy(this.q1).multiply(this.paddleInHand);
    const pos = this.gripInHand(this.v1).applyQuaternion(this.q1).add(hand.getWorldPosition(this.v2));
    pos.add(this.v3.set(0, GRIP_OFFSET, 0).applyQuaternion(inHand));
    this.paddle.position.lerpVectors(pos, frame.paddlePos, this.control);
    this.paddle.quaternion.slerpQuaternions(inHand, this.paddleQuat, this.control);
    if (this.control === 0) this.paddleQuat.copy(inHand);
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
    disposeTree(this.root);
    disposeTree(this.paddle);
  }
}
