import * as THREE from 'three';
import type { HighlightGroup } from '../../data/exercise3dRegistry';

/**
 * Procedural PBR Material & Anatomical Articulated Human Rig for Kinetic Coach.
 *
 * Design notes:
 * - Zero external network / .glb dependencies (100% offline PWA capable).
 * - Sculpted multi-part silhouette using LatheGeometry + ExtrudeGeometry (never stick figures).
 * - Neutral, inclusive athletic presentation: slate-charcoal compression top & shorts,
 *   warm matte neutral anatomical shell, subtle emerald-teal athletic footwear & joint trims.
 * - Adjacent materials vary roughness by >= 0.25 for crisp PBR light response.
 * - Includes dedicated left/right scapular plates (for true protraction/retraction/depression),
 *   elbow carrying-angle pivot, pronation/supination wrist pivot, medial foot arch dome mesh,
 *   and independent big-toe / lesser-toes hinged pivots.
 */

export interface HumanMaterials {
  skin: THREE.MeshStandardMaterial;
  shirt: THREE.MeshStandardMaterial;
  shorts: THREE.MeshStandardMaterial;
  shoe: THREE.MeshStandardMaterial;
  accentJoint: THREE.MeshStandardMaterial;
  hairCap: THREE.MeshStandardMaterial;
  highlightSkin: THREE.MeshStandardMaterial;
  highlightShirt: THREE.MeshStandardMaterial;
  highlightFoot: THREE.MeshStandardMaterial;
  textures: THREE.Texture[];
  dispose: () => void;
}

function makeWeaveTexture(baseHex: string, lineHex: string, repeatX: number, repeatY: number): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = lineHex;
    ctx.lineWidth = 1;
    for (let i = 0; i < size; i += 8) {
      ctx.beginPath();
      ctx.moveTo(0, i + 0.5);
      ctx.lineTo(size, i + 0.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(i + 0.5, 0);
      ctx.lineTo(i + 0.5, size);
      ctx.stroke();
    }
    // Subtle diagonal rib
    ctx.globalAlpha = 0.25;
    for (let i = -size; i < size * 2; i += 16) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + size, size);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createHumanMaterials(maxAnisotropy: number): HumanMaterials {
  const shirtTex = makeWeaveTexture('#2E3A38', '#3B4A47', 4, 4);
  const shortsTex = makeWeaveTexture('#1E2625', '#2A3533', 3, 3);
  shirtTex.anisotropy = maxAnisotropy;
  shortsTex.anisotropy = maxAnisotropy;

  const skin = new THREE.MeshStandardMaterial({
    color: 0xc9b5a3,
    roughness: 0.56,
    metalness: 0.02,
  });
  const shirt = new THREE.MeshStandardMaterial({
    map: shirtTex,
    color: 0xdbe6e3,
    roughness: 0.88,
    metalness: 0.02,
  });
  const shorts = new THREE.MeshStandardMaterial({
    map: shortsTex,
    color: 0xd0dad7,
    roughness: 0.85,
    metalness: 0.04,
  });
  const shoe = new THREE.MeshStandardMaterial({
    color: 0x0f766e,
    roughness: 0.42,
    metalness: 0.08,
  });
  const accentJoint = new THREE.MeshStandardMaterial({
    color: 0x14b8a6,
    roughness: 0.3,
    metalness: 0.22,
  });
  const hairCap = new THREE.MeshStandardMaterial({
    color: 0x262a2a,
    roughness: 0.82,
    metalness: 0.04,
  });

  // Subtle biomechanics highlight materials (shifted toward calm emerald-teal)
  const highlightSkin = skin.clone();
  const highlightShirt = shirt.clone();
  const highlightFoot = skin.clone();

  const textures = [shirtTex, shortsTex];
  return {
    skin,
    shirt,
    shorts,
    shoe,
    accentJoint,
    hairCap,
    highlightSkin,
    highlightShirt,
    highlightFoot,
    textures,
    dispose: () => {
      textures.forEach((t) => t.dispose());
      skin.dispose();
      shirt.dispose();
      shorts.dispose();
      shoe.dispose();
      accentJoint.dispose();
      hairCap.dispose();
      highlightSkin.dispose();
      highlightShirt.dispose();
      highlightFoot.dispose();
    },
  };
}

