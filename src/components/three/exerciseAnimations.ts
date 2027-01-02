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

// Reusable module-scope math vectors for exact Knock Knees 2-bone leg IK (zero per-frame GC)
const _kkHipW = new THREE.Vector3();
const _kkKneeW = new THREE.Vector3();
const _kkTargetW = new THREE.Vector3();
const _kkDirW = new THREE.Vector3();
const _kkPoleW = new THREE.Vector3();
const _kkU = new THREE.Vector3();
const _kkV = new THREE.Vector3();
const _kkX = new THREE.Vector3();
const _kkY = new THREE.Vector3();
const _kkZ = new THREE.Vector3();
const _kkMat = new THREE.Matrix4();
const _kkQParent = new THREE.Quaternion();
const _kkQTarget = new THREE.Quaternion();
const _kkQInv = new THREE.Quaternion();
const _kkThighL = new THREE.Vector3();
const _kkThighR = new THREE.Vector3();

/**
 * Exact analytical 2-bone world-space leg IK.
 * Places `leg.foot.ankle` at `ankleWorld`, bends the knee strictly toward `kneePoleDirWorld`,
 * and optionally keeps the foot sole level horizontally in world space (`levelFootWorld`).
 * Guarantees zero foot sliding, zero separating heels, and exact ground/box contact.
 */
function poseLegWorldIK(
  rig: HumanRig,
  leg: HumanRig['leftLeg'],
  ankleWorld: THREE.Vector3,
  kneePoleDirWorld: THREE.Vector3,
  levelFootWorld = true,
): void {
  const L1 = rig.dims.thighLen;
  const L2 = rig.dims.shinLen;

  rig.root.updateMatrixWorld(true);
  leg.hip.getWorldPosition(_kkHipW);
  _kkTargetW.copy(ankleWorld).sub(_kkHipW);
  const rawDist = _kkTargetW.length();
  const minDist = Math.abs(L1 - L2) + 0.025;
  const maxDist = L1 + L2 - 0.004;
  const d = THREE.MathUtils.clamp(rawDist, minDist, maxDist);

  _kkU.copy(_kkTargetW).normalize();
  // Project knee pole direction perpendicular to hip->ankle axis
  _kkPoleW.copy(kneePoleDirWorld).normalize();
  const dot = _kkPoleW.dot(_kkU);
  _kkV.copy(_kkPoleW).addScaledVector(_kkU, -dot);
  if (_kkV.lengthSq() < 1e-6) {
    _kkV.set(0, 0, 1);
  } else {
    _kkV.normalize();
  }

  // Law of cosines for exact knee position in world space
  const cosA = THREE.MathUtils.clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  _kkKneeW.copy(_kkHipW).addScaledVector(_kkU, L1 * cosA).addScaledVector(_kkV, L1 * sinA);

  // Build hip world basis: -Y points hip->knee, +Z points toward knee bend plane (+_kkV)
  _kkY.copy(_kkHipW).sub(_kkKneeW).normalize();
  _kkZ.copy(_kkV).addScaledVector(_kkY, -_kkV.dot(_kkY));
  if (_kkZ.lengthSq() < 1e-6) {
    _kkZ.set(0, 0, 1);
  } else {
    _kkZ.normalize();
  }
  _kkX.crossVectors(_kkY, _kkZ).normalize();
  _kkZ.crossVectors(_kkX, _kkY).normalize();
  _kkMat.makeBasis(_kkX, _kkY, _kkZ);
  _kkQTarget.setFromRotationMatrix(_kkMat);

  leg.hip.parent!.getWorldQuaternion(_kkQParent);
  _kkQInv.copy(_kkQParent).invert();
  leg.hip.quaternion.copy(_kkQInv.multiply(_kkQTarget));
  leg.hip.updateMatrixWorld(true);

  // Exact knee hinge flexion angle (+X bends shin backward toward -Z)
  const cosB = THREE.MathUtils.clamp((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2), -1, 1);
  const kneeBend = Math.PI - Math.acos(cosB);
  leg.knee.rotation.set(kneeBend, 0, 0);
  leg.knee.updateMatrixWorld(true);

  if (levelFootWorld) {
    // Orient ankle so foot sole rests level on horizontal floor (local +Y = world +Y, toes toward +Z)
    leg.knee.getWorldQuaternion(_kkQParent);
    _kkQInv.copy(_kkQParent).invert();
    _kkDirW.set(0, 0, 1).applyQuaternion(_kkQParent);
    _kkDirW.y = 0;
    if (_kkDirW.lengthSq() < 1e-5) _kkDirW.set(0, 0, 1);
    _kkDirW.normalize();
    _kkY.set(0, 1, 0);
    _kkX.crossVectors(_kkY, _kkDirW).normalize();
    _kkZ.crossVectors(_kkX, _kkY).normalize();
    _kkMat.makeBasis(_kkX, _kkY, _kkZ);
    _kkQTarget.setFromRotationMatrix(_kkMat);
    leg.foot.ankle.quaternion.copy(_kkQInv.multiply(_kkQTarget));
  } else {
    leg.foot.ankle.rotation.set(0, 0, 0);
  }
}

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

// Reusable module-scope math temporaries for zero-GC Push-up IK
const _ikShoulder = new THREE.Vector3();
const _ikToWrist = new THREE.Vector3();
const _ikU = new THREE.Vector3();
const _ikPole = new THREE.Vector3();
const _ikElbow = new THREE.Vector3();
const _ikUpperDir = new THREE.Vector3();
const _ikForeDir = new THREE.Vector3();
const _ikX = new THREE.Vector3();
const _ikY = new THREE.Vector3();
const _ikZ = new THREE.Vector3();
const _ikMat = new THREE.Matrix4();
const _ikQTarget = new THREE.Quaternion();
const _ikQParentInv = new THREE.Quaternion();
const _ikWristTarget = new THREE.Vector3();
const _ikElbowPole = new THREE.Vector3();
const _ikWX = new THREE.Vector3();
const _ikWY = new THREE.Vector3();
const _ikWZ = new THREE.Vector3();
const _ikFootVec = new THREE.Vector3();

/**
 * Exact zero-GC world-space 2-bone arm IK solver for planted Push-up hands.
 * Positions the wrist at `targetWristWorld` with elbow directed toward `elbowPoleWorld`,
 * and orients the palm flat on a horizontal surface with fingers forward (+Z yawed by `handYawRad`).
 */
