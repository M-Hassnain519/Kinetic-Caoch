import * as THREE from 'three';
import type { HumanRig } from './humanRig';
import type { ExerciseProps } from './exerciseProps';
import { getExercise3DSpec } from '../../data/exercise3dRegistry';

/**
 * Anatomically articulated kinematic animation solvers for all 44 exercises
 * in Kinetic Coach's EXERCISE_LIBRARY.
 *
 * Coordinate reminders (from humanRig.ts):
 * - Athlete stands on y = 0 facing +Z; Left = +X, Right = -X.
 * - Limb rest axis is -Y:
 *     rotation.x = -theta swings limb FORWARD (+Z)
 *     rotation.x = +theta swings limb BACKWARD (-Z)
 *     left  arm/leg rotation.z = +theta abducts OUT (+X)
 *     right arm/leg rotation.z = -theta abducts OUT (-X)
 * - Torso/lumbar rest axis is +Y:
 *     rotation.x = +theta leans torso FORWARD (+Z)
 * - Root orientations:
 *     Prone push-up/plank: root.rotation.x = +Math.PI/2 (head at +Z, face down -Y)
 *     Supine bridge/dead-bug: root.rotation.x = -Math.PI/2 (head at -Z, face up +Y)
 *     Side-lying/side-plank: root.rotation.z = +Math.PI/2 (head at -X, left side UP)
 */

export interface PoseFeedback {
  phaseLabel: string;
  highlightIntensity: number;
  bandStretch: number;
}

const smooth = (t: number) => {
  const c = THREE.MathUtils.clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
};

/** Symmetric rep wave: 0 -> 1 -> 0 over phase01 in [0, 1) */
const repWave = (p: number) => 0.5 - 0.5 * Math.cos(p * Math.PI * 2);

/** Breathing micro-motion so isometric holds feel alive and grounded */
const breathWave = (p: number) => Math.sin(p * Math.PI * 2);

const _tmpBox = new THREE.Box3();
const HANGING_PROP_SET = new Set(['pullup_bar', 'pullup_band', 'pullup_step']);

/**
 * Zero-allocation exact vertex ground clamp.
 * Computes the lowest visible world-space vertex Y across the rig and shifts
 * root.position.y upward only if any body part drops below supportY.
 */
function groundRigToSupport(rig: HumanRig, supportY: number): void {
  rig.root.updateMatrixWorld(true);
  let minY = Infinity;

  rig.root.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh || !obj.visible) return;
    const mesh = obj as THREE.Mesh;
    const geom = mesh.geometry;
    if (!geom.boundingBox) geom.computeBoundingBox();
    const bb = geom.boundingBox;
    if (!bb) return;

    // Fast AABB reject: only inspect exact vertices if the AABB can dip below current minY / supportY
    _tmpBox.copy(bb).applyMatrix4(mesh.matrixWorld);
    const threshold = minY < supportY ? minY : supportY;
    if (_tmpBox.min.y >= threshold) return;

    const pos = geom.getAttribute('position');
    if (!pos) return;
    const e = mesh.matrixWorld.elements;
    const m1 = e[1];
    const m5 = e[5];
    const m9 = e[9];
    const m13 = e[13];
    const arr = pos.array;
    const itemSize = pos.itemSize;
    for (let i = 0; i < arr.length; i += itemSize) {
      const y = m1 * arr[i] + m5 * arr[i + 1] + m9 * arr[i + 2] + m13;
      if (y < minY) minY = y;
    }
  });

  if (Number.isFinite(minY) && minY < supportY) {
    rig.root.position.y += supportY - minY;
    rig.root.updateMatrixWorld(true);
  }
}

