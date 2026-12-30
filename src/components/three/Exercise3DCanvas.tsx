import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildHumanRig } from './humanRig';
import { createExerciseProps } from './exerciseProps';
import { applyExercisePose } from './exerciseAnimations';
import {
  getExercise3DSpec,
  type CameraPresetKey,
} from '../../data/exercise3dRegistry';

export interface Exercise3DCanvasProps {
  exerciseId: string;
  paused: boolean;
  speed: number;
  cameraPreset: CameraPresetKey;
  replayToken: number;
  theme: 'light' | 'dark';
  onPhaseChange?: (label: string) => void;
  onWebGLError?: () => void;
}

const CAMERA_DIRS: Record<CameraPresetKey, THREE.Vector3> = {
  side: new THREE.Vector3(1.0, 0.24, 0.08).normalize(),
  threeQuarter: new THREE.Vector3(0.76, 0.36, 0.68).normalize(),
  front: new THREE.Vector3(0.06, 0.22, 1.0).normalize(),
  back: new THREE.Vector3(0.06, 0.26, -1.0).normalize(),
  footClose: new THREE.Vector3(0.68, 0.28, 0.68).normalize(),
  overhead: new THREE.Vector3(0.28, 0.94, 0.26).normalize(),
  lowSide: new THREE.Vector3(0.96, 0.14, 0.28).normalize(),
};

function detectSoftwareGl(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) return false;
    const rendererStr = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererStr);
  } catch {
    return false;
  }
}