function solvePlantedArmIK(
  rig: HumanRig,
  arm: HumanRig['leftArm'],
  sign: 1 | -1,
  targetWristWorld: THREE.Vector3,
  elbowPoleWorld: THREE.Vector3,
  handYawRad = 0,
): number {
  const L1 = rig.dims.upperArmLen;
  const L2 = rig.dims.forearmLen;

  arm.scapula.updateWorldMatrix(true, false);
  arm.scapula.getWorldPosition(_ikShoulder);

  _ikToWrist.subVectors(targetWristWorld, _ikShoulder);
  const rawDist = _ikToWrist.length();
  const minDist = Math.abs(L1 - L2) + 0.02;
  const maxDist = L1 + L2 - 0.004;
  const d = THREE.MathUtils.clamp(rawDist, minDist, maxDist);

  if (rawDist > 1e-5) {
    _ikU.copy(_ikToWrist).multiplyScalar(1 / rawDist);
  } else {
    _ikU.set(0, -1, 0);
  }

  // Orthogonalize elbow pole vector against shoulder-to-wrist axis
  const poleDot = elbowPoleWorld.dot(_ikU);
  _ikPole.copy(elbowPoleWorld).addScaledVector(_ikU, -poleDot);
  if (_ikPole.lengthSq() < 1e-6) {
    _ikPole.set(sign * 0.65, 0.15, -0.75);
    _ikPole.addScaledVector(_ikU, -_ikPole.dot(_ikU));
  }
  _ikPole.normalize();

  // Law of cosines for shoulder-to-elbow position
  const cosAlpha = THREE.MathUtils.clamp(
    (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d),
    -1,
    1,
  );
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));
  _ikElbow
    .copy(_ikShoulder)
    .addScaledVector(_ikU, L1 * cosAlpha)
    .addScaledVector(_ikPole, L1 * sinAlpha);

  _ikUpperDir.subVectors(_ikElbow, _ikShoulder).normalize();
  _ikForeDir.subVectors(targetWristWorld, _ikElbow);
  if (_ikForeDir.lengthSq() < 1e-8) {
    _ikForeDir.copy(_ikUpperDir);
  } else {
    _ikForeDir.normalize();
  }

  // Rig rest bone points along -Y, and elbow.rotation.x = -bend bends forearm toward local +Z.
  _ikY.copy(_ikUpperDir).negate();
  _ikZ.copy(_ikForeDir).addScaledVector(_ikY, -_ikForeDir.dot(_ikY));
  if (_ikZ.lengthSq() < 1e-6) {
    _ikZ.copy(_ikPole).negate();
    _ikZ.addScaledVector(_ikY, -_ikZ.dot(_ikY));
  }
  _ikZ.normalize();
  _ikX.crossVectors(_ikY, _ikZ).normalize();
  _ikZ.crossVectors(_ikX, _ikY).normalize();

  _ikMat.makeBasis(_ikX, _ikY, _ikZ);
  _ikQTarget.setFromRotationMatrix(_ikMat);
  arm.scapula.getWorldQuaternion(_ikQParentInv).invert();
  arm.shoulder.quaternion.copy(_ikQParentInv).multiply(_ikQTarget);

  // Exact elbow flexion angle (0 = straight arm, PI/2 = 90 deg bend)
  const elbowBend = Math.acos(THREE.MathUtils.clamp(_ikUpperDir.dot(_ikForeDir), -1, 1));
  arm.elbow.rotation.set(-elbowBend, 0, 0);

  // Flat planted palm orthonormal frame:
  // In humanRig.ts, wrist -Y = fingers direction, +Z = thumb side, sign*X = palm normal.
  // Point fingers forward (+Z, yawed inward by handYawRad) and palm flat on horizontal surface.
  const cy = Math.cos(handYawRad);
  const sy = Math.sin(handYawRad);
  if (sign === 1) {
    // Left hand: fingers (-wy) -> (-sy, 0, cy), palm normal (+wx) -> (0, 1, 0), thumb (+wz) inward (-X)
    _ikWY.set(sy, 0, -cy);
    _ikWX.set(0, 1, 0);
    _ikWZ.set(-cy, 0, -sy);
  } else {
    // Right hand: fingers (-wy) -> (sy, 0, cy), palm normal (-wx) -> (0, 1, 0), thumb (+wz) inward (+X)
    _ikWY.set(-sy, 0, -cy);
    _ikWX.set(0, -1, 0);
    _ikWZ.set(cy, 0, -sy);
  }
  _ikMat.makeBasis(_ikWX, _ikWY, _ikWZ);
  _ikQTarget.setFromRotationMatrix(_ikMat);
  arm.elbow.updateWorldMatrix(true, false);
  arm.elbow.getWorldQuaternion(_ikQParentInv).invert();
  arm.wrist.quaternion.copy(_ikQParentInv).multiply(_ikQTarget);

  return elbowBend;
}

/** Position a straight-line rigid plank pivoted strictly around a grounded lower-body anchor */
function placeAnchoredPlank(
  rig: HumanRig,
  anchorY: number,
  anchorZ: number,
  shoulderY: number,
  distAnchorToShoulder: number,
  distAnchorToPelvis: number,
): number {
  const sinTheta = THREE.MathUtils.clamp(
    (shoulderY - anchorY) / distAnchorToShoulder,
    -0.88,
    0.88,
  );
  const theta = Math.asin(sinTheta);
  const cosTheta = Math.cos(theta);
  const pelvisY = anchorY + distAnchorToPelvis * sinTheta;
  const pelvisZ = anchorZ + distAnchorToPelvis * cosTheta;

  rig.root.rotation.set(Math.PI / 2, 0, 0);
  rig.root.position.set(0, pelvisY, pelvisZ);
  rig.pelvis.position.set(0, 0, 0);
  rig.pelvis.rotation.set(-theta, 0, 0);
  rig.lumbar.rotation.set(0, 0, 0);
  rig.thoracic.rotation.set(0, 0, 0);
  rig.neck.rotation.set(-0.62 + theta * 0.45, 0, 0); // Neutral gaze slightly ahead of hands
  rig.head.rotation.set(0, 0, 0);
  return theta;
}

/**
 * World-space vertical height of the ankle above the bottom of the tucked forefoot/toes
 * when the foot rests on the ball of the foot at ankle world pitch `ankleWorldX` (positive tilts sole back & toes down).
 */
const TUCKED_ANKLE_WORLD_X = 1.18;
const TUCKED_ANKLE_FLOOR_OFFSET =
  0.066 * Math.cos(TUCKED_ANKLE_WORLD_X) +
  0.115 * Math.sin(TUCKED_ANKLE_WORLD_X) +
  0.016;

/** Orient ankle + forefoot pivot so toes sit tucked flat against a horizontal surface with heels elevated */
function plantTuckedToes(leg: HumanRig['leftLeg'], plankTheta: number) {
  // World rotation of straight leg in sagittal plane is (PI/2 - plankTheta).
  // Positive TUCKED_ANKLE_WORLD_X tilts foot +Z (toes) down onto the mat and raises the heel behind.
  leg.foot.ankle.rotation.set(TUCKED_ANKLE_WORLD_X - (Math.PI / 2 - plankTheta), 0, 0);
  // Counter-rotate forefoot so ball of foot & toes lie flat horizontal on the support surface
  leg.foot.forefootPivot.rotation.set(-TUCKED_ANKLE_WORLD_X, 0, 0);
  leg.foot.bigToePivot.rotation.set(0, 0, 0);
  leg.foot.lesserToesPivot.rotation.set(0, 0, 0);
}