/** Push-up helper: true elbow flexion/extension & body plank geometry */
function posePushupBase(
  rig: HumanRig,
  tDown: number,
  options: {
    variant: 'strict' | 'wide' | 'diamond' | 'knee' | 'incline' | 'decline' | 'pike' | 'wall' | 'scapular';
    scapularGlide?: number;
  },
) {
  const { leftArm, rightArm, leftLeg, rightLeg, pelvis, lumbar, neck, head, root } = rig;
  const v = options.variant;

  // Hand horizontal flare & elbow tuck differ distinctly per push-up variant
  const armAbduct =
    v === 'wide' ? 0.52 : v === 'diamond' ? -0.18 : v === 'pike' ? 0.14 : 0.22;
  const shoulderOut =
    v === 'wide' ? 0.92 : v === 'diamond' ? 0.16 : 0.44;
  const wristFlare = v === 'diamond' ? -0.35 : v === 'wide' ? 0.15 : 0;

  if (v === 'wall') {
    // Upright standing athlete leaning forward toward wall at z = +0.62
    const lean = THREE.MathUtils.lerp(0.28, 0.56, tDown);
    root.position.set(0, 0, -0.32);
    pelvis.position.set(0, rig.dims.pelvisHeight - 0.015, 0);
    pelvis.rotation.set(lean, 0, 0);
    // Keep feet planted flat behind torso
    leftLeg.hip.rotation.set(-lean * 0.25, 0, 0.06);
    rightLeg.hip.rotation.set(-lean * 0.25, 0, -0.06);
    leftLeg.foot.ankle.rotation.set(-lean * 0.72, 0, 0);
    rightLeg.foot.ankle.rotation.set(-lean * 0.72, 0, 0);
    neck.rotation.set(-0.22, 0, 0);

    // Hands reach forward to wall; elbows flex smoothly
    const elbowBend = THREE.MathUtils.lerp(0.18, 1.48, tDown);
    const shPitch = THREE.MathUtils.lerp(-1.42, -0.78, tDown);
    for (const [arm, sign] of [
      [leftArm, 1],
      [rightArm, -1],
    ] as const) {
      arm.shoulder.rotation.set(shPitch, 0, sign * THREE.MathUtils.lerp(0.08, 0.34, tDown));
      arm.elbow.rotation.set(-elbowBend, 0, 0);
      arm.wrist.rotation.set(-0.75, 0, 0);
    }
    return;
  }

  if (v === 'incline') {
    // Hands elevated on bench at z = +0.52, height = 0.48
    root.rotation.set(1.06, 0, 0);
    root.position.set(0, THREE.MathUtils.lerp(0.42, 0.28, tDown), -0.34);
    pelvis.position.set(0, 0.38, 0);
    const elbowBend = THREE.MathUtils.lerp(0.16, 1.45, tDown);
    const shPitch = THREE.MathUtils.lerp(-1.05, -0.25, tDown);
    for (const [arm, sign] of [
      [leftArm, 1],
      [rightArm, -1],
    ] as const) {
      arm.shoulder.rotation.set(shPitch, 0, sign * THREE.MathUtils.lerp(0.08, 0.36, tDown));
      arm.elbow.rotation.set(-elbowBend, 0, 0);
      arm.wrist.rotation.set(-1.05, 0, 0);
    }
    leftLeg.hip.rotation.set(0.02, 0, 0.05);
    rightLeg.hip.rotation.set(0.02, 0, -0.05);
    leftLeg.foot.ankle.rotation.set(-0.92, 0, 0);
    rightLeg.foot.ankle.rotation.set(-0.92, 0, 0);
    neck.rotation.set(-0.55, 0, 0);
    return;
  }

  if (v === 'pike') {
    // Inverted V-shape: hips high, hands grounded, head dips smoothly between hands
    root.position.set(0, 0, 0);
    pelvis.position.set(0, THREE.MathUtils.lerp(0.96, 0.86, tDown), -0.05);
    pelvis.rotation.set(2.35, 0, 0); // Torso pitched down steeply toward floor
    neck.rotation.set(0.4, 0, 0);
    head.rotation.set(0.25, 0, 0);
    // Legs straight descending back from high hips to grounded feet
    leftLeg.hip.rotation.set(-1.72, 0, 0.08);
    rightLeg.hip.rotation.set(-1.72, 0, -0.08);
    leftLeg.knee.rotation.set(0.06, 0, 0);
    rightLeg.knee.rotation.set(0.06, 0, 0);
    leftLeg.foot.ankle.rotation.set(-0.45, 0, 0);
    rightLeg.foot.ankle.rotation.set(-0.45, 0, 0);

    const elbowBend = THREE.MathUtils.lerp(0.14, 1.52, tDown);
    const shPitch = THREE.MathUtils.lerp(-2.55, -1.95, tDown);
    for (const [arm, sign] of [
      [leftArm, 1],
      [rightArm, -1],
    ] as const) {
      arm.shoulder.rotation.set(shPitch, 0, sign * THREE.MathUtils.lerp(0.12, armAbduct + 0.25, tDown));
      arm.elbow.rotation.set(-elbowBend, 0, 0);
      arm.wrist.rotation.set(-0.9, 0, 0);
    }
    return;
  }

  // Prone floor push-ups (strict / wide / diamond / knee / decline / scapular)
  const isDecline = v === 'decline';
  const isKnee = v === 'knee';
  const isScap = v === 'scapular';

  // Height of body keeps hands AND toes planted cleanly on top of the mat (zero clipping!)
  const highY = isDecline ? 0.62 : isKnee ? 0.48 : 0.49;
  const lowY = isDecline ? 0.34 : isKnee ? 0.25 : 0.28;
  const chestDrop = isScap ? (options.scapularGlide ?? 0) * 0.045 : tDown;
  const bodyY = isScap ? highY - chestDrop : THREE.MathUtils.lerp(highY, lowY, tDown);

  root.rotation.set(Math.PI / 2, 0, 0);
  root.position.set(0, bodyY, 0.05);
  pelvis.position.set(0, 0, 0);

  // Pitch body slightly (head higher than feet) so BOTH hands and toes anchor flush on the mat!
  const bodyTilt = isDecline ? 0.08 : isKnee ? -0.14 : -0.18;
  const repTilt = isScap ? 0 : tDown * 0.14;
  pelvis.rotation.set(bodyTilt + repTilt, 0, 0);
  lumbar.rotation.set(0, 0, 0);
  neck.rotation.set(-0.78, 0, 0); // Neutral gaze slightly ahead of hands

  if (isKnee) {
    leftLeg.hip.rotation.set(0.06, 0, 0.08);
    rightLeg.hip.rotation.set(0.06, 0, -0.08);
    leftLeg.knee.rotation.set(1.22, 0, 0);
    rightLeg.knee.rotation.set(1.22, 0, 0);
  } else {
    leftLeg.hip.rotation.set(0.02, 0, 0.06);
    rightLeg.hip.rotation.set(0.02, 0, -0.06);
    leftLeg.knee.rotation.set(0.04, 0, 0);
    rightLeg.knee.rotation.set(0.04, 0, 0);
    // Toes tucked firmly against mat/step
    leftLeg.foot.ankle.rotation.set(-0.98, 0, 0);
    rightLeg.foot.ankle.rotation.set(-0.98, 0, 0);
    leftLeg.foot.forefootPivot.rotation.set(-0.72, 0, 0);
    rightLeg.foot.forefootPivot.rotation.set(-0.72, 0, 0);
  }

  if (isScap) {
    // CRITICAL BIOMECHANICS: Elbows locked STRAIGHT (~0.04 rad), ONLY scapular plates glide!
    // g = +1 -> retraction (shoulder blades pull TOGETHER toward spine, chest drops slightly)
    // g = -1 -> protraction (shoulder blades push APART wrapping ribs, upper back rounds slightly)
    const g = options.scapularGlide ?? 0; // -1 (protracted) to +1 (retracted)
    rig.thoracic.rotation.set(-g * 0.04, 0, 0);
    for (const [arm, sign] of [
      [leftArm, 1],
      [rightArm, -1],
    ] as const) {
      arm.scapula.position.set(
        sign * (rig.dims.shoulderHalfWidth - g * 0.032),
        0.365,
        -0.005 - g * 0.038,
      );
      arm.scapulaPlate.position.set(
        -sign * (0.105 - g * 0.036),
        -0.035,
        -0.094 - g * 0.012,
      );
      arm.shoulder.rotation.set(-1.52, 0, sign * 0.04);
      arm.elbow.rotation.set(-0.04, 0, 0); // LOCKED straight!
      arm.wrist.rotation.set(-1.45, 0, 0);
    }
    return;
  }

  // Standard bent-elbow push-up press mechanics
  const elbowBend = THREE.MathUtils.lerp(0.14, 1.62, tDown);
  const shPitch = THREE.MathUtils.lerp(-1.48, -0.45, tDown);
  for (const [arm, sign] of [
    [leftArm, 1],
    [rightArm, -1],
  ] as const) {
    arm.shoulder.rotation.set(
      shPitch,
      sign * THREE.MathUtils.lerp(0, shoulderOut * 0.3, tDown),
      sign * THREE.MathUtils.lerp(armAbduct * 0.35, armAbduct + shoulderOut * 0.38, tDown),
    );
    arm.elbow.rotation.set(-elbowBend, 0, 0);
    arm.wrist.rotation.set(-1.28, sign * wristFlare, 0);
  }
}