function makeSculptedLimb(
  length: number,
  topR: number,
  midR: number,
  botR: number,
  radialSegments = 18,
  bellyT = 0.36,
): THREE.LatheGeometry {
  // Extends downward from y=0 to y=-length so joint pivot is cleanly at origin (0,0,0)
  const pts: THREE.Vector2[] = [];
  const steps = 10;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const y = -t * length;
    let r: number;
    if (t <= bellyT) {
      const k = Math.sin((t / bellyT) * (Math.PI / 2));
      r = THREE.MathUtils.lerp(topR, midR, k);
    } else {
      const k = (t - bellyT) / (1 - bellyT);
      r = THREE.MathUtils.lerp(midR, botR, k * k * (3 - 2 * k));
    }
    // Slight tapered end cap rounding
    if (i === 0) r *= 0.82;
    if (i === steps) r *= 0.78;
    pts.push(new THREE.Vector2(Math.max(0.004, r), y));
  }
  const geo = new THREE.LatheGeometry(pts, radialSegments);
  geo.computeVertexNormals();
  return geo;
}

function makeHandGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.032, 0);
  shape.lineTo(0.032, 0);
  shape.quadraticCurveTo(0.04, -0.045, 0.032, -0.095);
  shape.quadraticCurveTo(0, -0.112, -0.032, -0.095);
  shape.quadraticCurveTo(-0.04, -0.045, -0.032, 0);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.022,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.006,
    bevelSegments: 2,
    curveSegments: 8,
  });
  geo.translate(0, 0, -0.011);
  geo.computeVertexNormals();
  return geo;
}

function makeTorsoGeometry(): THREE.LatheGeometry {
  // Extends upward from pelvis waist joint (y = 0) to base of neck (y = 0.45)
  const profile: [number, number][] = [
    [0.112, 0.0],
    [0.122, 0.08],
    [0.138, 0.18],
    [0.156, 0.28],
    [0.168, 0.36],
    [0.148, 0.42],
    [0.068, 0.45],
  ];
  const pts = profile.map(([x, y]) => new THREE.Vector2(x, y));
  const geo = new THREE.LatheGeometry(pts, 24);
  geo.scale(1.16, 1, 0.72); // Athletic wider shoulders than chest depth
  geo.computeVertexNormals();
  return geo;
}

function makePelvisGeometry(): THREE.LatheGeometry {
  const profile: [number, number][] = [
    [0.105, -0.105],
    [0.146, -0.055],
    [0.148, 0.01],
    [0.132, 0.065],
    [0.114, 0.085],
  ];
  const pts = profile.map(([x, y]) => new THREE.Vector2(x, y));
  const geo = new THREE.LatheGeometry(pts, 22);
  geo.scale(1.16, 1, 0.8);
  geo.computeVertexNormals();
  return geo;
}

function makeHeadGeometry(): THREE.LatheGeometry {
  const profile: [number, number][] = [
    [0.015, 0.0],
    [0.058, 0.025],
    [0.08, 0.07],
    [0.09, 0.125],
    [0.091, 0.165],
    [0.074, 0.205],
    [0.036, 0.226],
    [0.004, 0.232],
  ];
  const pts = profile.map(([x, y]) => new THREE.Vector2(x, y));
  const geo = new THREE.LatheGeometry(pts, 22);
  geo.scale(0.92, 1, 1.06); // Natural skull front-back depth
  geo.computeVertexNormals();
  return geo;
}

export interface FootRig {
  ankle: THREE.Group;
  heelMesh: THREE.Mesh;
  archBridge: THREE.Mesh;
  forefootPivot: THREE.Group;
  bigToePivot: THREE.Group;
  lesserToesPivot: THREE.Group;
  archIndicator: THREE.Mesh;
}

export interface ArmRig {
  scapula: THREE.Group;
  scapulaPlate: THREE.Mesh;
  shoulder: THREE.Group;
  upperArmMesh: THREE.Mesh;
  elbow: THREE.Group;
  forearmMesh: THREE.Mesh;
  wrist: THREE.Group;
  handMesh: THREE.Mesh;
}