/** Push-up helper: true anchored-plank geometry & exact 2-bone arm IK */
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

  const MAT_TOP = 0.004;
  const PALM_OFFSET = 0.022;
  const ANKLE_FLOOR_OFFSET = TUCKED_ANKLE_FLOOR_OFFSET;
  const KNEE_RADIUS = 0.056;
  const BENCH_HIGH_TOP = 0.48;
  const BENCH_HIGH_Z = 0.52;
  const BENCH_LOW_TOP = 0.36;
  const BENCH_LOW_Z = -0.78;

  // Exact bone distances along the straight plank spine in humanRig.ts
  const D_HIP_TO_ANKLE = rig.dims.thighLen + rig.dims.shinLen; // 0.85
  const D_PELVIS_TO_HIP = 0.045;
  const D_PELVIS_TO_SHOULDER = 0.068 + 0.365; // 0.433
  const D_ANKLE_TO_PELVIS = D_HIP_TO_ANKLE + D_PELVIS_TO_HIP; // 0.895
  const D_ANKLE_TO_SHOULDER = D_ANKLE_TO_PELVIS + D_PELVIS_TO_SHOULDER; // 1.328
  const D_KNEE_TO_PELVIS = rig.dims.thighLen + D_PELVIS_TO_HIP; // 0.475
  const D_KNEE_TO_SHOULDER = D_KNEE_TO_PELVIS + D_PELVIS_TO_SHOULDER; // 0.908

  if (v === 'wall') {
    // Upright standing athlete leaning forward toward wall at z = +0.62 (untouched)
    const lean = THREE.MathUtils.lerp(0.28, 0.56, tDown);
    root.position.set(0, 0, -0.32);
    pelvis.position.set(0, rig.dims.pelvisHeight - 0.015, 0);
    pelvis.rotation.set(lean, 0, 0);
    leftLeg.hip.rotation.set(-lean * 0.25, 0, 0.06);
    rightLeg.hip.rotation.set(-lean * 0.25, 0, -0.06);
    leftLeg.foot.ankle.rotation.set(-lean * 0.72, 0, 0);
    rightLeg.foot.ankle.rotation.set(-lean * 0.72, 0, 0);
    neck.rotation.set(-0.22, 0, 0);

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
    // Hands planted flat on high bench (y=0.48, z=0.52); toes anchored on mat behind
    const topShY = 1.04;
    const botShY = 0.72;
    const shY = THREE.MathUtils.lerp(topShY, botShY, tDown);
    const ankleY = MAT_TOP + ANKLE_FLOOR_OFFSET;
    const topSin = (topShY - ankleY) / D_ANKLE_TO_SHOULDER;
    const topCos = Math.sqrt(Math.max(0.01, 1 - topSin * topSin));
    const handZ = BENCH_HIGH_Z;
    const ankleZ = handZ - D_ANKLE_TO_SHOULDER * topCos + 0.02;

    const theta = placeAnchoredPlank(
      rig,
      ankleY,
      ankleZ,
      shY,
      D_ANKLE_TO_SHOULDER,
      D_ANKLE_TO_PELVIS,
    );

    for (const [leg, sign] of [
      [leftLeg, 1],
      [rightLeg, -1],
    ] as const) {
      leg.hip.rotation.set(0, 0, sign * 0.025);
      leg.knee.rotation.set(0.02, 0, 0);
      plantTuckedToes(leg, theta);
    }

    const handY = BENCH_HIGH_TOP + PALM_OFFSET;
    const handX = 0.235;
    for (const [arm, sign] of [
      [leftArm, 1],
      [rightArm, -1],
    ] as const) {
      _ikWristTarget.set(sign * handX, handY, handZ);
      _ikElbowPole.set(sign * 0.66, -0.05, -0.75);
      solvePlantedArmIK(rig, arm, sign, _ikWristTarget, _ikElbowPole, 0.06);
    }
    return;
  }

  if (v === 'pike') {
    // Inverted V: exact 2-bone leg IK keeps toes flush on mat while planted hands stay flush with zero lift!
    const ankleY = MAT_TOP + ANKLE_FLOOR_OFFSET;
    const ankleZ = -0.46;
    const handY = MAT_TOP + PALM_OFFSET;
    const handZ = 0.40;
    const handX = 0.245;

    const pelvisY = THREE.MathUtils.lerp(0.82, 0.69, tDown);
    const pelvisZ = THREE.MathUtils.lerp(-0.10, -0.02, tDown);
    const torsoTilt = THREE.MathUtils.lerp(2.26, 2.38, tDown);

    root.rotation.set(0, 0, 0);
    root.position.set(0, 0, 0);
    pelvis.position.set(0, pelvisY, pelvisZ);
    pelvis.rotation.set(torsoTilt, 0, 0);
    lumbar.rotation.set(0, 0, 0);
    rig.thoracic.rotation.set(0, 0, 0);
    neck.rotation.set(0.14, 0, 0);
    head.rotation.set(0.06, 0, 0);

    // Solve 2-bone leg IK directly from hip world position to grounded ball-of-foot anchor
    pelvis.updateMatrixWorld(true);
    const L1 = rig.dims.thighLen;
    const L2 = rig.dims.shinLen;
    for (const [leg, sign] of [
      [leftLeg, 1],
      [rightLeg, -1],
    ] as const) {
      const ankleTarget = _ikFootVec.set(sign * rig.dims.hipHalfWidth * 1.12, ankleY, ankleZ);
      leg.hip.parent!.updateWorldMatrix(true, false);
      const hipW = _ikShoulder;
      leg.hip.getWorldPosition(hipW);
      const dy = ankleTarget.y - hipW.y;
      const dz = ankleTarget.z - hipW.z;
      const dist = THREE.MathUtils.clamp(Math.hypot(dy, dz), Math.abs(L1 - L2) + 0.04, L1 + L2 - 0.002);
      const cosAlpha = THREE.MathUtils.clamp((L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist), -1, 1);
      const cosKnee = THREE.MathUtils.clamp((L1 * L1 + L2 * L2 - dist * dist) / (2 * L1 * L2), -1, 1);
      const alpha = Math.acos(cosAlpha);
      const kneeBend = Math.PI - Math.acos(cosKnee);
      const legLineX = Math.atan2(-dz, -dy);
      // Bend knee forward (+Z -> smaller hip world X angle) slightly when pelvis lowers
      const thighWorldX = legLineX - alpha;
      const shinWorldX = thighWorldX + kneeBend;
      leg.hip.rotation.set(thighWorldX - torsoTilt, 0, sign * 0.03);
      leg.knee.rotation.set(kneeBend, 0, 0);
      leg.foot.ankle.rotation.set(TUCKED_ANKLE_WORLD_X - shinWorldX, 0, 0);
      leg.foot.forefootPivot.rotation.set(-TUCKED_ANKLE_WORLD_X, 0, 0);
      leg.foot.bigToePivot.rotation.set(0, 0, 0);
      leg.foot.lesserToesPivot.rotation.set(0, 0, 0);
    }

    for (const [arm, sign] of [
      [leftArm, 1],
      [rightArm, -1],
    ] as const) {
      _ikWristTarget.set(sign * handX, handY, handZ);
      _ikElbowPole.set(sign * 0.56, 0.28, -0.78);
      solvePlantedArmIK(rig, arm, sign, _ikWristTarget, _ikElbowPole, 0.08);
    }
    return;
  }

  // Prone floor push-ups (strict / wide / diamond / knee / decline / scapular)
  const isDecline = v === 'decline';
  const isKnee = v === 'knee';
  const isScap = v === 'scapular';

  const g = isScap ? (options.scapularGlide ?? 0) : 0; // -1 protract, +1 retract
  const topShY = isDecline ? 0.56 : isKnee ? 0.555 : 0.56;
  const botShY = isDecline ? 0.25 : isKnee ? 0.24 : 0.25;
  // For scapular push-ups, anchor plank height near full straight-arm reach so elbows stay locked straight
  const shY = isScap ? 0.565 : THREE.MathUtils.lerp(topShY, botShY, tDown);

  const handY = MAT_TOP + PALM_OFFSET;
  const handX =
    v === 'wide' ? 0.34 : v === 'diamond' ? 0.085 : isScap ? 0.212 : 0.235;
  const handYaw = v === 'diamond' ? 0.42 : v === 'wide' ? -0.08 : 0.06;

  if (isKnee) {
    // Pivot strictly around grounded knees at y = MAT_TOP + KNEE_RADIUS
    const kneeY = MAT_TOP + KNEE_RADIUS;
    const kneeZ = -0.32;
    const topSin = (topShY - kneeY) / D_KNEE_TO_SHOULDER;
    const topCos = Math.sqrt(Math.max(0.01, 1 - topSin * topSin));
    const handZ = kneeZ + D_KNEE_TO_SHOULDER * topCos - 0.015;

    const theta = placeAnchoredPlank(
      rig,
      kneeY,
      kneeZ,
      shY,
      D_KNEE_TO_SHOULDER,
      D_KNEE_TO_PELVIS,
    );

    for (const [leg, sign] of [
      [leftLeg, 1],
      [rightLeg, -1],
    ] as const) {
      leg.hip.rotation.set(0, 0, sign * 0.04);
      leg.knee.rotation.set(1.28 + theta * 0.55, 0, 0); // Shins lifted cleanly off mat
      leg.foot.ankle.rotation.set(0.32, 0, 0);
      leg.foot.forefootPivot.rotation.set(0, 0, 0);
    }

    for (const [arm, sign] of [
      [leftArm, 1],
      [rightArm, -1],
    ] as const) {
      _ikWristTarget.set(sign * handX, handY, handZ);
      _ikElbowPole.set(sign * 0.66, 0.05, -0.75);
      solvePlantedArmIK(rig, arm, sign, _ikWristTarget, _ikElbowPole, handYaw);
    }
    return;
  }

  // Straight-body plank pivoted around grounded toes (mat or low bench for decline)
  const ankleY = isDecline ? BENCH_LOW_TOP + ANKLE_FLOOR_OFFSET : MAT_TOP + ANKLE_FLOOR_OFFSET;
  const topSin = (topShY - ankleY) / D_ANKLE_TO_SHOULDER;
  const topCos = Math.sqrt(Math.max(0.01, 1 - topSin * topSin));
  const ankleZ = isDecline ? BENCH_LOW_Z : -0.66;
  const handZ = ankleZ + D_ANKLE_TO_SHOULDER * topCos - 0.015;

  const theta = placeAnchoredPlank(
    rig,
    ankleY,
    ankleZ,
    shY,
    D_ANKLE_TO_SHOULDER,
    D_ANKLE_TO_PELVIS,
  );

  for (const [leg, sign] of [
    [leftLeg, 1],
    [rightLeg, -1],
  ] as const) {
    leg.hip.rotation.set(0, 0, sign * 0.025);
    leg.knee.rotation.set(0.02, 0, 0);
    plantTuckedToes(leg, theta);
  }

  if (isScap) {
    // Pure scapular protraction (-1) ↔ retraction (+1) with straight locked elbows (~162–172°)!
    // Glide thoracic slightly and slide shoulder blades clearly while keeping shoulders at full arm reach.
    const protract = -g; // +1 protract (upper back rounded, blades spread), -1 retract (blades pinched)
    rig.thoracic.rotation.set(protract * 0.018, 0, 0);
    for (const [arm, sign] of [
      [leftArm, 1],
      [rightArm, -1],
    ] as const) {
      arm.scapula.position.set(
        sign * (rig.dims.shoulderHalfWidth + protract * 0.008),
        0.365,
        -0.005 + protract * 0.006,
      );
      arm.scapulaPlate.position.set(
        -sign * (0.105 + protract * 0.044),
        -0.035,
        -0.094 + protract * 0.02,
      );
      _ikWristTarget.set(sign * handX, handY, handZ);
      _ikElbowPole.set(sign * 0.58, 0.06, -0.81);
      solvePlantedArmIK(rig, arm, sign, _ikWristTarget, _ikElbowPole, 0.04);
    }
    return;
  }

  // Natural elbow track angle: ~45° back/out for strict, tucked close for diamond, wider for wide
  const poleX = v === 'diamond' ? 0.34 : v === 'wide' ? 0.85 : 0.66;
  const poleZ = v === 'diamond' ? -0.94 : v === 'wide' ? -0.52 : -0.75;
  for (const [arm, sign] of [
    [leftArm, 1],
    [rightArm, -1],
  ] as const) {
    _ikWristTarget.set(sign * handX, handY, handZ);
    _ikElbowPole.set(sign * poleX, 0.04, poleZ);
    solvePlantedArmIK(rig, arm, sign, _ikWristTarget, _ikElbowPole, handYaw);
  }
}