/** Vertical hanging / pull-up helper */
function posePullupHang(
  rig: HumanRig,
  tPull: number,
  options: {
    underhand?: boolean;
    bandAssist?: boolean;
    scapularOnly?: boolean;
    scapDepress?: number;
  } = {},
) {
  const { root, pelvis, lumbar, thoracic, neck, head, leftArm, rightArm, leftLeg, rightLeg } = rig;
  const barY = 2.12;
  const gripWidth = options.underhand ? 0.24 : 0.36;

  // Height of hands stay locked near barY while torso rises cleanly toward bar
  const verticalLift = options.scapularOnly
    ? (options.scapDepress ?? 0) * 0.068
    : tPull * 0.44;
  const basePelvisY = barY - 1.0 - 0.05; // Straight-arm hang pelvis height

  root.position.set(0, basePelvisY + verticalLift - rig.dims.pelvisHeight, 0);
  pelvis.position.set(0, rig.dims.pelvisHeight, 0);

  // Subtle backward chest lean at top so chin genuinely clears bar cleanly
  const leanBack = options.scapularOnly ? 0 : tPull * -0.18;
  lumbar.rotation.set(leanBack * 0.5, 0, 0);
  thoracic.rotation.set(leanBack * 0.5, 0, 0);
  neck.rotation.set(options.scapularOnly ? -0.15 : -0.22, 0, 0);
  head.rotation.set(0.05, 0, 0);

  // Slight hollow-body legs crossed softly at bottom
  leftLeg.hip.rotation.set(0.05, 0, 0.04);
  rightLeg.hip.rotation.set(0.05, 0, -0.04);
  leftLeg.knee.rotation.set(options.bandAssist ? 0.04 : 0.38, 0, 0);
  rightLeg.knee.rotation.set(options.bandAssist ? 0.38 : 0.44, 0, 0);
  leftLeg.foot.ankle.rotation.set(0.35, 0, 0);
  rightLeg.foot.ankle.rotation.set(0.35, 0, 0);

  if (options.scapularOnly) {
    // CRITICAL BIOMECHANICS: Straight elbows (~0.04 rad), visible scapular elevation/depression!
    const d = options.scapDepress ?? 0; // 0 = passive shrug up, 1 = active depressed down
    for (const [arm, sign] of [
      [leftArm, 1],
      [rightArm, -1],
    ] as const) {
      arm.scapula.position.set(
        sign * (rig.dims.shoulderHalfWidth - d * 0.014),
        0.39 - d * 0.055,
        -0.005,
      );
      arm.scapulaPlate.position.set(
        -sign * (0.095 - d * 0.028),
        -0.02 - d * 0.045,
        -0.105,
      );
      arm.shoulder.rotation.set(-Math.PI + 0.08, 0, sign * 0.22);
      arm.elbow.rotation.set(-0.04, 0, 0);
      arm.wrist.rotation.set(0.25, 0, 0);
    }
    return;
  }

  // True pulling arm flexion: elbows drive down and forward as body ascends
  const elbowBend = THREE.MathUtils.lerp(0.08, 1.88, tPull);
  const shPitch = THREE.MathUtils.lerp(-Math.PI + 0.05, -1.78, tPull);
  const shAbduct = THREE.MathUtils.lerp(gripWidth * 0.58, options.underhand ? 0.24 : 0.72, tPull);
  for (const [arm, sign] of [
    [leftArm, 1],
    [rightArm, -1],
  ] as const) {
    arm.scapula.position.set(
      sign * (rig.dims.shoulderHalfWidth - tPull * 0.015),
      0.38 - tPull * 0.045,
      -0.005,
    );
    arm.shoulder.rotation.set(shPitch, options.underhand ? sign * -0.15 : 0, sign * shAbduct);
    arm.elbow.rotation.set(-elbowBend, 0, 0);
    arm.wrist.rotation.set(0.35, options.underhand ? Math.PI : 0, 0);
  }
}

/**
 * Apply the exact biomechanical pose for `exerciseId` at normalized cycle phase `phase01` ∈ [0, 1).
 */