export interface LegRig {
  hip: THREE.Group;
  thighMesh: THREE.Mesh;
  knee: THREE.Group;
  kneeCap: THREE.Mesh;
  shinMesh: THREE.Mesh;
  foot: FootRig;
}

export interface HumanRig {
  root: THREE.Group;
  pelvis: THREE.Group;
  lumbar: THREE.Group;
  thoracic: THREE.Group;
  neck: THREE.Group;
  head: THREE.Group;
  leftArm: ArmRig;
  rightArm: ArmRig;
  leftLeg: LegRig;
  rightLeg: LegRig;
  materials: HumanMaterials;
  /** Exact anatomical segment lengths in meters (~1.75m athlete) */
  dims: {
    pelvisHeight: number;
    hipHalfWidth: number;
    shoulderHalfWidth: number;
    shoulderHeightFromPelvis: number;
    upperArmLen: number;
    forearmLen: number;
    thighLen: number;
    shinLen: number;
    ankleToFloor: number;
  };
  applyHighlight: (group: HighlightGroup, intensity: number) => void;
  resetPose: () => void;
  dispose: () => void;
}

function setShadow(obj: THREE.Object3D, cast = true, receive = true) {
  obj.castShadow = cast;
  obj.receiveShadow = receive;
}

/**
 * Build the complete articulated, multi-part sculpted human rig facing +Z in neutral standing pose.
 * Right side = -X, Left side = +X (so from front camera at +Z, viewer sees left/right naturally).
 */