/** Vertical hanging / pull-up helper */
/** Zero-GC exact 2-bone IK solver locking the athlete's hands onto the overhead Pull-up bar. */
function solveArmIKToBar(
  rig: HumanRig,
  arm: HumanRig['leftArm'],
  sign: 1 | -1,
  targetWristWorld: THREE.Vector3,
  elbowPoleWorld: THREE.Vector3,
  underhand: boolean,
): number {
  const L1 = rig.dims.upperArmLen;
  const L2 = rig.dims.forearmLen;

  arm.scapula.updateWorldMatrix(true, false);
  arm.scapula.getWorldPosition(_ikShoulder);

  _ikToWrist.subVectors(targetWristWorld, _ikShoulder);
  const rawDist = _ikToWrist.length();
  const minDist = Math.abs(L1 - L2) + 0.02;
  const maxDist = L1 + L2 - 0.003;
  const d = THREE.MathUtils.clamp(rawDist, minDist, maxDist);

  if (rawDist > 1e-5) {
    _ikU.copy(_ikToWrist).multiplyScalar(1 / rawDist);
  } else {
    _ikU.set(0, 1, 0);
  }

  // Orthogonalize elbow pole vector against shoulder-to-wrist axis
  const poleDot = elbowPoleWorld.dot(_ikU);
  _ikPole.copy(elbowPoleWorld).addScaledVector(_ikU, -poleDot);
  if (_ikPole.lengthSq() < 1e-6) {
    _ikPole.set(sign * 0.55, -0.78, 0.28);
    _ikPole.addScaledVector(_ikU, -_ikPole.dot(_ikU));
  }
  _ikPole.normalize();

  // Law of cosines for exact elbow joint position
  const cosAlpha = THREE.MathUtils.clamp(
    (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d),
    -1,
    1,
  );
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));
  _ikElbow
    .copy(_ikShoulder)
    .addScaledVector(_ikU, L1 * cosAlpha)
    .addScaledVector(_ikPole, L1 * sinAlpha);

  _ikUpperDir.subVectors(_ikElbow, _ikShoulder).normalize();
  _ikForeDir.subVectors(targetWristWorld, _ikElbow);
  if (_ikForeDir.lengthSq() < 1e-8) {
    _ikForeDir.copy(_ikUpperDir);
  } else {
    _ikForeDir.normalize();
  }

  // Bone rest axis is -Y; elbow.rotation.x = -bend flexes forearm toward local +Z
  _ikY.copy(_ikUpperDir).negate();
  _ikZ.copy(_ikForeDir).addScaledVector(_ikY, -_ikForeDir.dot(_ikY));
  if (_ikZ.lengthSq() < 1e-6) {
    _ikZ.copy(_ikPole).negate();
    _ikZ.addScaledVector(_ikY, -_ikZ.dot(_ikY));
  }
  _ikZ.normalize();
  _ikX.crossVectors(_ikY, _ikZ).normalize();
  _ikZ.crossVectors(_ikX, _ikY).normalize();

  _ikMat.makeBasis(_ikX, _ikY, _ikZ);
  _ikQTarget.setFromRotationMatrix(_ikMat);
  arm.scapula.getWorldQuaternion(_ikQParentInv).invert();
  arm.shoulder.quaternion.copy(_ikQParentInv).multiply(_ikQTarget);

  const elbowBend = Math.acos(THREE.MathUtils.clamp(_ikUpperDir.dot(_ikForeDir), -1, 1));
  arm.elbow.rotation.set(-elbowBend, 0, 0);

  // Align hand palm cleanly around the horizontal bar cylinder (x-axis)
  if (!underhand) {
    // Overhand grip: fingers curl up & over bar; thumbs point inward toward midline
    _ikWY.set(0, -0.92, -0.39).normalize();
    _ikWZ.set(-sign, 0, 0);
    _ikWX.crossVectors(_ikWY, _ikWZ).normalize();
  } else {
    // Underhand chin-up grip: palms face athlete (-Z); thumbs point outward
    _ikWY.set(0, -0.92, 0.39).normalize();
    _ikWZ.set(sign, 0, 0);
    _ikWX.crossVectors(_ikWY, _ikWZ).normalize();
  }
  _ikMat.makeBasis(_ikWX, _ikWY, _ikWZ);
  _ikQTarget.setFromRotationMatrix(_ikMat);
  arm.elbow.updateWorldMatrix(true, false);
  arm.elbow.getWorldQuaternion(_ikQParentInv).invert();
  arm.wrist.quaternion.copy(_ikQParentInv).multiply(_ikQTarget);

  return elbowBend;
}

