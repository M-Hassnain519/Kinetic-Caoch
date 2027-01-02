import * as THREE from 'three';
import type { PropPresetKey } from '../../data/exercise3dRegistry';
import { disposeObjectTree } from './humanRig';

/**
 * Procedural PBR exercise equipment & studio props seated flush on y = 0.
 * Zero external files/downloads — 100% offline PWA compatible.
 */

export interface MiniBandPose {
  x: number;
  y: number;
  z: number;
  spanX: number;
  tiltX: number;
}

export interface ExerciseProps {
  group: THREE.Group;
  setPreset: (keys: PropPresetKey[], bandStretch?: number, miniBandPose?: MiniBandPose) => void;
  dispose: () => void;
  /** Exact anchor coordinates for animation coupling */
  anchors: {
    pullupBarY: number;
    pullupBarZ: number;
    lowBarY: number;
    lowBarZ: number;
    wallFrontZ: number;
    wallBackZ: number;
    benchHighHeight: number;
    benchHighZ: number;
    benchLowHeight: number;
    benchLowZ: number;
    towelAnchorPos: THREE.Vector3;
    bandAnchorLeft: THREE.Vector3;
    stepBoxHeight: number;
    stepBoxX: number;
  };
}

function makeMatTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#334155';
    ctx.fillRect(0, 0, w, h);
    // Subtle ribbed yoga-mat texture
    ctx.fillStyle = '#3E4F65';
    for (let y = 0; y < h; y += 6) {
      ctx.fillRect(0, y, w, 2);
    }
    // Clean alignment centerline
    ctx.strokeStyle = 'rgba(45, 212, 191, 0.28)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(w / 2, 18);
    ctx.lineTo(w / 2, h - 18);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(28, h / 2);
    ctx.lineTo(w - 28, h / 2);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function makeWoodTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#8F7356';
    ctx.fillRect(0, 0, 256, 128);
    for (let i = 0; i < 28; i += 1) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(65, 48, 32, 0.14)' : 'rgba(182, 151, 118, 0.12)';
      ctx.fillRect(0, (i * 128) / 28, 256, 3 + (i % 3));
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function makeWallTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#DCE2E0';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(100, 116, 114, 0.12)';
    ctx.lineWidth = 2;
    for (let y = 0; y < 256; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y);
      ctx.stroke();
    }
    for (let x = 0; x < 256; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 256);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createExerciseProps(maxAnisotropy: number): ExerciseProps {
  const group = new THREE.Group();
  group.name = 'exercise_props';

  const textures: THREE.Texture[] = [];
  const matTex = makeMatTexture(maxAnisotropy);
  const woodTex = makeWoodTexture(maxAnisotropy);
  const wallTex = makeWallTexture(maxAnisotropy);
  textures.push(matTex, woodTex, wallTex);

  // Shared PBR Materials with clear roughness contrast
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x2a3136,
    roughness: 0.34,
    metalness: 0.85,
  });
  const knurledGripMat = new THREE.MeshStandardMaterial({
    color: 0x1e2529,
    roughness: 0.58,
    metalness: 0.72,
  });
  const matBodyMat = new THREE.MeshStandardMaterial({
    map: matTex,
    roughness: 0.86,
    metalness: 0.02,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    map: woodTex,
    roughness: 0.62,
    metalness: 0.04,
  });
  const wallMat = new THREE.MeshStandardMaterial({
    map: wallTex,
    roughness: 0.9,
    metalness: 0.0,
  });
  const bandMat = new THREE.MeshStandardMaterial({
    color: 0x0d9488,
    roughness: 0.52,
    metalness: 0.02,
  });
  const towelMat = new THREE.MeshStandardMaterial({
    color: 0xe6ecea,
    roughness: 0.92,
    metalness: 0.0,
  });
  const guideMat = new THREE.MeshStandardMaterial({
    color: 0x14b8a6,
    roughness: 0.35,
    metalness: 0.1,
    transparent: true,
    opacity: 0.65,
  });

  const materials = [steelMat, knurledGripMat, matBodyMat, woodMat, wallMat, bandMat, towelMat, guideMat];

  const anchors = {
    pullupBarY: 2.12,
    pullupBarZ: 0.0,
    lowBarY: 0.92,
    lowBarZ: 0.0,
    wallFrontZ: 0.62,
    wallBackZ: -0.44,
    benchHighHeight: 0.48,
    benchHighZ: 0.52,
    benchLowHeight: 0.36,
    benchLowZ: -0.78,
    towelAnchorPos: new THREE.Vector3(0, 1.15, 0.72),
    bandAnchorLeft: new THREE.Vector3(0.75, 1.0, 0.05),
    stepBoxHeight: 0.14,
    stepBoxX: 0.16,
  };

  // ── 1. Exercise Mat (top flush near y = 0.001 so barefoot toes are completely visible) ─
  const matGroup = new THREE.Group();
  const matMesh = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.008, 1.98), matBodyMat);
  matMesh.position.set(0, -0.001, 0);
  matMesh.receiveShadow = true;
  matGroup.add(matMesh);
  group.add(matGroup);

  // ── 2. Front Wall (wall push-ups) ─────────────────────────────
  const wallGroup = new THREE.Group();
  const wallPanel = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.1, 0.09), wallMat);
  wallPanel.position.set(0, 1.05, anchors.wallFrontZ + 0.045);
  wallPanel.receiveShadow = true;
  wallPanel.castShadow = true;
  const baseboard = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.1, 0.11), steelMat);
  baseboard.position.set(0, 0.05, anchors.wallFrontZ + 0.045);
  wallGroup.add(wallPanel, baseboard);
  group.add(wallGroup);

  // ── 3. Back Wall (wall sit) ───────────────────────────────────
  const wallBackGroup = new THREE.Group();
  const wallBackPanel = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.1, 0.09), wallMat);
  wallBackPanel.position.set(0, 1.05, anchors.wallBackZ - 0.045);
  wallBackPanel.receiveShadow = true;
  wallBackPanel.castShadow = true;
  const backBase = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.1, 0.11), steelMat);
  backBase.position.set(0, 0.05, anchors.wallBackZ - 0.045);
  wallBackGroup.add(wallBackPanel, backBase);
  group.add(wallBackGroup);

  // ── 4. Sturdy High Bench / Box (incline push-up) ──────────────
  const benchHighGroup = new THREE.Group();
  const bhTop = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.055, 0.42), woodMat);
  bhTop.position.set(0, anchors.benchHighHeight - 0.0275, anchors.benchHighZ);
  bhTop.castShadow = true;
  bhTop.receiveShadow = true;
  benchHighGroup.add(bhTop);
  for (const sx of [-0.38, 0.38]) {
    for (const sz of [-0.14, 0.14]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.055, anchors.benchHighHeight - 0.055, 0.055), steelMat);
      leg.position.set(sx, (anchors.benchHighHeight - 0.055) / 2, anchors.benchHighZ + sz);
      leg.castShadow = true;
      benchHighGroup.add(leg);
    }
  }
  group.add(benchHighGroup);

  // ── 5. Low Step / Bench (decline push-up) ─────────────────────
  const benchLowGroup = new THREE.Group();
  const blTop = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.05, 0.38), woodMat);
  blTop.position.set(0, anchors.benchLowHeight - 0.025, anchors.benchLowZ);
  blTop.castShadow = true;
  blTop.receiveShadow = true;
  benchLowGroup.add(blTop);
  for (const sx of [-0.34, 0.34]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, anchors.benchLowHeight - 0.05, 0.34), steelMat);
    leg.position.set(sx, (anchors.benchLowHeight - 0.05) / 2, anchors.benchLowZ);
    leg.castShadow = true;
    benchLowGroup.add(leg);
  }
  group.add(benchLowGroup);

  // ── 6. Overhead Pull-up Frame & Bar ───────────────────────────
  const pullupBarGroup = new THREE.Group();
  const postGeo = new THREE.BoxGeometry(0.055, anchors.pullupBarY + 0.06, 0.055);
  const footGeo = new THREE.BoxGeometry(0.08, 0.04, 0.92);
  for (const sx of [-0.64, 0.64]) {
    const post = new THREE.Mesh(postGeo, steelMat);
    post.position.set(sx, (anchors.pullupBarY + 0.06) / 2, anchors.pullupBarZ);
    post.castShadow = true;
    pullupBarGroup.add(post);

    const foot = new THREE.Mesh(footGeo, steelMat);
    foot.position.set(sx, 0.02, anchors.pullupBarZ);
    foot.receiveShadow = true;
    pullupBarGroup.add(foot);
  }
  const barMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.32, 18), knurledGripMat);
  barMesh.rotation.z = Math.PI / 2;
  barMesh.position.set(0, anchors.pullupBarY, anchors.pullupBarZ);
  barMesh.castShadow = true;
  pullupBarGroup.add(barMesh);
  group.add(pullupBarGroup);

  // ── 7. Resistance Assist Band (pull-up assist) ────────────────
  const pullupBandGroup = new THREE.Group();
  const assistBandGeo = new THREE.BoxGeometry(0.032, 1.0, 0.008);
  const assistBandL = new THREE.Mesh(assistBandGeo, bandMat);
  const assistBandR = new THREE.Mesh(assistBandGeo, bandMat);
  const assistFootLoop = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.011, 8, 18), bandMat);
  assistFootLoop.rotation.x = Math.PI / 2;
  pullupBandGroup.add(assistBandL, assistBandR, assistFootLoop);
  group.add(pullupBandGroup);

  // ── 8. Pull-up Step Box (for top hold / negatives) ────────────
  const pullupStepGroup = new THREE.Group();
  const stepBox = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.34, 0.34), woodMat);
  stepBox.position.set(0.32, 0.17, -0.44);
  stepBox.castShadow = true;
  stepBox.receiveShadow = true;
  pullupStepGroup.add(stepBox);
  group.add(pullupStepGroup);

  // ── 9. Low Bar (inverted row) ─────────────────────────────────
  const lowBarGroup = new THREE.Group();
  const lowPostGeo = new THREE.BoxGeometry(0.048, anchors.lowBarY + 0.04, 0.048);
  for (const sx of [-0.62, 0.62]) {
    const lp = new THREE.Mesh(lowPostGeo, steelMat);
    lp.position.set(sx, (anchors.lowBarY + 0.04) / 2, anchors.lowBarZ);
    lp.castShadow = true;
    lowBarGroup.add(lp);

    const lf = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.035, 0.72), steelMat);
    lf.position.set(sx, 0.0175, anchors.lowBarZ);
    lf.receiveShadow = true;
    lowBarGroup.add(lf);
  }
  const lowBarMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.28, 18), knurledGripMat);
  lowBarMesh.rotation.z = Math.PI / 2;
  lowBarMesh.position.set(0, anchors.lowBarY, anchors.lowBarZ);
  lowBarMesh.castShadow = true;
  lowBarGroup.add(lowBarMesh);
  group.add(lowBarGroup);

  // ── 10. Doorframe & Towel Anchor (doorway towel row) ──────────
  const towelGroup = new THREE.Group();
  const jambL = new THREE.Mesh(new THREE.BoxGeometry(0.11, 2.05, 0.11), woodMat);
  jambL.position.set(-0.46, 1.025, anchors.towelAnchorPos.z);
  const jambR = new THREE.Mesh(new THREE.BoxGeometry(0.11, 2.05, 0.11), woodMat);
  jambR.position.set(0.46, 1.025, anchors.towelAnchorPos.z);
  const header = new THREE.Mesh(new THREE.BoxGeometry(1.03, 0.1, 0.11), woodMat);
  header.position.set(0, 2.02, anchors.towelAnchorPos.z);
  const handleBar = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.04, 0.04), steelMat);
  handleBar.position.set(0, anchors.towelAnchorPos.y, anchors.towelAnchorPos.z - 0.03);
  const towelStrap = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.56, 10), towelMat);
  towelStrap.rotation.x = Math.PI / 2;
  towelStrap.position.set(0, anchors.towelAnchorPos.y - 0.04, anchors.towelAnchorPos.z - 0.3);
  towelGroup.add(jambL, jambR, header, handleBar, towelStrap);
  group.add(towelGroup);

  // ── 11. External Rotation Resistance Band ─────────────────────
  const bandRotateGroup = new THREE.Group();
  const rotPost = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 1.45, 12), steelMat);
  rotPost.position.set(anchors.bandAnchorLeft.x, 0.725, anchors.bandAnchorLeft.z);
  rotPost.castShadow = true;
  const rotBand = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.028, 0.008), bandMat);
  rotBand.position.set(0.42, 1.02, 0.12);
  bandRotateGroup.add(rotPost, rotBand);
  group.add(bandRotateGroup);

  // ── 12. Knee Tracking Alignment Line (vertical guide) ─────────
  const alignGuideGroup = new THREE.Group();
  const line = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1.02, 8), guideMat);
  line.position.set(0.115, 0.51, 0.19);
  const dotTop = new THREE.Mesh(new THREE.SphereGeometry(0.018, 12, 10), guideMat);
  dotTop.position.set(0.115, 0.52, 0.19);
  const floorMark = new THREE.Mesh(new THREE.RingGeometry(0.06, 0.085, 24), guideMat);
  floorMark.rotation.x = -Math.PI / 2;
  floorMark.position.set(0.115, 0.016, 0.08);
  alignGuideGroup.add(line, dotTop, floorMark);
  group.add(alignGuideGroup);

  // ── 13. Flat Towel on Mat (towel scrunches — centered squarely beneath bare feet) ─
  const towelFlatGroup = new THREE.Group();
  const towelBase = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.006, 0.44), towelMat);
  towelBase.position.set(0, 0.003, 0.12);
  towelBase.receiveShadow = true;
  const towelFold1 = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.009, 0.045), towelMat);
  towelFold1.position.set(0, 0.005, 0.21);
  const towelFold2 = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.009, 0.042), towelMat);
  towelFold2.position.set(0, 0.005, 0.27);
  const towelEdge = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.007, 0.02), guideMat);
  towelEdge.position.set(0, 0.004, 0.33);
  towelFlatGroup.add(towelBase, towelFold1, towelFold2, towelEdge);
  group.add(towelFlatGroup);

  // ── 14. Mini Resistance Band Loop (wall banded squat) ────────
  const miniBandGroup = new THREE.Group();
  const miniBandLoop = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.014, 10, 32), bandMat);
  miniBandLoop.rotation.x = Math.PI / 2;
  miniBandLoop.scale.set(1.28, 0.62, 1.0);
  miniBandLoop.position.set(0, 0.56, 0.05);
  miniBandLoop.castShadow = true;
  miniBandGroup.add(miniBandLoop);
  group.add(miniBandGroup);

  // ── 15. Low Sturdy Step Box (lateral step-downs) ─────────────
  const stepBoxGroup = new THREE.Group();
  const stepTop = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.032, 0.42), woodMat);
  stepTop.position.set(anchors.stepBoxX, anchors.stepBoxHeight - 0.016, 0.0);
  stepTop.castShadow = true;
  stepTop.receiveShadow = true;
  const stepBase = new THREE.Mesh(new THREE.BoxGeometry(0.34, anchors.stepBoxHeight - 0.032, 0.4), steelMat);
  stepBase.position.set(anchors.stepBoxX, (anchors.stepBoxHeight - 0.032) / 2, 0.0);
  stepBase.castShadow = true;
  stepBase.receiveShadow = true;
  stepBoxGroup.add(stepTop, stepBase);
  group.add(stepBoxGroup);

  const presetMap: Record<Exclude<PropPresetKey, 'none'>, THREE.Object3D[]> = {
    mat: [matGroup],
    wall: [wallGroup],
    wall_back: [wallBackGroup],
    bench_high: [benchHighGroup],
    bench_low: [benchLowGroup],
    pullup_bar: [pullupBarGroup],
    pullup_band: [pullupBarGroup, pullupBandGroup],
    pullup_step: [pullupBarGroup, pullupStepGroup],
    low_bar: [lowBarGroup],
    towel_anchor: [towelGroup],
    band_rotate: [bandRotateGroup],
    align_guide: [alignGuideGroup],
    towel_flat: [towelFlatGroup],
    mini_band_knees: [miniBandGroup],
    step_box: [stepBoxGroup],
  };

  const allSubgroups = [
    matGroup,
    wallGroup,
    wallBackGroup,
    benchHighGroup,
    benchLowGroup,
    pullupBarGroup,
    pullupBandGroup,
    pullupStepGroup,
    lowBarGroup,
    towelGroup,
    bandRotateGroup,
    alignGuideGroup,
    towelFlatGroup,
    miniBandGroup,
    stepBoxGroup,
  ];

  const setPreset = (keys: PropPresetKey[], bandStretch = 0.5, miniBandPose?: MiniBandPose) => {
    for (const sub of allSubgroups) sub.visible = false;
    for (const key of keys) {
      if (key === 'none') continue;
      const list = presetMap[key];
      if (list) {
        for (const obj of list) obj.visible = true;
      }
    }

    // Dynamic band stretch for band-assisted pull-up (0 = lowest foot / max stretch, 1 = top / short)
    if (pullupBandGroup.visible) {
      const footY = THREE.MathUtils.lerp(0.22, 0.86, bandStretch);
      const len = Math.max(0.45, anchors.pullupBarY - footY);
      assistBandL.position.set(-0.085, footY + len / 2, anchors.pullupBarZ);
      assistBandL.scale.set(1, len, 1);
      assistBandR.position.set(0.085, footY + len / 2, anchors.pullupBarZ);
      assistBandR.scale.set(1, len, 1);
      assistFootLoop.position.set(0, footY + 0.02, anchors.pullupBarZ);
    }

    // Dynamic band stretch for external rotation
    if (bandRotateGroup.visible) {
      const s = THREE.MathUtils.lerp(0.75, 1.32, bandStretch);
      rotBand.scale.set(s, 1, 1);
      rotBand.position.set(anchors.bandAnchorLeft.x - (0.65 * s) / 2, 1.01, 0.14 + bandStretch * 0.05);
      rotBand.rotation.y = THREE.MathUtils.lerp(-0.18, 0.12, bandStretch);
    }

    // Towel strap gentle tension lean
    if (towelGroup.visible) {
      towelStrap.scale.set(1, THREE.MathUtils.lerp(0.85, 1.25, bandStretch), 1);
      towelStrap.position.z = anchors.towelAnchorPos.z - THREE.MathUtils.lerp(0.24, 0.36, bandStretch);
    }

    // Flat towel gentle bunching ripple for towel scrunches (folds sit directly beneath toes)
    if (towelFlatGroup.visible) {
      towelFold1.scale.set(1, THREE.MathUtils.lerp(0.8, 2.25, bandStretch), 1);
      towelFold1.position.y = 0.005 + bandStretch * 0.008;
      towelFold1.position.z = THREE.MathUtils.lerp(0.22, 0.16, bandStretch);
      towelFold2.scale.set(1, THREE.MathUtils.lerp(0.75, 1.95, bandStretch), 1);
      towelFold2.position.y = 0.005 + bandStretch * 0.006;
      towelFold2.position.z = THREE.MathUtils.lerp(0.28, 0.21, bandStretch);
      towelEdge.position.z = THREE.MathUtils.lerp(0.33, 0.26, bandStretch);
    }

    // Mini resistance band loop wraps snugly around actual thighs above the knees
    if (miniBandGroup.visible) {
      if (miniBandPose) {
        miniBandLoop.position.set(miniBandPose.x, miniBandPose.y, miniBandPose.z);
        miniBandLoop.rotation.set(Math.PI / 2 + miniBandPose.tiltX, 0, 0);
        const halfSpan = Math.max(0.14, miniBandPose.spanX * 0.5 + 0.055);
        miniBandLoop.scale.set(halfSpan / 0.145, 0.56, 1.0);
      } else {
        miniBandLoop.position.set(
          0,
          THREE.MathUtils.lerp(0.57, 0.50, bandStretch),
          THREE.MathUtils.lerp(-0.18, 0.02, bandStretch),
        );
        miniBandLoop.rotation.set(Math.PI / 2, 0, 0);
        miniBandLoop.scale.set(
          THREE.MathUtils.lerp(1.26, 1.48, bandStretch),
          THREE.MathUtils.lerp(0.62, 0.82, bandStretch),
          1.0,
        );
      }
    }
  };

  setPreset(['none']);

  const dispose = () => {
    disposeObjectTree(group, false);
    textures.forEach((t) => t.dispose());
    materials.forEach((m) => m.dispose());
  };

  return { group, setPreset, dispose, anchors };
}