export function buildHumanRig(maxAnisotropy: number): HumanRig {
  const materials = createHumanMaterials(maxAnisotropy);
  const root = new THREE.Group();
  root.name = 'kinetic_human_rig';

  const dims = {
    pelvisHeight: 0.983,
    hipHalfWidth: 0.095,
    shoulderHalfWidth: 0.212,
    shoulderHeightFromPelvis: 0.44,
    upperArmLen: 0.29,
    forearmLen: 0.26,
    thighLen: 0.43,
    shinLen: 0.42,
    ankleToFloor: 0.082,
  };

  // Pelvis root
  const pelvis = new THREE.Group();
  pelvis.name = 'pelvis';
  pelvis.position.set(0, dims.pelvisHeight, 0);
  root.add(pelvis);

  const pelvisMesh = new THREE.Mesh(makePelvisGeometry(), materials.shorts);
  setShadow(pelvisMesh);
  pelvis.add(pelvisMesh);

  // Waistband accent ring for clear hip alignment readability
  const waistGeo = new THREE.TorusGeometry(0.128, 0.014, 10, 28);
  waistGeo.rotateX(Math.PI / 2);
  waistGeo.scale(1.13, 1, 0.77);
  const waistBand = new THREE.Mesh(waistGeo, materials.accentJoint);
  waistBand.position.set(0, 0.072, 0);
  setShadow(waistBand, false, true);
  pelvis.add(waistBand);

  // Lumbar spine pivot
  const lumbar = new THREE.Group();
  lumbar.name = 'lumbar';
  lumbar.position.set(0, 0.068, 0);
  pelvis.add(lumbar);

  // Thoracic torso pivot
  const thoracic = new THREE.Group();
  thoracic.name = 'thoracic';
  lumbar.add(thoracic);

  const torsoMesh = new THREE.Mesh(makeTorsoGeometry(), materials.shirt);
  setShadow(torsoMesh);
  thoracic.add(torsoMesh);

  // Subtle sculpted pectoral contour pads nestled flush into shirt front
  const pecGeo = new THREE.SphereGeometry(0.078, 16, 12);
  pecGeo.scale(1.06, 0.62, 0.28);
  const leftPec = new THREE.Mesh(pecGeo, materials.highlightShirt);
  leftPec.position.set(0.066, 0.305, 0.098);
  const rightPec = new THREE.Mesh(pecGeo, materials.highlightShirt);
  rightPec.position.set(-0.066, 0.305, 0.098);
  setShadow(leftPec, false, true);
  setShadow(rightPec, false, true);
  thoracic.add(leftPec, rightPec);

  // Subtle sternum centerline stripe flush against shirt front
  const stripeGeo = new THREE.BoxGeometry(0.013, 0.22, 0.008);
  const frontStripe = new THREE.Mesh(stripeGeo, materials.accentJoint);
  frontStripe.position.set(0, 0.22, 0.105);
  thoracic.add(frontStripe);

  // Subtle spine centerline stripe flush against shirt back
  const spineLineGeo = new THREE.BoxGeometry(0.011, 0.28, 0.008);
  const spineLine = new THREE.Mesh(spineLineGeo, materials.accentJoint);
  spineLine.position.set(0, 0.22, -0.101);
  thoracic.add(spineLine);

  // Neck + Sculpted Head
  const neck = new THREE.Group();
  neck.name = 'neck';
  neck.position.set(0, 0.445, 0.005);
  thoracic.add(neck);

  const neckGeo = new THREE.CylinderGeometry(0.05, 0.06, 0.11, 16);
  const neckMesh = new THREE.Mesh(neckGeo, materials.skin);
  neckMesh.position.y = 0.04;
  setShadow(neckMesh);
  neck.add(neckMesh);

  const head = new THREE.Group();
  head.name = 'head';
  head.position.set(0, 0.065, 0.008);
  neck.add(head);

  const headMesh = new THREE.Mesh(makeHeadGeometry(), materials.skin);
  setShadow(headMesh);
  head.add(headMesh);

  // Clean non-overlapping hair cap with generous skull clearance (zero z-fighting)
  const hairGeo = new THREE.SphereGeometry(0.099, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.5);
  hairGeo.scale(0.96, 0.96, 1.11);
  const hairMesh = new THREE.Mesh(hairGeo, materials.hairCap);
  hairMesh.position.set(0, 0.152, -0.014);
  hairMesh.rotation.x = -0.34;
  setShadow(hairMesh);
  head.add(hairMesh);

  const noseGeo = new THREE.ConeGeometry(0.014, 0.04, 8);
  noseGeo.rotateX(Math.PI * 0.42);
  const nose = new THREE.Mesh(noseGeo, materials.skin);
  nose.position.set(0, 0.11, 0.098);
  head.add(nose);

  const earGeo = new THREE.SphereGeometry(0.02, 10, 8);
  earGeo.scale(0.45, 1.0, 0.72);
  const earL = new THREE.Mesh(earGeo, materials.skin);
  earL.position.set(0.084, 0.125, -0.004);
  const earR = new THREE.Mesh(earGeo, materials.skin);
  earR.position.set(-0.084, 0.125, -0.004);
  head.add(earL, earR);

  // Helper to build Arms with gliding scapular plates + shoulder + elbow + forearm + hand
  const upperArmGeo = makeSculptedLimb(dims.upperArmLen, 0.056, 0.051, 0.041, 16, 0.42);
  const forearmGeo = makeSculptedLimb(dims.forearmLen, 0.041, 0.042, 0.029, 16, 0.25);
  const deltoidGeo = new THREE.SphereGeometry(0.062, 16, 12);
  deltoidGeo.scale(1.0, 1.08, 0.95);
  const elbowBallGeo = new THREE.SphereGeometry(0.04, 14, 10);
  const wristBandGeo = new THREE.CylinderGeometry(0.032, 0.03, 0.026, 14);
  const handGeo = makeHandGeometry();
  const thumbGeo = new THREE.CapsuleGeometry(0.011, 0.035, 4, 8);
  const scapPlateGeo = new THREE.SphereGeometry(0.056, 16, 12);
  scapPlateGeo.scale(0.84, 1.25, 0.22);

  function buildArm(side: 'left' | 'right'): ArmRig {
    const sign = side === 'left' ? 1 : -1;
    const scapula = new THREE.Group();
    scapula.name = `${side}_scapula`;
    scapula.position.set(sign * dims.shoulderHalfWidth, 0.365, -0.005);
    thoracic.add(scapula);

    // Sleek shoulder-blade plate seated flush on upper back
    const scapulaPlate = new THREE.Mesh(scapPlateGeo, materials.accentJoint);
    scapulaPlate.position.set(-sign * 0.105, -0.035, -0.094);
    scapulaPlate.rotation.z = -sign * 0.12;
    scapulaPlate.rotation.y = sign * 0.18;
    setShadow(scapulaPlate, false, true);
    scapula.add(scapulaPlate);

    const shoulder = new THREE.Group();
    shoulder.name = `${side}_shoulder`;
    scapula.add(shoulder);

    const deltoid = new THREE.Mesh(deltoidGeo, materials.shirt);
    setShadow(deltoid);
    shoulder.add(deltoid);

    const upperArmMesh = new THREE.Mesh(upperArmGeo, materials.skin);
    setShadow(upperArmMesh);
    shoulder.add(upperArmMesh);

    const sleeveGeo = new THREE.CylinderGeometry(0.06, 0.055, 0.115, 16);
    const sleeve = new THREE.Mesh(sleeveGeo, materials.shirt);
    sleeve.position.y = -0.055;
    setShadow(sleeve);
    shoulder.add(sleeve);

    const elbow = new THREE.Group();
    elbow.name = `${side}_elbow`;
    elbow.position.set(0, -dims.upperArmLen, 0);
    shoulder.add(elbow);

    const elbowBall = new THREE.Mesh(elbowBallGeo, materials.skin);
    setShadow(elbowBall, false, true);
    elbow.add(elbowBall);

    const forearmMesh = new THREE.Mesh(forearmGeo, materials.highlightSkin);
    setShadow(forearmMesh);
    elbow.add(forearmMesh);

    const wrist = new THREE.Group();
    wrist.name = `${side}_wrist`;
    wrist.position.set(0, -dims.forearmLen, 0);
    elbow.add(wrist);

    const band = new THREE.Mesh(wristBandGeo, materials.accentJoint);
    band.position.y = 0.012;
    wrist.add(band);

    const handMesh = new THREE.Mesh(handGeo, materials.skin);
    handMesh.rotation.y = sign * (Math.PI / 2);
    setShadow(handMesh);
    wrist.add(handMesh);

    const thumb = new THREE.Mesh(thumbGeo, materials.skin);
    thumb.position.set(0, -0.036, 0.034);
    thumb.rotation.x = 0.52;
    wrist.add(thumb);

    return { scapula, scapulaPlate, shoulder, upperArmMesh, elbow, forearmMesh, wrist, handMesh };
  }

  // Helper to build Legs + Multi-segment articulated Feet (arch dome + big toe + lesser toes!)
  const thighGeo = makeSculptedLimb(dims.thighLen, 0.082, 0.078, 0.055, 18, 0.34);
  const shinGeo = makeSculptedLimb(dims.shinLen, 0.055, 0.059, 0.037, 18, 0.28);
  const shortLegGeo = new THREE.CylinderGeometry(0.082, 0.076, 0.185, 18);
  const kneeBallGeo = new THREE.SphereGeometry(0.056, 16, 12);
  const patellaGeo = new THREE.SphereGeometry(0.034, 12, 10);
  patellaGeo.scale(0.95, 1.05, 0.55);
  const ankleGeo = new THREE.SphereGeometry(0.037, 12, 10);

  // Articulated foot geometry (heel + midfoot dome + forefoot + big toe + 4 lesser toes)
  const heelGeo = new THREE.BoxGeometry(0.072, 0.054, 0.072);
  const archGeo = new THREE.CapsuleGeometry(0.028, 0.075, 6, 12);
  archGeo.rotateX(Math.PI / 2);
  const forefootGeo = new THREE.BoxGeometry(0.084, 0.032, 0.068);
  const bigToeGeo = new THREE.CapsuleGeometry(0.014, 0.034, 5, 10);
  bigToeGeo.rotateX(Math.PI / 2);
  const lesserToesGeo = new THREE.BoxGeometry(0.052, 0.022, 0.046);
  const archRingGeo = new THREE.TorusGeometry(0.032, 0.005, 8, 18, Math.PI);
  archRingGeo.rotateY(Math.PI / 2);

  function buildLeg(side: 'left' | 'right'): LegRig {
    const sign = side === 'left' ? 1 : -1;
    const hip = new THREE.Group();
    hip.name = `${side}_hip`;
    hip.position.set(sign * dims.hipHalfWidth, -0.045, 0);
    pelvis.add(hip);

    const shortSleeve = new THREE.Mesh(shortLegGeo, materials.shorts);
    shortSleeve.position.y = -0.088;
    setShadow(shortSleeve);
    hip.add(shortSleeve);

    const thighMesh = new THREE.Mesh(thighGeo, materials.skin);
    setShadow(thighMesh);
    hip.add(thighMesh);

    const knee = new THREE.Group();
    knee.name = `${side}_knee`;
    knee.position.set(0, -dims.thighLen, 0);
    hip.add(knee);

    const kneeBall = new THREE.Mesh(kneeBallGeo, materials.skin);
    setShadow(kneeBall);
    knee.add(kneeBall);

    const kneeCap = new THREE.Mesh(patellaGeo, materials.accentJoint);
    kneeCap.position.set(0, 0.004, 0.046);
    setShadow(kneeCap, false, true);
    knee.add(kneeCap);

    const shinMesh = new THREE.Mesh(shinGeo, materials.skin);
    setShadow(shinMesh);
    knee.add(shinMesh);

    const ankle = new THREE.Group();
    ankle.name = `${side}_ankle`;
    ankle.position.set(0, -dims.shinLen, 0);
    knee.add(ankle);

    const ankleBall = new THREE.Mesh(ankleGeo, materials.highlightFoot);
    setShadow(ankleBall);
    ankle.add(ankleBall);

    // Heel block sits flush at y = -ankleToFloor
    const heelMesh = new THREE.Mesh(heelGeo, materials.shoe);
    heelMesh.position.set(0, -dims.ankleToFloor + 0.027, -0.022);
    setShadow(heelMesh);
    ankle.add(heelMesh);

    // Midfoot arch bridge — moves upward visibly during Short Foot Doming!
    const archBridge = new THREE.Mesh(archGeo, materials.highlightFoot);
    archBridge.position.set(0, -dims.ankleToFloor + 0.028, 0.042);
    archBridge.scale.set(1.22, 0.88, 1.0);
    setShadow(archBridge);
    ankle.add(archBridge);

    // Teal medial arch curve indicator (especially legible on foot close-up!)
    const archIndicator = new THREE.Mesh(archRingGeo, materials.accentJoint);
    archIndicator.position.set(-sign * 0.038, -dims.ankleToFloor + 0.008, 0.042);
    archIndicator.visible = false;
    ankle.add(archIndicator);

    const forefootPivot = new THREE.Group();
    forefootPivot.name = `${side}_forefoot`;
    forefootPivot.position.set(0, -dims.ankleToFloor + 0.016, 0.115);
    ankle.add(forefootPivot);

    const forefootMesh = new THREE.Mesh(forefootGeo, materials.highlightFoot);
    forefootMesh.position.set(0, 0, 0.0);
    setShadow(forefootMesh);
    forefootPivot.add(forefootMesh);

    // Independent Big Toe (medial side = toward midline)
    const bigToePivot = new THREE.Group();
    bigToePivot.name = `${side}_big_toe`;
    bigToePivot.position.set(-sign * 0.028, -0.004, 0.032);
    forefootPivot.add(bigToePivot);

    const bigToeMesh = new THREE.Mesh(bigToeGeo, materials.accentJoint);
    bigToeMesh.position.set(0, 0, 0.022);
    setShadow(bigToeMesh);
    bigToePivot.add(bigToeMesh);

    // Independent Lesser Toes block (lateral side)
    const lesserToesPivot = new THREE.Group();
    lesserToesPivot.name = `${side}_lesser_toes`;
    lesserToesPivot.position.set(sign * 0.014, -0.005, 0.032);
    forefootPivot.add(lesserToesPivot);

    const lesserToesMesh = new THREE.Mesh(lesserToesGeo, materials.highlightFoot);
    lesserToesMesh.position.set(0, 0, 0.022);
    setShadow(lesserToesMesh);
    lesserToesPivot.add(lesserToesMesh);

    return {
      hip,
      thighMesh,
      knee,
      kneeCap,
      shinMesh,
      foot: {
        ankle,
        heelMesh,
        archBridge,
        forefootPivot,
        bigToePivot,
        lesserToesPivot,
        archIndicator,
      },
    };
  }

  const leftArm = buildArm('left');
  const rightArm = buildArm('right');
  const leftLeg = buildLeg('left');
  const rightLeg = buildLeg('right');

  const baseAccentColor = new THREE.Color(0x14b8a6);
  const baseSkinColor = new THREE.Color(0xc9b5a3);
  const baseShirtColor = new THREE.Color(0xdbe6e3);
  const warmHighlight = new THREE.Color(0x2dd4bf);
  const _tmpColor = new THREE.Color();

  const applyHighlight = (group: HighlightGroup, intensity: number) => {
    const t = THREE.MathUtils.clamp(intensity, 0, 1);

    // Reset subtle highlight colors first
    materials.highlightSkin.color.copy(baseSkinColor);
    materials.highlightShirt.color.copy(baseShirtColor);
    materials.highlightFoot.color.copy(baseSkinColor);
    materials.accentJoint.emissive.setHex(0x000000);
    materials.accentJoint.emissiveIntensity = 0;

    // Keep scapular plates subtle except on scapular-focus exercises
    leftArm.scapulaPlate.visible = group === 'scapula' || group === 'back_arms';
    rightArm.scapulaPlate.visible = group === 'scapula' || group === 'back_arms';

    // Show subtle arch dome curve only on foot/ankle close-up exercises
    leftLeg.foot.archIndicator.visible = group === 'foot_ankle';
    rightLeg.foot.archIndicator.visible = group === 'foot_ankle';

    // Subtle shoe/barefoot visual cue on foot intrinsics
    const isFootFocus = group === 'foot_ankle';
    leftLeg.foot.heelMesh.material = isFootFocus ? materials.highlightFoot : materials.shoe;
    rightLeg.foot.heelMesh.material = isFootFocus ? materials.highlightFoot : materials.shoe;

    // Apply restrained, tasteful PBR emissive lift to target region
    _tmpColor.copy(baseAccentColor).lerp(warmHighlight, t);
    if (group === 'scapula' || group === 'back_arms' || group === 'chest_arms') {
      materials.accentJoint.emissive.copy(_tmpColor);
      materials.accentJoint.emissiveIntensity = 0.08 + t * 0.22;
    }
    if (group === 'chest_arms') {
      materials.highlightShirt.color.copy(baseShirtColor).lerp(warmHighlight, t * 0.14);
    } else if (group === 'elbow_forearm') {
      materials.highlightSkin.color.copy(baseSkinColor).lerp(warmHighlight, t * 0.2);
      materials.accentJoint.emissive.copy(_tmpColor);
      materials.accentJoint.emissiveIntensity = 0.1 + t * 0.2;
    } else if (group === 'foot_ankle') {
      materials.highlightFoot.color.copy(baseSkinColor).lerp(warmHighlight, t * 0.18);
      materials.accentJoint.emissive.copy(_tmpColor);
      materials.accentJoint.emissiveIntensity = 0.12 + t * 0.22;
    } else if (group === 'core' || group === 'legs_hips' || group === 'spine_mobility') {
      materials.accentJoint.emissive.copy(_tmpColor);
      materials.accentJoint.emissiveIntensity = 0.08 + t * 0.18;
    }
  };

  const resetPose = () => {
    root.position.set(0, 0, 0);
    root.rotation.set(0, 0, 0);
    pelvis.position.set(0, dims.pelvisHeight, 0);
    pelvis.rotation.set(0, 0, 0);
    lumbar.rotation.set(0, 0, 0);
    thoracic.rotation.set(0, 0, 0);
    neck.rotation.set(0, 0, 0);
    head.rotation.set(0, 0, 0);

    for (const [arm, sign] of [
      [leftArm, 1],
      [rightArm, -1],
    ] as const) {
      arm.scapula.position.set(sign * dims.shoulderHalfWidth, 0.365, -0.005);
      arm.scapula.rotation.set(0, 0, 0);
      arm.scapulaPlate.position.set(-sign * 0.105, -0.035, -0.094);
      arm.shoulder.rotation.set(0, 0, 0);
      arm.elbow.rotation.set(0, 0, 0);
      arm.wrist.rotation.set(0, 0, 0);
    }
    for (const leg of [leftLeg, rightLeg]) {
      leg.hip.rotation.set(0, 0, 0);
      leg.knee.rotation.set(0, 0, 0);
      leg.foot.ankle.rotation.set(0, 0, 0);
      leg.foot.archBridge.position.y = -dims.ankleToFloor + 0.028;
      leg.foot.archBridge.scale.set(1.22, 0.88, 1.0);
      leg.foot.archIndicator.scale.set(1, 1, 1);
      leg.foot.forefootPivot.rotation.set(0, 0, 0);
      leg.foot.bigToePivot.rotation.set(0, 0, 0);
      leg.foot.lesserToesPivot.rotation.set(0, 0, 0);
    }
  };

  const dispose = () => {
    disposeObjectTree(root, false);
    materials.dispose();
  };

  return {
    root,
    pelvis,
    lumbar,
    thoracic,
    neck,
    head,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    materials,
    dims,
    applyHighlight,
    resetPose,
    dispose,
  };
}