export default function Exercise3DCanvas({
  exerciseId,
  paused,
  speed,
  cameraPreset,
  replayToken,
  theme,
  onPhaseChange,
  onWebGLError,
}: Exercise3DCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  // Dynamic prop refs — allow switching exercises, speed, camera, and theme
  // while reusing the SAME WebGL context (zero teardown / zero leak!).
  const exerciseIdRef = useRef(exerciseId);
  const pausedRef = useRef(paused);
  const speedRef = useRef(speed);
  const cameraPresetRef = useRef(cameraPreset);
  const themeRef = useRef(theme);
  const onPhaseChangeRef = useRef(onPhaseChange);
  const onWebGLErrorRef = useRef(onWebGLError);

  const phaseRef = useRef(0);
  const lastExerciseRef = useRef(exerciseId);
  const lastCameraRef = useRef<CameraPresetKey | null>(null);
  const cameraTransitioningRef = useRef(true);
  const targetCamPosRef = useRef(new THREE.Vector3(2, 1.4, 2.2));
  const targetLookAtRef = useRef(new THREE.Vector3(0, 0.75, 0));

  exerciseIdRef.current = exerciseId;
  pausedRef.current = paused;
  speedRef.current = speed;
  cameraPresetRef.current = cameraPreset;
  themeRef.current = theme;
  onPhaseChangeRef.current = onPhaseChange;
  onWebGLErrorRef.current = onWebGLError;

  // Replay trigger resets phase smoothly to 0
  useEffect(() => {
    phaseRef.current = 0;
  }, [replayToken]);

  // Trigger smooth camera move when preset or exercise changes
  useEffect(() => {
    const spec = getExercise3DSpec(exerciseId);
    if (!spec) return;
    const isNewExercise = lastExerciseRef.current !== exerciseId;
    if (isNewExercise) {
      phaseRef.current = 0;
      lastExerciseRef.current = exerciseId;
    }
    const dir = CAMERA_DIRS[cameraPreset] || CAMERA_DIRS.threeQuarter;
    targetLookAtRef.current.set(spec.focusTarget[0], spec.focusTarget[1], spec.focusTarget[2]);
    targetCamPosRef.current
      .copy(targetLookAtRef.current)
      .addScaledVector(dir, spec.cameraDistance);
    targetCamPosRef.current.y = Math.max(0.22, targetCamPosRef.current.y);
    cameraTransitioningRef.current = true;
    lastCameraRef.current = cameraPreset;
  }, [exerciseId, cameraPreset]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: false,
      });
    } catch {
      onWebGLErrorRef.current?.();
      return;
    }

    const gl = renderer.getContext();
    const isSoftwareGl = detectSoftwareGl(gl);
    const maxAnisotropy = Math.min(renderer.capabilities.getMaxAnisotropy() || 1, 8);

    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const initialW = Math.max(1, container.clientWidth);
    const initialH = Math.max(1, container.clientHeight);
    renderer.setSize(initialW, initialH, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.touchAction = 'pan-y';
    container.appendChild(renderer.domElement);

    // Handle WebGL context loss gracefully
    const handleContextLost = (e: Event) => {
      e.preventDefault();
      onWebGLErrorRef.current?.();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost, false);

    // Scene + IBL Environment (RoomEnvironment via PMREMGenerator)
    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    roomEnv.dispose();
    pmrem.dispose();

    const fog = new THREE.Fog(0xeef2f1, 6.5, 16);
    scene.fog = fog;
    scene.background = new THREE.Color(0xeef2f1);

    // Camera + OrbitControls
    const camera = new THREE.PerspectiveCamera(36, initialW / initialH, 0.08, 30);
    camera.position.copy(targetCamPosRef.current);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.minDistance = 0.72;
    controls.maxDistance = 5.4;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.target.copy(targetLookAtRef.current);
    controls.update();

    // User drag always wins immediately over preset transition
    const handleControlStart = () => {
      cameraTransitioningRef.current = false;
    };
    controls.addEventListener('start', handleControlStart);

    // 3-Point Warm/Cool Studio Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0xdcebf7, 0xbab4a8, 0.75);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.35);
    keyLight.position.set(3.2, 4.8, 3.6);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 14;
    keyLight.shadow.camera.left = -2.2;
    keyLight.shadow.camera.right = 2.2;
    keyLight.shadow.camera.top = 2.8;
    keyLight.shadow.camera.bottom = -1.2;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x88b8d6, 0.85);
    rimLight.position.set(-2.6, 2.8, -3.2);
    scene.add(rimLight);

    // Studio Ground Disc + Subtle Training Ring
    const floorGeo = new THREE.CircleGeometry(7.5, 48);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xe3e8e6,
      roughness: 0.9,
      metalness: 0.02,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    const ringGeo = new THREE.RingGeometry(1.18, 1.21, 64);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x0d9488,
      transparent: true,
      opacity: 0.18,
    });
    const floorRing = new THREE.Mesh(ringGeo, ringMat);
    floorRing.position.y = 0.003;
    scene.add(floorRing);

    const innerRingGeo = new THREE.RingGeometry(0.58, 0.6, 48);
    innerRingGeo.rotateX(-Math.PI / 2);
    const innerRing = new THREE.Mesh(innerRingGeo, ringMat);
    innerRing.position.y = 0.003;
    scene.add(innerRing);

    // Build Articulated Human Rig & Exercise Props ONCE
    const rig = buildHumanRig(maxAnisotropy);
    scene.add(rig.root);

    const props = createExerciseProps(maxAnisotropy);
    scene.add(props.group);

    // Snap initial pose & camera before frame 1
    const initSpec = getExercise3DSpec(exerciseIdRef.current);
    if (initSpec) {
      const dir = CAMERA_DIRS[cameraPresetRef.current] || CAMERA_DIRS.threeQuarter;
      targetLookAtRef.current.set(
        initSpec.focusTarget[0],
        initSpec.focusTarget[1],
        initSpec.focusTarget[2],
      );
      targetCamPosRef.current
        .copy(targetLookAtRef.current)
        .addScaledVector(dir, initSpec.cameraDistance);
      targetCamPosRef.current.y = Math.max(0.22, targetCamPosRef.current.y);
      camera.position.copy(targetCamPosRef.current);
      controls.target.copy(targetLookAtRef.current);
      controls.update();
      cameraTransitioningRef.current = false;
    }

    let appliedTheme: 'light' | 'dark' | null = null;
    const syncTheme = (t: 'light' | 'dark') => {
      if (appliedTheme === t) return;
      appliedTheme = t;
      if (t === 'dark') {
        scene.background = new THREE.Color(0x0f161a);
        fog.color.setHex(0x0f161a);
        fog.near = 4.2;
        fog.far = 11.5;
        floorMat.color.setHex(0x11191e);
        ringMat.opacity = 0.24;
        hemiLight.intensity = 0.72;
      } else {
        scene.background = new THREE.Color(0xeef2f1);
        fog.color.setHex(0xeef2f1);
        fog.near = 6.5;
        fog.far = 16.0;
        floorMat.color.setHex(0xe4eae8);
        ringMat.opacity = 0.18;
        hemiLight.intensity = 0.78;
      }
    };
    syncTheme(themeRef.current);

    // ResizeObserver keeps canvas razor-sharp on orientation & drawer expand
    const ro = new ResizeObserver(() => {
      if (!container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    });
    ro.observe(container);

    // Zero-GC animation loop with WebGL2 fenceSync pacing on software GL
    let disposed = false;
    let rafId = 0;
    let timerId = 0;
    let lastTime = performance.now();
    let lastReportedLabel = '';
    let lastLabelEmit = 0;

    const afterDraw = (cb: () => void) => {
      if (disposed) return;
      if (!isSoftwareGl) {
        rafId = requestAnimationFrame(cb);
        return;
      }
      // Pace frames cleanly on software renderers so main thread stays responsive
      const gl2 = gl as WebGL2RenderingContext;
      if (typeof gl2.fenceSync === 'function' && gl2.SYNC_GPU_COMMANDS_COMPLETE) {
        const sync = gl2.fenceSync(gl2.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl2.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl2.deleteSync(sync);
            return;
          }
          if (!sync) {
            timerId = window.setTimeout(cb, 32);
            return;
          }
          const status = gl2.getSyncParameter(sync, gl2.SYNC_STATUS);
          if (status === gl2.SIGNALED || status === undefined) {
            gl2.deleteSync(sync);
            timerId = window.setTimeout(cb, 24);
          } else {
            timerId = window.setTimeout(poll, 16);
          }
        };
        timerId = window.setTimeout(poll, 24);
      } else {
        timerId = window.setTimeout(cb, 50);
      }
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      syncTheme(themeRef.current);

      const id = exerciseIdRef.current;
      const spec = getExercise3DSpec(id);
      const cycleSec = spec?.cycleSeconds || 3.8;

      if (!pausedRef.current) {
        phaseRef.current = (phaseRef.current + (dt * speedRef.current) / cycleSec) % 1;
      }

      const feedback = applyExercisePose(rig, props, id, phaseRef.current);

      if (feedback.phaseLabel !== lastReportedLabel && now - lastLabelEmit > 160) {
        lastReportedLabel = feedback.phaseLabel;
        lastLabelEmit = now;
        onPhaseChangeRef.current?.(feedback.phaseLabel);
      }

      // Smooth damped camera preset transitions
      if (cameraTransitioningRef.current) {
        const k = 7.5;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, targetCamPosRef.current.x, k, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, targetCamPosRef.current.y, k, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, targetCamPosRef.current.z, k, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, targetLookAtRef.current.x, k, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, targetLookAtRef.current.y, k, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, targetLookAtRef.current.z, k, dt);
        if (
          camera.position.distanceToSquared(targetCamPosRef.current) < 0.0004 &&
          controls.target.distanceToSquared(targetLookAtRef.current) < 0.0004
        ) {
          cameraTransitioningRef.current = false;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      afterDraw(tick);
    };

    // Draw first frame immediately so screenshots & users never see a blank frame
    applyExercisePose(rig, props, exerciseIdRef.current, phaseRef.current);
    renderer.render(scene, camera);
    afterDraw(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      ro.disconnect();
      controls.removeEventListener('start', handleControlStart);
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      rig.dispose();
      props.dispose();
      floorGeo.dispose();
      floorMat.dispose();
      ringGeo.dispose();
      innerRingGeo.dispose();
      ringMat.dispose();
      envRT.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return <div ref={mountRef} className="w-full h-full select-none" aria-hidden="true" />;
}
