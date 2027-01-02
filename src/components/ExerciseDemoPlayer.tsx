import React, { Component, Suspense, lazy, useEffect, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import {
  CAMERA_PRESET_LABELS,
  getExercise3DSpec,
  type CameraPresetKey,
} from '../data/exercise3dRegistry';
import { ExerciseVisual } from './ExerciseVisual';
import type { VisualAssetKey } from '../types/fitness';

let exercise3DImportPromise: Promise<typeof import('./three/Exercise3DCanvas')> | null = null;

function loadExercise3DModule() {
  if (!exercise3DImportPromise) {
    exercise3DImportPromise = import('./three/Exercise3DCanvas');
  }
  return exercise3DImportPromise;
}

/** Kick off the Three.js demo chunk download early so opening the workout player feels instant. */
export function preloadExercise3DDemo(): void {
  void loadExercise3DModule();
}

const Exercise3DCanvas = lazy(() => loadExercise3DModule());

const SPEED_OPTIONS = [0.5, 1, 1.5] as const;

interface ErrorBoundaryState {
  hasError: boolean;
}

class CanvasErrorBoundary extends Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

export interface ExerciseDemoPlayerProps {
  exerciseId: string;
  alt: string;
  visualKey: VisualAssetKey;
  /** External pause sync (e.g., Workout Player paused state) */
  paused?: boolean;
  compact?: boolean;
  /** Streamlined full-bleed stage mode used by the focused Push-up Workout Player */
  minimal?: boolean;
  aspectClass?: string;
  fallbackText?: string;
  /** Hide the top-right 3D badge when clean presentation is desired (e.g. Knock Knees) */
  hideBadge?: boolean;
  /** Place instruction cue and camera/playback controls in non-overlapping rows outside the canvas */
  separateControls?: boolean;
}

function useDocumentTheme(): 'light' | 'dark' {
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
      ? 'dark'
      : 'light',
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    const observer = new MutationObserver(() => {
      setTheme(root.classList.contains('dark') ? 'dark' : 'light');
    });
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  return theme;
}

export const ExerciseDemoPlayer: React.FC<ExerciseDemoPlayerProps> = ({
  exerciseId,
  alt,
  visualKey,
  paused: externalPaused = false,
  compact = false,
  minimal = false,
  aspectClass = 'aspect-[4/3] sm:aspect-[16/10]',
  fallbackText,
  hideBadge = false,
  separateControls = false,
}) => {
  const spec = getExercise3DSpec(exerciseId);
  const theme = useDocumentTheme();

  const [localPaused, setLocalPaused] = useState(false);
  const [speedIdx, setSpeedIdx] = useState(1); // 1x default
  const [cameraPreset, setCameraPreset] = useState<CameraPresetKey>(
    spec?.cameraPreset || 'threeQuarter',
  );
  const [replayToken, setReplayToken] = useState(0);
  const [phaseLabel, setPhaseLabel] = useState<string>('Ready');
  const [webglFailed, setWebglFailed] = useState(false);

  // Sync camera preset when switching exercises
  useEffect(() => {
    if (spec) {
      setCameraPreset(spec.cameraPreset);
      setPhaseLabel('Ready');
      setLocalPaused(false);
    }
  }, [exerciseId, spec]);

  const effectivePaused = externalPaused || localPaused;
  const speed = SPEED_OPTIONS[speedIdx];

  const fallback2D = (
    <div className="relative w-full h-full">
      <ExerciseVisual
        visualKey={visualKey}
        exerciseId={exerciseId}
        alt={alt}
        paused={effectivePaused}
        aspectClass="w-full h-full"
        fallbackText={fallbackText}
      />
      <span className="absolute top-2 left-2 rounded-md bg-slate-900/75 px-2 py-0.5 text-[10px] font-medium text-white">
        2D view
      </span>
    </div>
  );

  // If no 3D spec exists or WebGL failed/unavailable, render honest 2D fallback
  if (!spec || webglFailed) {
    return (
      <div
        className={`relative w-full overflow-hidden ${
          minimal
            ? aspectClass
            : `rounded-2xl border border-slate-200 dark:border-slate-800 ${aspectClass}`
        }`}
      >
        {fallback2D}
      </div>
    );
  }

  const handleCycleSpeed = () => {
    setSpeedIdx((prev) => (prev + 1) % SPEED_OPTIONS.length);
  };

  if (minimal && separateControls) {
    return (
      <div className="w-full space-y-2">
        <div
          className={`relative w-full overflow-hidden rounded-2xl border border-slate-200/70 bg-[#eef2f1] dark:border-slate-800 dark:bg-[#0f161a] ${aspectClass}`}
        >
          <CanvasErrorBoundary fallback={fallback2D}>
            <Suspense
              fallback={
                <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <div className="h-5 w-5 rounded-full border-2 border-[#087F73]/30 border-t-[#087F73] animate-spin" />
                  <span>{hideBadge ? 'Preparing demo…' : 'Preparing 3D demo…'}</span>
                </div>
              }
            >
              <Exercise3DCanvas
                exerciseId={exerciseId}
                paused={effectivePaused}
                speed={speed}
                cameraPreset={cameraPreset}
                replayToken={replayToken}
                theme={theme}
                onPhaseChange={setPhaseLabel}
                onWebGLError={() => setWebglFailed(true)}
              />
            </Suspense>
          </CanvasErrorBoundary>
        </div>

        {/* Dedicated non-overlapping cue + controls bar outside the canvas */}
        <div className="space-y-1.5 rounded-xl border border-slate-200/80 bg-white px-2.5 py-2 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-[11.5px] font-semibold leading-snug text-[#101B3D] dark:text-slate-100">
            {effectivePaused ? 'Paused' : phaseLabel}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div
              className="flex flex-wrap items-center gap-1"
              role="group"
              aria-label="Camera angles"
            >
              {spec.availableCameras.slice(0, 3).map((cam) => {
                const active = cameraPreset === cam;
                return (
                  <button
                    key={cam}
                    type="button"
                    onClick={() => setCameraPreset(cam)}
                    className={`min-h-[30px] rounded-lg px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#087F73] text-white shadow-sm'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {CAMERA_PRESET_LABELS[cam]}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setReplayToken((n) => n + 1)}
                className="inline-flex h-[30px] w-[30px] items-center justify-center rounded-lg bg-slate-100 text-[#101B3D] hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-100"
                aria-label="Replay demonstration"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleCycleSpeed}
                className="inline-flex h-[30px] items-center rounded-lg bg-slate-100 px-2 text-[11px] font-bold tabular-nums text-[#101B3D] hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-100"
                aria-label={`Playback speed ${speed}x`}
              >
                {speed}×
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (minimal) {
    return (
      <div
        className={`relative w-full overflow-hidden rounded-2xl bg-[#eef2f1] dark:bg-[#0f161a] ${aspectClass}`}
      >
        <CanvasErrorBoundary fallback={fallback2D}>
          <Suspense
            fallback={
              <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <div className="h-5 w-5 rounded-full border-2 border-[#087F73]/30 border-t-[#087F73] animate-spin" />
                <span>{hideBadge ? 'Preparing demo…' : 'Preparing 3D demo…'}</span>
              </div>
            }
          >
            <Exercise3DCanvas
              exerciseId={exerciseId}
              paused={effectivePaused}
              speed={speed}
              cameraPreset={cameraPreset}
              replayToken={replayToken}
              theme={theme}
              onPhaseChange={setPhaseLabel}
              onWebGLError={() => setWebglFailed(true)}
            />
          </Suspense>
        </CanvasErrorBoundary>

        {/* Static top-left phase cue — no blur over WebGL */}
        <div className="pointer-events-none absolute top-2.5 left-2.5 max-w-[70%] rounded-lg bg-white/92 px-2.5 py-1 text-[11px] font-semibold text-[#101B3D] shadow-sm dark:bg-slate-900/92 dark:text-slate-100 truncate">
          {effectivePaused ? 'Paused' : phaseLabel}
        </div>

        {/* Compact top-right camera switcher */}
        <div
          className="absolute top-2.5 right-2.5 flex items-center gap-1"
          role="group"
          aria-label="Camera angles"
        >
          {spec.availableCameras.slice(0, 3).map((cam) => {
            const active = cameraPreset === cam;
            return (
              <button
                key={cam}
                type="button"
                onClick={() => setCameraPreset(cam)}
                className={`min-h-[28px] rounded-md px-2 text-[10px] font-semibold transition-colors ${
                  active
                    ? 'bg-[#087F73] text-white shadow-sm'
                    : 'bg-white/90 text-slate-700 hover:bg-white dark:bg-slate-900/90 dark:text-slate-200'
                }`}
              >
                {CAMERA_PRESET_LABELS[cam]}
              </button>
            );
          })}
        </div>

        {/* Subtle bottom-right playback micro-controls */}
        <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1">
          <button
            type="button"
            onClick={() => setReplayToken((n) => n + 1)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/90 text-[#101B3D] shadow-sm hover:bg-white dark:bg-slate-900/90 dark:text-slate-100"
            aria-label="Replay demonstration"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleCycleSpeed}
            className="inline-flex h-8 items-center rounded-lg bg-white/90 px-2 text-[11px] font-bold tabular-nums text-[#101B3D] shadow-sm hover:bg-white dark:bg-slate-900/90 dark:text-slate-100"
            aria-label={`Playback speed ${speed}x`}
          >
            {speed}×
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div
        className={`relative w-full overflow-hidden rounded-2xl border border-slate-200 bg-[#eef2f1] dark:border-slate-800 dark:bg-[#0f161a] ${aspectClass}`}
      >
        <CanvasErrorBoundary fallback={fallback2D}>
          <Suspense
            fallback={
              <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <div className="h-5 w-5 rounded-full border-2 border-teal-500/30 border-t-teal-600 animate-spin" />
                <span>{hideBadge ? 'Loading form demo…' : 'Loading 3D form demo…'}</span>
              </div>
            }
          >
            <Exercise3DCanvas
              exerciseId={exerciseId}
              paused={effectivePaused}
              speed={speed}
              cameraPreset={cameraPreset}
              replayToken={replayToken}
              theme={theme}
              onPhaseChange={setPhaseLabel}
              onWebGLError={() => setWebglFailed(true)}
            />
          </Suspense>
        </CanvasErrorBoundary>

        {/* Minimal static top-left movement phase label (no blur, no pulsing dot) */}
        <div className="pointer-events-none absolute top-2.5 left-2.5 max-w-[78%] rounded-md bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-slate-800 shadow-sm dark:bg-slate-900/90 dark:text-slate-100">
          {effectivePaused ? 'Paused' : phaseLabel}
        </div>

        {/* Subtle 3D label top-right */}
        {!hideBadge && (
          <div className="pointer-events-none absolute top-2.5 right-2.5 rounded-md bg-teal-700/90 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-white">
            3D
          </div>
        )}
      </div>

      {/* Unified compact bottom control bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setLocalPaused((v) => !v)}
            className="inline-flex h-7 items-center gap-1 rounded-lg bg-slate-100 px-2 text-xs font-medium text-slate-800 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            aria-label={effectivePaused ? 'Play 3D demonstration' : 'Pause 3D demonstration'}
          >
            {effectivePaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
            {!compact && <span>{effectivePaused ? 'Play' : 'Pause'}</span>}
          </button>

          <button
            type="button"
            onClick={() => setReplayToken((n) => n + 1)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            aria-label="Replay demonstration"
            title="Replay"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleCycleSpeed}
            className="inline-flex h-7 items-center rounded-lg bg-slate-100 px-2 text-xs font-semibold tabular-nums text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            aria-label={`Playback speed ${speed}x`}
          >
            {speed}×
          </button>
        </div>

        {/* Camera angle selector */}
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Camera angles">
          {spec.availableCameras.map((cam) => {
            const active = cameraPreset === cam;
            return (
              <button
                key={cam}
                type="button"
                onClick={() => setCameraPreset(cam)}
                className={`h-7 rounded-lg px-2 text-[11px] font-medium transition-colors ${
                  active
                    ? 'bg-teal-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {CAMERA_PRESET_LABELS[cam]}
              </button>
            );
          })}
        </div>
      </div>

      {!compact && (
        <p className="px-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
          {spec.cue} · Drag to rotate
        </p>
      )}
    </div>
  );
};