export function applyExercisePose(
  rig: HumanRig,
  props: ExerciseProps,
  exerciseId: string,
  phase01: number,
): PoseFeedback {
  const p = ((phase01 % 1) + 1) % 1;
  const spec = getExercise3DSpec(exerciseId);
  const wave = repWave(p);
  const breath = breathWave(p);

  rig.resetPose();
  let phaseLabel = 'Controlled Rep';
  let highlightIntensity = wave;
  let bandStretch = wave;

  const { root, pelvis, lumbar, thoracic, neck, head, leftArm, rightArm, leftLeg, rightLeg } = rig;

  switch (exerciseId) {
    // ── 1. PUSH-UPS (11) ─────────────────────────────────────────
    case 'wall-pushup':
      posePushupBase(rig, wave, { variant: 'wall' });
      phaseLabel = wave > 0.5 ? 'Lower toward wall' : 'Press smoothly back';
      break;
    case 'incline-pushup':
      posePushupBase(rig, wave, { variant: 'incline' });
      phaseLabel = wave > 0.5 ? 'Lower chest to bench' : 'Press to straight arms';
      break;
    case 'knee-pushup':
      posePushupBase(rig, wave, { variant: 'knee' });
      phaseLabel = wave > 0.5 ? 'Lower with straight spine' : 'Press tall';
      break;
    case 'eccentric-pushup': {
      // Slow 4s eccentric lower (0 -> 0.72), quick knee reset (0.72 -> 1.0)
      const tDown = p < 0.72 ? smooth(p / 0.72) : 1 - smooth((p - 0.72) / 0.28);
      posePushupBase(rig, tDown, { variant: p < 0.72 ? 'strict' : 'knee' });
      phaseLabel = p < 0.72 ? 'Slow 4s controlled lower' : 'Reset to top plank';
      highlightIntensity = tDown;
      break;
    }
    case 'scapular-pushup': {
      // Pure scapular protraction (-1) ↔ retraction (+1), elbows stay straight
      const g = Math.sin(p * Math.PI * 2);
      posePushupBase(rig, 0, { variant: 'scapular', scapularGlide: g });
      phaseLabel = g > 0.2 ? 'Retract blades together' : g < -0.2 ? 'Protract blades apart' : 'Neutral shoulder set';
      highlightIntensity = Math.abs(g);
      break;
    }
    case 'strict-pushup':
      posePushupBase(rig, wave, { variant: 'strict' });
      phaseLabel = wave > 0.5 ? 'Lower chest (~45° elbows)' : 'Drive tall through palms';
      break;
    case 'wide-pushup':
      posePushupBase(rig, wave, { variant: 'wide' });
      phaseLabel = wave > 0.5 ? 'Wide chest lower' : 'Steady wide press';
      break;
    case 'pause-pushup': {
      // 0..0.3 lower, 0.3..0.68 solid 2s hover pause, 0.68..1.0 press up
      let tDown = 0;
      if (p < 0.3) tDown = smooth(p / 0.3);
      else if (p < 0.68) tDown = 1;
      else tDown = 1 - smooth((p - 0.68) / 0.32);
      posePushupBase(rig, tDown, { variant: 'strict' });
      phaseLabel = p >= 0.3 && p < 0.68 ? 'Hold 2s above floor' : p < 0.3 ? 'Lower cleanly' : 'Press straight up';
      highlightIntensity = tDown;
      break;
    }
    case 'diamond-pushup':
      posePushupBase(rig, wave, { variant: 'diamond' });
      phaseLabel = wave > 0.5 ? 'Tuck elbows & lower' : 'Strong tricep press';
      break;
    case 'pike-pushup':
      posePushupBase(rig, wave, { variant: 'pike' });
      phaseLabel = wave > 0.5 ? 'Dip head forward' : 'Press hips high';
      break;
    case 'decline-pushup':
      posePushupBase(rig, wave, { variant: 'decline' });
      phaseLabel = wave > 0.5 ? 'Lower with braced core' : 'Press evenly';
      break;

    // ── 2. PULL-UPS & ROWS (9) ──────────────────────────────────
    case 'doorway-towel-row': {
      const lean = THREE.MathUtils.lerp(-0.46, -0.14, wave);
      root.position.set(0, 0, THREE.MathUtils.lerp(0.18, 0.34, wave));
      pelvis.position.set(0, rig.dims.pelvisHeight - 0.03, 0);
      pelvis.rotation.set(lean, 0, 0);
      leftLeg.hip.rotation.set(-lean * 0.25, 0, 0.06);
      rightLeg.hip.rotation.set(-lean * 0.25, 0, -0.06);
      leftLeg.foot.ankle.rotation.set(-lean * 0.72, 0, 0);
      rightLeg.foot.ankle.rotation.set(-lean * 0.72, 0, 0);
      const elbowBend = THREE.MathUtils.lerp(0.12, 1.48, wave);
      for (const [arm, sign] of [
        [leftArm, 1],
        [rightArm, -1],
      ] as const) {
        arm.shoulder.rotation.set(THREE.MathUtils.lerp(-1.35, -0.35, wave), 0, sign * 0.14);
        arm.elbow.rotation.set(-elbowBend, 0, 0);
      }
      bandStretch = 1 - wave;
      phaseLabel = wave > 0.5 ? 'Pull chest & squeeze back' : 'Extend arms smoothly';
      break;
    }
    case 'dead-hang':
      posePullupHang(rig, 0.0 + breath * 0.02);
      thoracic.rotation.x += breath * 0.02;
      phaseLabel = breath > 0 ? 'Breathe in · calm hang' : 'Breathe out · firm grip';
      highlightIntensity = 0.4 + 0.25 * (breath * 0.5 + 0.5);
      break;
    case 'scapular-pullup':
      posePullupHang(rig, 0, { scapularOnly: true, scapDepress: wave });
      phaseLabel = wave > 0.5 ? 'Depress shoulder blades' : 'Relax to straight hang';
      break;
    case 'inverted-row': {
      // Athlete hangs directly underneath low bar (z=0, y=0.92), heels planted ahead (+Z), chest pulls up to bar
      root.rotation.set(-Math.PI / 2, 0, 0);
      const bodyY = THREE.MathUtils.lerp(0.32, 0.54, wave);
      root.position.set(0, bodyY, 1.06);
      pelvis.rotation.set(THREE.MathUtils.lerp(0.24, 0.08, wave), 0, 0);
      neck.rotation.set(0.18, 0, 0);
      const elbowBend = THREE.MathUtils.lerp(0.12, 1.56, wave);
      for (const [arm, sign] of [
        [leftArm, 1],
        [rightArm, -1],
      ] as const) {
        arm.shoulder.rotation.set(THREE.MathUtils.lerp(-1.55, -0.58, wave), 0, sign * 0.28);
        arm.elbow.rotation.set(-elbowBend, 0, 0);
      }
      phaseLabel = wave > 0.5 ? 'Pull chest to low bar' : 'Lower with straight body';
      break;
    }
    case 'band-assisted-pullup':
      posePullupHang(rig, wave, { bandAssist: true });
      bandStretch = wave;
      phaseLabel = wave > 0.5 ? 'Smooth assisted pull' : 'Controlled full lower';
      break;
    case 'top-hold-pullup':
      posePullupHang(rig, 0.96 + breath * 0.03);
      phaseLabel = 'Hold chin calmly above bar';
      highlightIntensity = 0.72 + breath * 0.15;
      break;
    case 'negative-pullup': {
      // Start chin over bar (1), slow 4s lower to hang (0)
      const tPull = p < 0.76 ? 1 - smooth(p / 0.76) : smooth((p - 0.76) / 0.24);
      posePullupHang(rig, tPull);
      phaseLabel = p < 0.76 ? 'Slow 4s controlled lower' : 'Step & reset above bar';
      highlightIntensity = 1 - tPull * 0.5;
      break;
    }
    case 'chin-up':
      posePullupHang(rig, wave, { underhand: true });
      phaseLabel = wave > 0.5 ? 'Drive elbows down' : 'Lower to straight arms';
      break;
    case 'strict-pullup':
      posePullupHang(rig, wave);
      phaseLabel = wave > 0.5 ? 'Pull chest toward bar' : 'Controlled straight hang';
      break;

    // ── 3. LOWER BODY & BALANCE (10) ────────────────────────────
    case 'bodyweight-squat':
    case 'squat-pulse': {
      const depth = exerciseId === 'squat-pulse' ? 0.68 + wave * 0.28 : wave;
      const hipY = THREE.MathUtils.lerp(rig.dims.pelvisHeight, 0.48, depth);
      pelvis.position.set(0, hipY, -depth * 0.16);
      lumbar.rotation.set(depth * 0.42, 0, 0);
      thoracic.rotation.set(depth * 0.18, 0, 0);
      neck.rotation.set(-depth * 0.28, 0, 0);
      for (const [leg, sign] of [
        [leftLeg, 1],
        [rightLeg, -1],
      ] as const) {
        leg.hip.rotation.set(-depth * 1.62, 0, sign * (0.14 + depth * 0.08));
        leg.knee.rotation.set(depth * 1.82, 0, 0);
        leg.foot.ankle.rotation.set(-depth * 0.36, 0, 0);
      }
      // Arms reach smoothly forward for counterbalance
      for (const [arm, sign] of [
        [leftArm, 1],
        [rightArm, -1],
      ] as const) {
        arm.shoulder.rotation.set(-depth * 1.48, 0, sign * 0.08);
        arm.elbow.rotation.set(-0.22, 0, 0);
      }
      phaseLabel =
        exerciseId === 'squat-pulse'
          ? 'Controlled bottom pulse'
          : wave > 0.5
            ? 'Sit hips back · heels flat'
            : 'Drive up to tall stand';
      highlightIntensity = depth;
      break;
    }
    case 'reverse-lunge': {
      const legSwap = p < 0.5 ? 1 : -1;
      const localW = repWave((p % 0.5) * 2);
      const front = legSwap === 1 ? leftLeg : rightLeg;
      const back = legSwap === 1 ? rightLeg : leftLeg;
      pelvis.position.set(0, THREE.MathUtils.lerp(rig.dims.pelvisHeight, 0.62, localW), -localW * 0.06);
      lumbar.rotation.set(localW * 0.16, 0, 0);
      front.hip.rotation.set(-localW * 1.48, 0, legSwap * 0.05);
      front.knee.rotation.set(localW * 1.52, 0, 0);
      front.foot.ankle.rotation.set(-localW * 0.08, 0, 0);
      back.hip.rotation.set(localW * 0.34, 0, -legSwap * 0.05);
      back.knee.rotation.set(localW * 1.38, 0, 0);
      back.foot.ankle.rotation.set(-localW * 0.6, 0, 0);
      leftArm.shoulder.rotation.set(legSwap * localW * 0.4, 0, 0.1);
      rightArm.shoulder.rotation.set(-legSwap * localW * 0.4, 0, -0.1);
      leftArm.elbow.rotation.set(-0.7, 0, 0);
      rightArm.elbow.rotation.set(-0.7, 0, 0);
      phaseLabel = localW > 0.5 ? 'Lower back knee softly' : 'Drive through front heel';
      highlightIntensity = localW;
      break;
    }
    case 'split-squat': {
      pelvis.position.set(0, THREE.MathUtils.lerp(0.84, 0.58, wave), 0);
      lumbar.rotation.set(0.1 + wave * 0.1, 0, 0);
      leftLeg.hip.rotation.set(-0.55 - wave * 0.92, 0, 0.06);
      leftLeg.knee.rotation.set(0.55 + wave * 0.98, 0, 0);
      rightLeg.hip.rotation.set(0.32 + wave * 0.05, 0, -0.06);
      rightLeg.knee.rotation.set(0.35 + wave * 1.08, 0, 0);
      rightLeg.foot.ankle.rotation.set(-0.48, 0, 0);
      leftArm.shoulder.rotation.set(-0.45, 0, 0.16);
      rightArm.shoulder.rotation.set(-0.45, 0, -0.16);
      leftArm.elbow.rotation.set(-0.9, 0, 0);
      rightArm.elbow.rotation.set(-0.9, 0, 0);
      phaseLabel = wave > 0.5 ? 'Straight vertical drop' : 'Drive tall through front leg';
      break;
    }
    case 'glute-bridge':
    case 'glute-bridge-march':
    case 'single-leg-glute-bridge': {
      const isMarch = exerciseId === 'glute-bridge-march';
      const isSingle = exerciseId === 'single-leg-glute-bridge';
      const lift = isMarch ? 0.94 : wave;
      root.rotation.set(-Math.PI / 2, 0, 0);
      root.position.set(0, 0.12, -0.1);
      pelvis.position.set(0, rig.dims.pelvisHeight, -lift * 0.22);
      lumbar.rotation.set(-lift * 0.34, 0, 0);
      // Knees bent with feet flat on floor
      for (const [leg, sign] of [
        [leftLeg, 1],
        [rightLeg, -1],
      ] as const) {
        leg.hip.rotation.set(-0.92 + lift * 0.42, 0, sign * 0.08);
        leg.knee.rotation.set(1.58 - lift * 0.16, 0, 0);
        leg.foot.ankle.rotation.set(-0.62, 0, 0);
      }
      if (isMarch) {
        const swap = p < 0.5 ? leftLeg : rightLeg;
        const mW = repWave((p % 0.5) * 2);
        swap.hip.rotation.x -= mW * 0.72;
        swap.knee.rotation.x += mW * 0.12;
        phaseLabel = 'Level hips · alternate knee lift';
      } else if (isSingle) {
        rightLeg.hip.rotation.set(-0.92 + lift * 0.42 - 0.55, 0, -0.08);
        rightLeg.knee.rotation.set(0.18, 0, 0);
        phaseLabel = wave > 0.5 ? 'Drive single-leg bridge' : 'Lower hips with control';
      } else {
        phaseLabel = wave > 0.5 ? 'Squeeze glutes · straight line' : 'Lower slowly to mat';
      }
      leftArm.shoulder.rotation.set(0.08, 0, 0.26);
      rightArm.shoulder.rotation.set(0.08, 0, -0.26);
      break;
    }
    case 'wall-sit': {
      // Back flat against wall_back at z = -0.44
      root.position.set(0, 0, -0.34);
      pelvis.position.set(0, 0.52, 0);
      lumbar.rotation.set(-0.02 + breath * 0.01, 0, 0);
      for (const [leg, sign] of [
        [leftLeg, 1],
        [rightLeg, -1],
      ] as const) {
        leg.hip.rotation.set(-1.54, 0, sign * 0.09);
        leg.knee.rotation.set(1.54, 0, 0);
      }
      leftArm.shoulder.rotation.set(-0.35, 0, 0.14);
      rightArm.shoulder.rotation.set(-0.35, 0, -0.14);
      leftArm.elbow.rotation.set(-0.7, 0, 0);
      rightArm.elbow.rotation.set(-0.7, 0, 0);
      phaseLabel = 'Back flat on wall · steady hold';
      highlightIntensity = 0.65 + breath * 0.18;
      break;
    }
    case 'calf-raise': {
      // Rise smoothly onto forefoot pivot (toes flat, heels lift cleanly!)
      const rise = p < 0.28 ? smooth(p / 0.28) : p < 0.5 ? 1 : 1 - smooth((p - 0.5) / 0.5);
      pelvis.position.set(0, rig.dims.pelvisHeight + rise * 0.085, 0);
      for (const leg of [leftLeg, rightLeg]) {
        leg.foot.ankle.rotation.set(rise * 0.66, 0, 0);
        leg.foot.forefootPivot.rotation.set(-rise * 0.66, 0, 0);
      }
      leftArm.shoulder.rotation.set(-0.1, 0, 0.14);
      rightArm.shoulder.rotation.set(-0.1, 0, -0.14);
      phaseLabel = p < 0.28 ? 'Rise tall through big toe' : p < 0.5 ? 'Pause 1s high' : 'Slow 3s heel lower';
      highlightIntensity = rise;
      break;
    }
    case 'standing-march': {
      const swap = p < 0.5 ? 1 : -1;
      const mW = repWave((p % 0.5) * 2);
      const liftLeg = swap === 1 ? leftLeg : rightLeg;
      liftLeg.hip.rotation.set(-mW * 1.52, 0, swap * 0.05);
      liftLeg.knee.rotation.set(mW * 1.58, 0, 0);
      liftLeg.foot.ankle.rotation.set(-mW * 0.18, 0, 0);
      leftArm.shoulder.rotation.set(swap * mW * 0.45, 0, 0.1);
      rightArm.shoulder.rotation.set(-swap * mW * 0.45, 0, -0.1);
      leftArm.elbow.rotation.set(-0.65, 0, 0);
      rightArm.elbow.rotation.set(-0.65, 0, 0);
      phaseLabel = mW > 0.5 ? 'Tall balance · pause knee high' : 'Switch legs cleanly';
      highlightIntensity = mW;
      break;
    }

    // ── 4. CORE STRENGTH (6) ────────────────────────────────────
    case 'forearm-plank': {
      root.rotation.set(Math.PI / 2, 0, 0);
      root.position.set(0, 0.30 + breath * 0.006, 0.05);
      pelvis.position.set(0, 0, 0);
      pelvis.rotation.set(-0.2, 0, 0);
      neck.rotation.set(-0.78, 0, 0);
      for (const [arm, sign] of [
        [leftArm, 1],
        [rightArm, -1],
      ] as const) {
        arm.shoulder.rotation.set(-1.54, 0, sign * 0.04);
        arm.elbow.rotation.set(-1.52, 0, 0);
      }
      leftLeg.foot.ankle.rotation.set(-0.98, 0, 0);
      rightLeg.foot.ankle.rotation.set(-0.98, 0, 0);
      phaseLabel = 'Neutral straight line · calm breath';
      highlightIntensity = 0.65 + breath * 0.16;
      break;
    }
    case 'dead-bug': {
      const swap = p < 0.5 ? 1 : -1;
      const mW = repWave((p % 0.5) * 2);
      root.rotation.set(-Math.PI / 2, 0, 0);
      root.position.set(0, 0.12, -0.15);
      // Base tabletop limbs
      leftLeg.hip.rotation.set(-1.52, 0, 0.08);
      leftLeg.knee.rotation.set(1.52, 0, 0);
      rightLeg.hip.rotation.set(-1.52, 0, -0.08);
      rightLeg.knee.rotation.set(1.52, 0, 0);
      leftArm.shoulder.rotation.set(-1.55, 0, 0.08);
      rightArm.shoulder.rotation.set(-1.55, 0, -0.08);
      // Opposite arm & leg extend smoothly
      if (swap === 1) {
        leftArm.shoulder.rotation.x -= mW * 1.32;
        rightLeg.hip.rotation.x += mW * 1.24;
        rightLeg.knee.rotation.x -= mW * 1.32;
      } else {
        rightArm.shoulder.rotation.x -= mW * 1.32;
        leftLeg.hip.rotation.x += mW * 1.24;
        leftLeg.knee.rotation.x -= mW * 1.32;
      }
      phaseLabel = 'Reach opposite arm & leg long';
      highlightIntensity = mW;
      break;
    }
    case 'bird-dog': {
      const swap = p < 0.5 ? 1 : -1;
      const mW = repWave((p % 0.5) * 2);
      root.rotation.set(Math.PI / 2, 0, 0);
      root.position.set(0, 0.49, 0.04);
      neck.rotation.set(-0.7, 0, 0);
      leftLeg.hip.rotation.set(0.05, 0, 0.08);
      leftLeg.knee.rotation.set(1.52, 0, 0);
      rightLeg.hip.rotation.set(0.05, 0, -0.08);
      rightLeg.knee.rotation.set(1.52, 0, 0);
      leftArm.shoulder.rotation.set(-1.55, 0, 0.06);
      rightArm.shoulder.rotation.set(-1.55, 0, -0.06);
      if (swap === 1) {
        leftArm.shoulder.rotation.x -= mW * 1.5;
        rightLeg.hip.rotation.x += mW * 1.48;
        rightLeg.knee.rotation.x -= mW * 1.46;
      } else {
        rightArm.shoulder.rotation.x -= mW * 1.5;
        leftLeg.hip.rotation.x += mW * 1.48;
        leftLeg.knee.rotation.x -= mW * 1.46;
      }
      phaseLabel = 'Hips level · extend opposite limbs';
      highlightIntensity = mW;
      break;
    }
    case 'superman-hold': {
      const lift = 0.25 + 0.75 * wave;
      root.rotation.set(Math.PI / 2, 0, 0);
      root.position.set(0, 0.12, 0.05);
      lumbar.rotation.set(-lift * 0.22, 0, 0);
      thoracic.rotation.set(-lift * 0.14, 0, 0);
      neck.rotation.set(-0.4, 0, 0);
      for (const [arm, sign] of [
        [leftArm, 1],
        [rightArm, -1],
      ] as const) {
        arm.shoulder.rotation.set(-3.0 - lift * 0.2, 0, sign * 0.18);
      }
      leftLeg.hip.rotation.set(lift * 0.26, 0, 0.08);
      rightLeg.hip.rotation.set(lift * 0.26, 0, -0.08);
      phaseLabel = wave > 0.5 ? 'Gentle chest & thigh lift' : 'Settle calmly toward mat';
      highlightIntensity = lift;
      break;
    }
    case 'side-plank': {
      root.rotation.set(0, 0, Math.PI / 2);
      root.position.set(0.35, 0.36 + breath * 0.01, 0);
      pelvis.position.set(0, 0, 0);
      // Bottom (right) arm plants elbow under shoulder
      rightArm.shoulder.rotation.set(0, 0, -1.5);
      rightArm.elbow.rotation.set(-1.55, 0, 0);
      leftArm.shoulder.rotation.set(0, 0, 1.55); // Top arm extended straight skyward
      leftLeg.hip.rotation.set(0, 0, 0.02);
      rightLeg.hip.rotation.set(0, 0, -0.02);
      phaseLabel = 'Straight lateral line · hips lifted';
      highlightIntensity = 0.65 + breath * 0.16;
      break;
    }
    case 'bear-crawl-hold': {
      root.rotation.set(Math.PI / 2, 0, 0);
      root.position.set(0, 0.45 + wave * 0.035, 0.05);
      neck.rotation.set(-0.7, 0, 0);
      for (const [arm, sign] of [
        [leftArm, 1],
        [rightArm, -1],
      ] as const) {
        arm.shoulder.rotation.set(-1.54, 0, sign * 0.05);
      }
      for (const [leg, sign] of [
        [leftLeg, 1],
        [rightLeg, -1],
      ] as const) {
        leg.hip.rotation.set(-0.08, 0, sign * 0.07);
        leg.knee.rotation.set(1.36 + wave * 0.08, 0, 0);
        leg.foot.ankle.rotation.set(-0.92, 0, 0);
      }
      phaseLabel = 'Hover knees 3cm · flat braced back';
      highlightIntensity = 0.55 + wave * 0.3;
      break;
    }

    // ── 5. FUNCTIONAL SUPPORT & MOBILITY (8) ────────────────────
    case 'side-lying-clamshell': {
      root.rotation.set(0, 0, Math.PI / 2);
      root.position.set(0.32, 0.16, -0.05);
      pelvis.position.set(0, 0, 0);
      // Right (bottom) leg bent resting flat; Left (top) knee opens smoothly while heels touch
      rightLeg.hip.rotation.set(-0.85, 0, -0.08);
      rightLeg.knee.rotation.set(1.48, 0, 0);
      leftLeg.hip.rotation.set(-0.85, 0, 0.08 + wave * 0.66);
      leftLeg.knee.rotation.set(1.48, 0, 0);
      // Bottom arm cushions head
      rightArm.shoulder.rotation.set(0, 0, -2.5);
      rightArm.elbow.rotation.set(-1.2, 0, 0);
      leftArm.shoulder.rotation.set(-0.5, 0, 0.2);
      leftArm.elbow.rotation.set(-1.1, 0, 0);
      phaseLabel = wave > 0.5 ? 'Open top knee · hips stacked' : 'Close smoothly with control';
      break;
    }
    case 'spanish-tempo-hinge': {
      // Single-leg mini-squat tracking knee cleanly over middle toes (right foot tucked back)
      pelvis.position.set(0, THREE.MathUtils.lerp(rig.dims.pelvisHeight, 0.74, wave), -wave * 0.08);
      lumbar.rotation.set(wave * 0.28, 0, 0);
      leftLeg.hip.rotation.set(-wave * 0.88, 0, 0.02);
      leftLeg.knee.rotation.set(wave * 0.96, 0, 0);
      leftLeg.foot.ankle.rotation.set(-wave * 0.14, 0, 0);
      rightLeg.hip.rotation.set(0.24, 0, -0.06);
      rightLeg.knee.rotation.set(1.18, 0, 0);
      leftArm.shoulder.rotation.set(-0.4, 0, 0.45);
      rightArm.shoulder.rotation.set(-0.4, 0, -0.45);
      phaseLabel = 'Track knee straight over middle toes';
      break;
    }
    case 'carrying-angle-grip-check': {
      // Standing close-up showing natural physiological forearm carrying angle (valgus tilt)
      // plus slow pain-free elbow flexion/extension & forearm supination
      const flex = wave * 1.48;
      for (const [arm, sign] of [
        [leftArm, 1],
        [rightArm, -1],
      ] as const) {
        // Natural ~11° outward carrying angle visible when arms straight, palms forward
        arm.shoulder.rotation.set(-0.08, 0, sign * 0.16);
        arm.elbow.rotation.set(-flex, 0, sign * THREE.MathUtils.lerp(0.18, 0.02, wave));
        arm.wrist.rotation.set(0, sign * 0.25, 0);
      }
      phaseLabel = wave > 0.5 ? 'Pain-free controlled elbow bend' : 'Notice natural carrying angle';
      break;
    }
    case 'band-external-rotation': {
      // Left elbow tucked firmly at ribs, forearm rotates outward horizontally against band
      const rotOut = wave * 0.95;
      leftArm.shoulder.rotation.set(0, rotOut, 0.04);
      leftArm.elbow.rotation.set(-1.55, 0, 0);
      rightArm.shoulder.rotation.set(-0.1, 0, -0.1);
      rightArm.elbow.rotation.set(-0.35, 0, 0);
      bandStretch = wave;
      phaseLabel = wave > 0.5 ? 'Rotate forearm outward' : 'Control smooth return';
      break;
    }
    case 'short-foot-doming': {
      // Foot close-up: keep foot & toes planted flush on top of mat
      pelvis.position.set(0, rig.dims.pelvisHeight, 0);
      const lift = wave * 0.028;
      for (const leg of [leftLeg, rightLeg]) {
        leg.foot.archBridge.position.y = -rig.dims.ankleToFloor + 0.028 + lift;
        leg.foot.archBridge.scale.set(1.22, 0.88 + wave * 0.36, 1.0 - wave * 0.1);
        leg.foot.archIndicator.scale.set(1, 0.72 + wave * 0.75, 1);
        // Toes remain grounded & relaxed (zero curling!)
        leg.foot.bigToePivot.rotation.set(0, 0, 0);
        leg.foot.lesserToesPivot.rotation.set(0, 0, 0);
      }
      phaseLabel = wave > 0.5 ? 'Dome arch gently · toes flat' : 'Relax foot completely';
      break;
    }
    case 'toe-yoga': {
      // First half of cycle: lift BIG TOE alone; Second half: lift FOUR LESSER TOES alone!
      pelvis.position.set(0, rig.dims.pelvisHeight, 0);
      const isBigPhase = p < 0.5;
      const localW = repWave((p % 0.5) * 2);
      const bigLift = isBigPhase ? -localW * 0.58 : 0;
      const lesserLift = isBigPhase ? 0 : -localW * 0.54;
      for (const leg of [leftLeg, rightLeg]) {
        leg.foot.bigToePivot.rotation.set(bigLift, 0, 0);
        leg.foot.lesserToesPivot.rotation.set(lesserLift, 0, 0);
        leg.foot.archBridge.position.y = -rig.dims.ankleToFloor + 0.028 + localW * 0.006;
      }
      phaseLabel = isBigPhase ? 'Lift big toe · others flat' : 'Lift 4 small toes · big toe flat';
      highlightIntensity = localW;
      break;
    }
    case 'half-kneeling-hip-ankle': {
      // Right knee grounded on mat; left foot planted ahead; knee glides forward with heel flat
      const glide = wave;
      pelvis.position.set(0, 0.56 - glide * 0.04, glide * 0.14);
      lumbar.rotation.set(0.06, 0, 0);
      leftLeg.hip.rotation.set(-1.38 + glide * 0.1, 0, 0.06);
      leftLeg.knee.rotation.set(1.42 + glide * 0.34, 0, 0);
      leftLeg.foot.ankle.rotation.set(-0.08 - glide * 0.44, 0, 0);
      rightLeg.hip.rotation.set(0.28 + glide * 0.2, 0, -0.06);
      rightLeg.knee.rotation.set(1.32 - glide * 0.1, 0, 0);
      leftArm.shoulder.rotation.set(-0.2, 0, 0.25);
      rightArm.shoulder.rotation.set(-0.2, 0, -0.25);
      phaseLabel = glide > 0.5 ? 'Glide front knee · heel stays flat' : 'Tall neutral reset';
      break;
    }
    case 'thoracic-open-book': {
      // Side-lying with stacked bent knees; top (left) arm sweeps wide open twisting upper back
      const open = wave;
      root.rotation.set(0, 0, Math.PI / 2);
      root.position.set(0.32, 0.16, -0.04);
      pelvis.position.set(0, 0, 0);
      // Stacked bent knees stay anchored together
      leftLeg.hip.rotation.set(-1.25, 0, 0.05);
      leftLeg.knee.rotation.set(1.48, 0, 0);
      rightLeg.hip.rotation.set(-1.25, 0, -0.05);
      rightLeg.knee.rotation.set(1.48, 0, 0);
      // Thoracic rotation opens chest smoothly toward ceiling
      thoracic.rotation.set(0, open * 1.15, 0);
      neck.rotation.set(0, open * 0.45, 0);
      // Bottom arm forward, top arm arcs wide across body
      rightArm.shoulder.rotation.set(-1.5, 0, -0.1);
      leftArm.shoulder.rotation.set(-1.5 + open * 0.15, -open * 1.55, 0.15);
      phaseLabel = open > 0.5 ? 'Open chest wide · knees stacked' : 'Close palms smoothly';
      break;
    }

    case 'wrist-circles-stretch': {
      // Standing tall with elbows softly bent in front; wrists draw smooth circles + gentle flexion pulse
      const angle = p * Math.PI * 2;
      const reverse = p >= 0.5;
      const spin = reverse ? -angle * 2 : angle * 2;
      pelvis.position.set(0, rig.dims.pelvisHeight, 0);
      lumbar.rotation.set(breath * 0.015, 0, 0);
      leftLeg.hip.rotation.set(0, 0, 0.07);
      rightLeg.hip.rotation.set(0, 0, -0.07);
      leftArm.shoulder.rotation.set(-0.55, 0.06, 0.05);
      rightArm.shoulder.rotation.set(-0.55, -0.06, -0.05);
      leftArm.elbow.rotation.set(-1.25, 0, 0);
      rightArm.elbow.rotation.set(-1.25, 0, 0);
      // Smooth circular wrist motion with gentle flexion/extension & radial/ulnar roll
      leftArm.wrist.rotation.set(Math.sin(spin) * 0.55, Math.sin(spin) * 0.2, Math.cos(spin) * 0.42);
      rightArm.wrist.rotation.set(Math.sin(spin) * 0.55, -Math.sin(spin) * 0.2, -Math.cos(spin) * 0.42);
      highlightIntensity = 0.55 + 0.45 * wave;
      phaseLabel = reverse ? 'Reverse wrist circles · relaxed hands' : 'Smooth wrist circles · gentle stretch';
      break;
    }
    case 'arm-circles': {
      // Standing tall, arms extended wide drawing smooth shoulder circles forward then back
      const theta = p * Math.PI * 2;
      const forward = p < 0.5;
      const localTheta = forward ? theta * 2 : -theta * 2;
      const circleAmp = 0.34;
      const shW = rig.dims.shoulderHalfWidth;
      pelvis.position.set(0, rig.dims.pelvisHeight, 0);
      lumbar.rotation.set(breath * 0.018, 0, 0);
      leftLeg.hip.rotation.set(0, 0, 0.08);
      rightLeg.hip.rotation.set(0, 0, -0.08);
      leftArm.shoulder.rotation.set(
        -Math.sin(localTheta) * circleAmp,
        0,
        1.48 + Math.cos(localTheta) * circleAmp * 0.65,
      );
      rightArm.shoulder.rotation.set(
        -Math.sin(localTheta) * circleAmp,
        0,
        -1.48 - Math.cos(localTheta) * circleAmp * 0.65,
      );
      leftArm.elbow.rotation.set(-0.08, 0, 0);
      rightArm.elbow.rotation.set(-0.08, 0, 0);
      leftArm.scapula.position.set(shW + Math.cos(localTheta) * 0.012, 0.365 + Math.sin(localTheta) * 0.012, -0.005);
      rightArm.scapula.position.set(-shW - Math.cos(localTheta) * 0.012, 0.365 + Math.sin(localTheta) * 0.012, -0.005);
      highlightIntensity = 0.45 + 0.55 * wave;
      phaseLabel = forward ? 'Small circles forward · tall chest' : 'Circles backward · squeeze blades';
      break;
    }
    case 'arm-crossovers': {
      // Dynamic chest openers alternating left/right arm crossing gently across chest
      const sweep = wave; // 0 = wide open chest, 1 = hug crossover in front
      const topSign = p < 0.5 ? 1 : -1;
      const shW = rig.dims.shoulderHalfWidth;
      pelvis.position.set(0, rig.dims.pelvisHeight, 0);
      lumbar.rotation.set(-0.04 * (1 - sweep) + 0.03 * sweep, 0, 0);
      thoracic.rotation.set(-0.05 * (1 - sweep), 0, 0);
      leftLeg.hip.rotation.set(0, 0, 0.09);
      rightLeg.hip.rotation.set(0, 0, -0.09);
      const crossForward = THREE.MathUtils.lerp(-0.18, -1.48, sweep);
      const crossOut = THREE.MathUtils.lerp(1.52, 0.16, sweep);
      leftArm.shoulder.rotation.set(
        crossForward + topSign * sweep * 0.14,
        -sweep * 0.55,
        crossOut,
      );
      rightArm.shoulder.rotation.set(
        crossForward - topSign * sweep * 0.14,
        sweep * 0.55,
        -crossOut,
      );
      leftArm.elbow.rotation.set(-0.18 - sweep * 0.28, 0, 0);
      rightArm.elbow.rotation.set(-0.18 - sweep * 0.28, 0, 0);
      leftArm.scapula.position.set(shW + sweep * 0.018, 0.365, -0.005 + sweep * 0.01);
      rightArm.scapula.position.set(-shW - sweep * 0.018, 0.365, -0.005 + sweep * 0.01);
      highlightIntensity = 0.4 + 0.6 * (1 - sweep);
      phaseLabel = sweep < 0.45 ? 'Open chest wide · inhale' : 'Cross arms smoothly · exhale';
      break;
    }

    default: {
      // Safe neutral athletic breathing idle
      lumbar.rotation.x = breath * 0.02;
      phaseLabel = 'Neutral stance';
      break;
    }
  }

  if (spec) {
    rig.applyHighlight(spec.highlightGroup, highlightIntensity);
    props.setPreset(spec.props, bandStretch);
    const isHanging = spec.props.some((propKey) => HANGING_PROP_SET.has(propKey));
    if (!isHanging) {
      // Mat top is at y = 0.003 in exerciseProps.ts; add 1mm clearance to prevent z-fighting
      const supportY = spec.props.includes('mat') ? 0.004 : 0.001;
      groundRigToSupport(rig, supportY);
    } else {
      groundRigToSupport(rig, 0.001);
    }
  } else {
    groundRigToSupport(rig, 0.001);
  }

  // Clamp subtle NaN safety
  void head;

  return { phaseLabel, highlightIntensity, bandStretch };
}