const _barWristTarget = new THREE.Vector3();
const _barElbowPole = new THREE.Vector3();

/** Pull-up helper: exact bar-locked 2-bone arm IK with clean scapular & chin clearance */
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
  const underhand = Boolean(options.underhand);
  const gripHalfWidth = underhand ? 0.23 : 0.28;
  const wristY = barY - 0.036; // Palm wraps bar center (y=2.12, r=0.02)
  const wristZ = underhand ? 0.012 : -0.012;

  const clampedPull = THREE.MathUtils.clamp(tPull, 0, 1.08);
  const dScap = options.scapularOnly
    ? THREE.MathUtils.clamp(options.scapDepress ?? 0, 0, 1)
    : THREE.MathUtils.clamp(clampedPull, 0, 1);

  // Straight-arm hang shoulderY sits 0.530m below wristY (comfortably inside 0.547m max reach -> <1mm bar lock!)
  const hangShoulderY = wristY - 0.530;
  const topLift = options.scapularOnly
    ? dScap * 0.056
    : THREE.MathUtils.lerp(0, 0.435, clampedPull);
  const shoulderY = hangShoulderY + topLift;
  // Subtle backward body offset keeps chin & face cleanly in front of bar path during ascent
  const bodyZ = options.scapularOnly
    ? -0.03
    : THREE.MathUtils.lerp(-0.035, -0.105, Math.min(1, clampedPull));

  const D_PELVIS_TO_SHOULDER = 0.068 + (options.scapularOnly ? 0.388 - dScap * 0.054 : 0.38 - Math.min(1, clampedPull) * 0.044);
  const pelvisY = shoulderY - D_PELVIS_TO_SHOULDER;

  root.rotation.set(0, 0, 0);
  root.position.set(0, pelvisY - rig.dims.pelvisHeight, bodyZ);
  pelvis.position.set(0, rig.dims.pelvisHeight, 0);

  // Subtle thoracic extension & gaze slightly upward at top so chin clearly clears the bar
  const leanBack = options.scapularOnly ? 0 : Math.min(1, clampedPull) * -0.16;
  lumbar.rotation.set(leanBack * 0.45, 0, 0);
  thoracic.rotation.set(leanBack * 0.55, 0, 0);
  neck.rotation.set(options.scapularOnly ? -0.1 : THREE.MathUtils.lerp(-0.1, -0.22, Math.min(1, clampedPull)), 0, 0);
  head.rotation.set(0.06, 0, 0);

  // Calm hollow-body lower limbs clear of the floor and step box
  const legBend = options.bandAssist ? 0.04 : 0.36;
  leftLeg.hip.rotation.set(options.scapularOnly ? 0.03 : 0.06, 0, 0.04);
  rightLeg.hip.rotation.set(options.scapularOnly ? 0.03 : 0.06, 0, -0.04);
  leftLeg.knee.rotation.set(legBend, 0, 0);
  rightLeg.knee.rotation.set(options.bandAssist ? 0.38 : legBend + 0.06, 0, 0);
  leftLeg.foot.ankle.rotation.set(0.32, 0, 0);
  rightLeg.foot.ankle.rotation.set(0.32, 0, 0);

  for (const [arm, sign] of [
    [leftArm, 1],
    [rightArm, -1],
  ] as const) {
    if (options.scapularOnly) {
      arm.scapula.position.set(
        sign * (rig.dims.shoulderHalfWidth - dScap * 0.014),
        0.388 - dScap * 0.054,
        -0.005,
      );
      arm.scapulaPlate.position.set(
        -sign * (0.098 - dScap * 0.026),
        -0.02 - dScap * 0.044,
        -0.102,
      );
    } else {
      arm.scapula.position.set(
        sign * (rig.dims.shoulderHalfWidth - dScap * 0.016),
        0.38 - dScap * 0.044,
        -0.005,
      );
      arm.scapulaPlate.position.set(
        -sign * (0.098 - dScap * 0.028),
        -0.02 - dScap * 0.04,
        -0.102,
      );
    }
  }

  root.updateMatrixWorld(true);

  for (const [arm, sign] of [
    [leftArm, 1],
    [rightArm, -1],
  ] as const) {
    _barWristTarget.set(sign * gripHalfWidth, wristY, wristZ);
    if (options.scapularOnly) {
      _barElbowPole.set(sign * 0.4, -0.78, -0.2);
    } else if (underhand) {
      _barElbowPole.set(sign * 0.24, -0.82, 0.52);
    } else {
      // Natural pulling line: elbows drive down, outward, and slightly forward
      _barElbowPole.set(
        sign * THREE.MathUtils.lerp(0.45, 0.58, Math.min(1, clampedPull)),
        -0.78,
        THREE.MathUtils.lerp(0.15, 0.34, Math.min(1, clampedPull)),
      );
    }
    solveArmIKToBar(rig, arm, sign, _barWristTarget, _barElbowPole, underhand);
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
      // Slow 4s controlled eccentric lower (0 -> 0.72), smooth press-up reset (0.72 -> 1.0) without snapping legs
      const tDown = p < 0.72 ? smooth(p / 0.72) : 1 - smooth((p - 0.72) / 0.28);
      posePushupBase(rig, tDown, { variant: 'strict' });
      phaseLabel = p < 0.72 ? 'Slow 4s controlled lower' : 'Controlled reset to top plank';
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
      posePullupHang(rig, 0.02 + breath * 0.018);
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
    case 'arm-swings': {
      // Standing tall; both arms swing smoothly from behind hips (-Z) forward & overhead (+Z -> up)
      const swing = wave; // 0 = back sweep, 1 = high overhead reach
      const shW = rig.dims.shoulderHalfWidth;
      pelvis.position.set(0, rig.dims.pelvisHeight, 0);
      lumbar.rotation.set(THREE.MathUtils.lerp(0.03, -0.02, swing), 0, 0);
      thoracic.rotation.set(THREE.MathUtils.lerp(0.02, -0.05, swing), 0, 0);
      leftLeg.hip.rotation.set(0, 0, 0.07);
      rightLeg.hip.rotation.set(0, 0, -0.07);
      const pitch = THREE.MathUtils.lerp(0.55, -2.55, swing);
      leftArm.shoulder.rotation.set(pitch, 0, 0.14);
      rightArm.shoulder.rotation.set(pitch, 0, -0.14);
      leftArm.elbow.rotation.set(-0.14, 0, 0);
      rightArm.elbow.rotation.set(-0.14, 0, 0);
      leftArm.scapula.position.set(shW, 0.365 + swing * 0.018, -0.005);
      rightArm.scapula.position.set(-shW, 0.365 + swing * 0.018, -0.005);
      highlightIntensity = 0.4 + 0.5 * swing;
      phaseLabel = swing > 0.5 ? 'Sweep overhead · ribs stacked' : 'Swing arms gently back';
      break;
    }
    case 'shoulder-shrugs': {
      // Standing tall, arms long at sides; scapulae elevate vertically, pause briefly, and depress cleanly
      let elevate = 0;
      if (p < 0.32) elevate = smooth(p / 0.32);
      else if (p < 0.52) elevate = 1;
      else if (p < 0.88) elevate = 1 - smooth((p - 0.52) / 0.36);
      else elevate = 0;
      const shW = rig.dims.shoulderHalfWidth;
      pelvis.position.set(0, rig.dims.pelvisHeight, 0);
      lumbar.rotation.set(breath * 0.012, 0, 0);
      leftLeg.hip.rotation.set(0, 0, 0.07);
      rightLeg.hip.rotation.set(0, 0, -0.07);
      const yLift = 0.355 + elevate * 0.055;
      leftArm.scapula.position.set(shW - elevate * 0.008, yLift, -0.005);
      rightArm.scapula.position.set(-shW + elevate * 0.008, yLift, -0.005);
      leftArm.scapulaPlate.position.set(-0.095, -0.02 + elevate * 0.045, -0.105);
      rightArm.scapulaPlate.position.set(0.095, -0.02 + elevate * 0.045, -0.105);
      leftArm.shoulder.rotation.set(0.02, 0, 0.08);
      rightArm.shoulder.rotation.set(0.02, 0, -0.08);
      leftArm.elbow.rotation.set(-0.08, 0, 0);
      rightArm.elbow.rotation.set(-0.08, 0, 0);
      highlightIntensity = 0.45 + 0.55 * elevate;
      phaseLabel =
        p >= 0.32 && p < 0.52
          ? 'Hold top · neck relaxed'
          : p < 0.32
            ? 'Lift shoulders smoothly'
            : 'Lower blades away from ears';
      break;
    }
    case 'short-dead-hang': {
      // Submaximal active hang: slight scapular depression so shoulders stay organized
      const dep = 0.55 + breath * 0.12;
      posePullupHang(rig, 0.0, { scapularOnly: true, scapDepress: dep });
      phaseLabel = 'Warm-up hang · stay fresh';
      highlightIntensity = 0.45 + 0.2 * (breath * 0.5 + 0.5);
      break;
    }
    case 'pause-negatives': {
      // 0..0.18 top hold (1.0), 0.18..0.38 lower to mid (0.52), 0.38..0.60 pause mid (0.52),
      // 0.60..0.82 lower to hang (0.0), 0.82..1.0 step reset back to top
      let tPull = 1.0;
      if (p < 0.18) {
        tPull = 1.0;
        phaseLabel = 'Hold chin over bar (2s)';
      } else if (p < 0.38) {
        tPull = THREE.MathUtils.lerp(1.0, 0.52, smooth((p - 0.18) / 0.2));
        phaseLabel = 'Lower slowly to mid-range';
      } else if (p < 0.6) {
        tPull = 0.52;
        phaseLabel = 'Pause steady at 90° (2s)';
      } else if (p < 0.82) {
        tPull = THREE.MathUtils.lerp(0.52, 0.0, smooth((p - 0.6) / 0.22));
        phaseLabel = 'Controlled lower to hang';
      } else {
        tPull = smooth((p - 0.82) / 0.18);
        phaseLabel = 'Step & reset at top';
      }
      posePullupHang(rig, tPull);
      highlightIntensity = p >= 0.38 && p < 0.6 ? 0.95 : 0.4 + 0.45 * tPull;
      break;
    }
    case 'explosive-pullup': {
      // Fast explosive ascent (0..0.24) slightly higher pull (1.08), brief crest (0.24..0.34), controlled lower (0.34..0.85), brief hang reset
      let tPull = 0;
      if (p < 0.24) {
        const u = p / 0.24;
        tPull = Math.min(1.06, (1 - Math.pow(1 - u, 2.4)) * 1.06);
        phaseLabel = 'Explode chest to bar';
      } else if (p < 0.34) {
        tPull = 1.06;
        phaseLabel = 'Peak clearance · stay strict';
      } else if (p < 0.84) {
        tPull = THREE.MathUtils.lerp(1.06, 0.0, smooth((p - 0.34) / 0.5));
        phaseLabel = 'Controlled lower to hang';
      } else {
        tPull = 0.0;
        phaseLabel = 'Set shoulders · reset';
      }
      posePullupHang(rig, tPull);
      highlightIntensity = Math.min(1, tPull);
      break;
    }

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
    case 'glute-bridge': {
      // Anatomically exact supine glute bridge:
      // - Shoulders, upper back & head stay SUPPORTED on the mat throughout
      // - Only pelvis/hips lift cleanly around the grounded shoulder pivot
      // - At top (2s hold): shoulders -> hips -> knees form a straight diagonal line
      // - Feet stay flat and planted hip-width apart; arms rest straight on mat beside body
      const holdWave =
        p < 0.24 ? smooth(p / 0.24) : p < 0.66 ? 1 : 1 - smooth((p - 0.66) / 0.34);
      const lift = holdWave;

      // Exact spine distance from pelvis origin (0,0,0) to shoulder/scapula pivot (0, 0.068+0.365, -0.005)
      const spineLen = 0.068 + 0.365;
      const shoulderAnchorY = 0.118; // Keeps upper-back/shoulder blades flush on mat (y ≈ 0.004)
      const shoulderAnchorZ = -0.44;
      const hipBaseY = 0.118; // Neutral supine resting pelvis height on mat
      const hipTopY = 0.312; // Straight diagonal line shoulders -> hips -> knees
      const hipY = THREE.MathUtils.lerp(hipBaseY, hipTopY, lift);
      const dy = Math.max(0, hipY - shoulderAnchorY);
      const elev = Math.asin(THREE.MathUtils.clamp(dy / spineLen, 0, 0.85));
      const pelvisZ = shoulderAnchorZ + Math.sqrt(Math.max(0.01, spineLen * spineLen - dy * dy));

      root.rotation.set(0, 0, 0);
      root.position.set(0, 0, 0);
      pelvis.position.set(0, hipY, pelvisZ);
      // Local +Y (spine) rotated by -PI/2 points along -Z; subtracting elev pitches shoulders DOWN to stay anchored on mat
      pelvis.rotation.set(-Math.PI / 2 - elev, 0, 0);
      // Neutral lumbar spine — zero lower-back arching
      lumbar.rotation.set(0, 0, 0);
      thoracic.rotation.set(0, 0, 0);
      // Counter-tilt neck so skull rests calmly on the mat above y = 0 (zero shoulder/foot lift)
      neck.rotation.set(elev * 1.15 + 0.16, 0, 0);
      // Arms rest naturally straight beside the body along +Z on the mat
      for (const [arm, sign] of [
        [leftArm, 1],
        [rightArm, -1],
      ] as const) {
        arm.shoulder.rotation.set(elev + 0.14, 0, sign * 0.22);
        arm.elbow.rotation.set(-0.04, 0, 0);
      }
      // Both feet remain flat and grounded hip-width apart (zero sliding)
      const footY = 0.004 + rig.dims.ankleToFloor;
      const footZ = 0.39;
      poseLegWorldIK(
        rig,
        leftLeg,
        new THREE.Vector3(0.105, footY, footZ),
        new THREE.Vector3(0.02, 0.98, 0.2),
        true,
      );
      poseLegWorldIK(
        rig,
        rightLeg,
        new THREE.Vector3(-0.105, footY, footZ),
        new THREE.Vector3(-0.02, 0.98, 0.2),
        true,
      );
      highlightIntensity = holdWave;
      phaseLabel =
        p < 0.24 ? 'Lift hips smoothly' : p < 0.66 ? 'Hold 2s glute squeeze' : 'Lower slowly to mat';
      break;
    }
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
      // True anatomical clamshell: hips stacked on mat, BOTH HEELS LOCKED TOGETHER, top knee opens cleanly upward
      const holdWave =
        p < 0.24 ? smooth(p / 0.24) : p < 0.66 ? 1 : 1 - smooth((p - 0.66) / 0.34);
      root.rotation.set(0, 0, Math.PI / 2);
      root.position.set(0.08, 0.17, -0.04);
      pelvis.position.set(0, 0, 0);
      // Bottom arm extends flat overhead along mat to support head (never dips downward!)
      rightArm.shoulder.rotation.set(0, 0, -Math.PI + 0.02);
      rightArm.elbow.rotation.set(-0.08, 0, 0);
      // Top arm rests gently on top hip to cue stacked pelvis
      leftArm.shoulder.rotation.set(0.08, 0, -0.34);
      leftArm.elbow.rotation.set(-0.92, 0, -0.32);
      // Right (bottom) leg bent resting flat on mat
      const heelZ = 0.02;
      const heelX = 0.66;
      poseLegWorldIK(
        rig,
        rightLeg,
        new THREE.Vector3(heelX, 0.085, heelZ),
        new THREE.Vector3(0.18, 0.02, 0.98),
        false,
      );
      // Left (top) heel stays TOUCHING bottom heel while top knee rotates smoothly open skyward (+Y)!
      const openAngle = holdWave * 0.96;
      poseLegWorldIK(
        rig,
        leftLeg,
        new THREE.Vector3(heelX, 0.145, heelZ),
        new THREE.Vector3(0.08, Math.sin(openAngle) * 0.96 + 0.06, Math.cos(openAngle)),
        false,
      );
      highlightIntensity = holdWave;
      phaseLabel =
        p < 0.24 ? 'Open top knee · heels together' : p < 0.66 ? 'Hold 2s at top' : 'Close smoothly with control';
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
      // Dynamic chest openers alternating left/right arm crossing cleanly in front of chest (zero torso clipping)
      const sweep = wave; // 0 = wide open chest, 1 = hug crossover in front
      const topSign = p < 0.5 ? 1 : -1;
      const shW = rig.dims.shoulderHalfWidth;
      pelvis.position.set(0, rig.dims.pelvisHeight, 0);
      lumbar.rotation.set(-0.04 * (1 - sweep) + 0.02 * sweep, 0, 0);
      thoracic.rotation.set(-0.05 * (1 - sweep), 0, 0);
      leftLeg.hip.rotation.set(0, 0, 0.09);
      rightLeg.hip.rotation.set(0, 0, -0.09);
      // Sweep arms smoothly from wide chest opener to front crossover using XYZ Euler order
      const crossForward = THREE.MathUtils.lerp(-0.18, -1.52, sweep);
      const crossSide = THREE.MathUtils.lerp(1.5, -0.34, sweep);
      const leftLift = topSign * sweep * 0.14;
      const rightLift = -topSign * sweep * 0.14;
      leftArm.shoulder.rotation.set(crossForward + leftLift, 0, crossSide, 'XYZ');
      rightArm.shoulder.rotation.set(crossForward + rightLift, 0, -crossSide, 'XYZ');
      // Soft elbow bend keeps forearms clearing chest & stacking cleanly (top arm slightly forward/higher)
      leftArm.elbow.rotation.set(-0.16 - sweep * (topSign > 0 ? 0.34 : 0.42), 0, 0);
      rightArm.elbow.rotation.set(-0.16 - sweep * (topSign < 0 ? 0.34 : 0.42), 0, 0);
      leftArm.scapula.position.set(shW + sweep * 0.018, 0.365, -0.005 + sweep * 0.016);
      rightArm.scapula.position.set(-shW - sweep * 0.018, 0.365, -0.005 + sweep * 0.016);
      highlightIntensity = 0.4 + 0.6 * (1 - sweep);
      phaseLabel = sweep < 0.45 ? 'Open chest wide · inhale' : 'Cross arms smoothly · exhale';
      break;
    }

    // ── 6. KNOCK KNEES (6 new + shared clamshell & glute-bridge) ─
    case 'butterfly-stretch': {
      // Seated upright on mat, SOLES PRESSED TOGETHER in front, knees wide & relaxing gently down
      const ease = 0.5 + 0.5 * Math.sin(p * Math.PI * 2 - Math.PI / 2);
      root.position.set(0, 0, 0);
      pelvis.position.set(0, 0.148, -0.08);
      lumbar.rotation.set(0.06 + breath * 0.02, 0, 0);
      thoracic.rotation.set(0.03, 0, 0);
      neck.rotation.set(-0.03, 0, 0);
      const kneeY = THREE.MathUtils.lerp(0.62, 0.34, ease);
      const footY = 0.094;
      const footZ = 0.34;
      poseLegWorldIK(
        rig,
        leftLeg,
        new THREE.Vector3(0.048, footY, footZ),
        new THREE.Vector3(0.88, kneeY, 0.12),
        false,
      );
      poseLegWorldIK(
        rig,
        rightLeg,
        new THREE.Vector3(-0.048, footY, footZ),
        new THREE.Vector3(-0.88, kneeY, 0.12),
        false,
      );
      // Tilt soles gently inward toward each other
      leftLeg.foot.ankle.rotation.set(0.18, -0.35, -0.58);
      rightLeg.foot.ankle.rotation.set(0.18, 0.35, 0.58);
      // Hands rest calmly on ankles/feet
      for (const [arm, sign] of [
        [leftArm, 1],
        [rightArm, -1],
      ] as const) {
        arm.shoulder.rotation.set(-0.82, -sign * 0.16, sign * 0.08);
        arm.elbow.rotation.set(-0.55, 0, 0);
      }
      highlightIntensity = 0.55 + ease * 0.35;
      phaseLabel = ease > 0.5 ? 'Exhale · let knees gently relax' : 'Tall spine · soles together';
      break;
    }
    case 'calf-ankle-mobility': {
      // Half-kneeling facing wall (wallFrontZ = 0.62): front foot FIXED FLAT, knee glides smoothly forward (no wall clipping!)
      const glide = wave;
      root.position.set(0, 0, 0);
      const pelvisZ = THREE.MathUtils.lerp(-0.16, 0.02, glide);
      const pelvisY = THREE.MathUtils.lerp(0.50, 0.46, glide);
      pelvis.position.set(0, pelvisY, pelvisZ);
      lumbar.rotation.set(0.03 + glide * 0.05, 0, 0);
      // Front (left) foot stays completely planted & level on mat at z = 0.25
      // Offset Y slightly to counter the rig lift from the grounded back knee radius
      poseLegWorldIK(
        rig,
        leftLeg,
        new THREE.Vector3(0.095, 0.042 - glide * 0.022, 0.25),
        new THREE.Vector3(0.0, 0.35, 0.94),
        true,
      );
      // Back (right) knee rests gently behind on mat while back ankle stays tucked up so toes never lift front foot
      poseLegWorldIK(
        rig,
        rightLeg,
        new THREE.Vector3(-0.095, 0.165, -0.50),
        new THREE.Vector3(0.0, -0.92, 0.39),
        false,
      );
      // Hands reach calmly forward toward wall with bent elbows (strictly < wallFrontZ = 0.61)
      for (const [arm, sign] of [
        [leftArm, 1],
        [rightArm, -1],
      ] as const) {
        arm.shoulder.rotation.set(-0.82 - glide * 0.06, 0, sign * 0.08);
        arm.elbow.rotation.set(THREE.MathUtils.lerp(-0.92, -1.26, glide), 0, 0);
      }
      highlightIntensity = 0.45 + glide * 0.48;
      phaseLabel = glide > 0.5 ? 'Glide knee forward · heel flat' : 'Smooth controlled return';
      break;
    }
    case 'towel-scrunches': {
      // Bare feet planted squarely on flat towel; toes curl gently to draw towel then relax
      root.position.set(0, 0, 0);
      pelvis.position.set(0, rig.dims.pelvisHeight, 0);
      const curl = wave;
      for (const leg of [leftLeg, rightLeg]) {
        leg.foot.bigToePivot.rotation.set(curl * 0.38, 0, 0);
        leg.foot.lesserToesPivot.rotation.set(curl * 0.44, 0, 0);
        leg.foot.archBridge.position.y = -rig.dims.ankleToFloor + 0.028 + curl * 0.018;
        leg.foot.archBridge.scale.set(1.2, 0.9 + curl * 0.28, 1.0 - curl * 0.06);
        leg.foot.archIndicator.scale.set(1, 0.8 + curl * 0.65, 1);
      }
      bandStretch = curl;
      highlightIntensity = 0.35 + curl * 0.6;
      phaseLabel = curl > 0.5 ? 'Curl toes gently · draw towel' : 'Relax toes flat on towel';
      break;
    }
    case 'side-lying-hip-abduction': {
      // Side-lying on mat, hips stacked vertically; bottom arm flat overhead, bottom leg bent for stability, TOP LEG STRAIGHT
      const lift =
        p < 0.32 ? smooth(p / 0.32) : p < 0.52 ? 1 : 1 - smooth((p - 0.52) / 0.48);
      root.rotation.set(0, 0, Math.PI / 2);
      root.position.set(0.06, 0.165, -0.04);
      pelvis.position.set(0, 0, 0);
      // Bottom arm extends flat overhead along mat to support head (never pushing hips off mat!)
      rightArm.shoulder.rotation.set(0, 0, -Math.PI + 0.02);
      rightArm.elbow.rotation.set(-0.08, 0, 0);
      // Top hand rests gently on top hip to cue stacked pelvis
      leftArm.shoulder.rotation.set(0.08, 0, -0.34);
      leftArm.elbow.rotation.set(-0.92, 0, -0.32);
      // Bottom (right) leg bent comfortably forward on mat
      poseLegWorldIK(
        rig,
        rightLeg,
        new THREE.Vector3(0.68, 0.088, 0.02),
        new THREE.Vector3(0.16, 0.02, 0.98),
        false,
      );
      // Top (left) leg completely straight, toes forward, smooth ~32° outer-hip abduction
      leftLeg.hip.rotation.set(0.04, 0, 0.02 + lift * 0.56);
      leftLeg.knee.rotation.set(0.0, 0, 0);
      leftLeg.foot.ankle.rotation.set(0.04, 0, 0);
      highlightIntensity = 0.35 + lift * 0.6;
      phaseLabel =
        p < 0.32 ? 'Lift straight top leg' : p < 0.52 ? 'Pause · hips stacked' : 'Slow controlled lower';
      break;
    }
    case 'wall-banded-squat': {
      // Back rests lightly along wall_back (z = -0.44); feet FIXED ahead on floor; knees track outward over middle toes
      const depth = wave;
      root.position.set(0, 0, 0);
      // Keep hip-to-ankle distance <= 0.84m even at top of wall squat so both feet stay flat on floor!
      const hipY = THREE.MathUtils.lerp(0.86, 0.58, depth);
      pelvis.position.set(0, hipY, -0.32);
      lumbar.rotation.set(0.02, 0, 0);
      const footY = 0.001 + rig.dims.ankleToFloor;
      const footZ = -0.02;
      const footX = 0.165;
      const kneeOut = 0.15 + depth * 0.17;
      poseLegWorldIK(
        rig,
        leftLeg,
        new THREE.Vector3(footX, footY, footZ),
        new THREE.Vector3(kneeOut, 0.2, 0.96),
        true,
      );
      poseLegWorldIK(
        rig,
        rightLeg,
        new THREE.Vector3(-footX, footY, footZ),
        new THREE.Vector3(-kneeOut, 0.2, 0.96),
        true,
      );
      // Arms gently forward/relaxed for balance
      leftArm.shoulder.rotation.set(-0.26 - depth * 0.48, 0, 0.14);
      rightArm.shoulder.rotation.set(-0.26 - depth * 0.48, 0, -0.14);
      leftArm.elbow.rotation.set(-0.48, 0, 0);
      rightArm.elbow.rotation.set(-0.48, 0, 0);
      // Compute exact world midpoint of distal thighs (above knees) for the mini resistance band!
      rig.root.updateMatrixWorld(true);
      leftLeg.hip.getWorldPosition(_kkHipW);
      leftLeg.knee.getWorldPosition(_kkKneeW);
      _kkThighL.copy(_kkHipW).lerp(_kkKneeW, 0.72);
      rightLeg.hip.getWorldPosition(_kkHipW);
      rightLeg.knee.getWorldPosition(_kkKneeW);
      _kkThighR.copy(_kkHipW).lerp(_kkKneeW, 0.72);
      bandStretch = depth;
      highlightIntensity = 0.4 + depth * 0.55;
      phaseLabel = depth > 0.5 ? 'Press knees out · steady depth' : 'Drive up evenly through heels';
      break;
    }
    case 'lateral-step-downs': {
      // Standing left foot planted FIXED on step_box (top y = 0.14m, x = 0.16); free right heel lowers softly beside box
      const drop = wave;
      const boxH = props.anchors.stepBoxHeight;
      const standingAnkleY = boxH + rig.dims.ankleToFloor + 0.002;
      const pelvisY = THREE.MathUtils.lerp(rig.dims.pelvisHeight + boxH, rig.dims.pelvisHeight + boxH - 0.135, drop);
      root.position.set(0, 0, 0);
      pelvis.position.set(0.05, pelvisY, -drop * 0.08);
      // Level pelvis (zero hip drop or collapse)
      lumbar.rotation.set(drop * 0.14, 0, 0);
      // Left standing foot locked squarely on top of step_box; knee tracks straight over middle toes
      poseLegWorldIK(
        rig,
        leftLeg,
        new THREE.Vector3(props.anchors.stepBoxX, standingAnkleY, 0.0),
        new THREE.Vector3(0.08, 0.22, 0.96),
        true,
      );
      // Right free leg lowers smoothly beside the box for a gentle heel tap near y = 0.005
      const freeAnkleY = THREE.MathUtils.lerp(standingAnkleY - 0.01, rig.dims.ankleToFloor + 0.015, drop);
      poseLegWorldIK(
        rig,
        rightLeg,
        new THREE.Vector3(-0.11, freeAnkleY, drop * 0.08),
        new THREE.Vector3(-0.04, 0.1, 0.99),
        false,
      );
      rightLeg.foot.ankle.rotation.set(-0.18 * drop, 0, 0);
      // Arms gently forward/wide for calm balance
      leftArm.shoulder.rotation.set(-0.32 - drop * 0.2, 0, 0.22);
      rightArm.shoulder.rotation.set(-0.32 - drop * 0.2, 0, -0.22);
      leftArm.elbow.rotation.set(-0.42, 0, 0);
      rightArm.elbow.rotation.set(-0.42, 0, 0);
      highlightIntensity = 0.4 + drop * 0.55;
      phaseLabel = drop > 0.5 ? 'Soft heel tap · knee aligned' : 'Drive up · level hips';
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
    const miniBandPose =
      exerciseId === 'wall-banded-squat'
        ? {
            x: (_kkThighL.x + _kkThighR.x) * 0.5,
            y: (_kkThighL.y + _kkThighR.y) * 0.5,
            z: (_kkThighL.z + _kkThighR.z) * 0.5,
            spanX: Math.abs(_kkThighL.x - _kkThighR.x),
            tiltX: -wave * 0.48,
          }
        : undefined;
    props.setPreset(spec.props, bandStretch, miniBandPose);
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