export function disposeObjectTree(root: THREE.Object3D, disposeMaterials = true) {
  const seenGeo = new Set<THREE.BufferGeometry>();
  const seenMat = new Set<THREE.Material>();
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.LineSegments) {
      if (obj.geometry && !seenGeo.has(obj.geometry)) {
        seenGeo.add(obj.geometry);
        obj.geometry.dispose();
      }
      if (disposeMaterials) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m && !seenMat.has(m)) {
            seenMat.add(m);
            m.dispose();
          }
        }
      }
    }
  });
}

// Reusable module-scope math helpers (zero GC inside per-frame render loop!)
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vD = new THREE.Vector3();
const _invQ = new THREE.Quaternion();

/**
 * Simple analytical hinge solver returning shoulder/elbow or hip/knee flexion angles
 * so limbs visibly connect straight to anchors without drifting.
 */
export function solve2BoneBend(
  dist: number,
  len1: number,
  len2: number,
): { alpha: number; bend: number } {
  const d = THREE.MathUtils.clamp(dist, Math.abs(len1 - len2) + 0.015, len1 + len2 - 0.005);
  const cosAlpha = THREE.MathUtils.clamp((len1 * len1 + d * d - len2 * len2) / (2 * len1 * d), -1, 1);
  const cosBend = THREE.MathUtils.clamp((len1 * len1 + len2 * len2 - d * d) / (2 * len1 * len2), -1, 1);
  return {
    alpha: Math.acos(cosAlpha),
    bend: Math.PI - Math.acos(cosBend),
  };
}

/**
 * Compute world-space hand/foot distance to a target point for verification tests or props.
 */
export function getLocalDelta(parent: THREE.Object3D, worldTarget: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  parent.updateWorldMatrix(true, false);
  parent.getWorldPosition(_vA);
  parent.getWorldQuaternion(_invQ).invert();
  return out.copy(worldTarget).sub(_vA).applyQuaternion(_invQ);
}

/**
 * Orient a limb (whose rest axis is -Y) in parent local space toward targetLocal,
 * with hinge flexion bending in the plane containing `poleLocal`.
 */
export function aimLimbLocal(
  proximal: THREE.Object3D,
  distal: THREE.Object3D,
  targetLocal: THREE.Vector3,
  len1: number,
  len2: number,
  bendSign: 1 | -1 = 1,
) {
  const dist = targetLocal.length();
  const { alpha, bend } = solve2BoneBend(dist, len1, len2);
  const dir = _vB.copy(targetLocal).normalize();
  // Angle in sagittal YZ plane
  const pitchToTarget = Math.atan2(dir.z, -dir.y);
  const rollToTarget = Math.atan2(dir.x, Math.hypot(dir.y, dir.z));
  proximal.rotation.set(-(pitchToTarget + bendSign * alpha), 0, rollToTarget, 'ZXY');
  distal.rotation.set(bendSign * bend, 0, 0);
  void _vC;
  void _vD;
}
