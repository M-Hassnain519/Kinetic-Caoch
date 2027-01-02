import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Info,
  List,
  Loader2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getExerciseById } from '../data/exercises';
import {
  getKnockKneesDisplayName,
  isKnockKneesUnilateral,
  isKnockKneesWarmupItem,
  KNOCK_KNEES_GOAL_TITLE,
  KNOCK_KNEES_GUIDANCE,
  KNOCK_KNEES_MUSCLE_GROUPS,
  KNOCK_KNEES_SAFETY_POINTS,
} from '../lib/knockKnees';
import {
  playSetCompleteChime,
  playWorkoutCompleteChime,
  triggerRestCompleteFeedback,
  unlockWorkoutAudio,
} from '../lib/workoutFeedback';
import { useAppSettings } from '../lib/appSettings';
import { ExerciseDemoPlayer, preloadExercise3DDemo } from './ExerciseDemoPlayer';
import { KnockKneesSafetyModal } from './KnockKneesSafetyModal';
import type {
  ActiveWorkoutDraft,
  LoggedExercise,
  PlanDay,
  PostWorkoutFeedback,
  RecoveryState,
  TechniqueQuality,
  TrainingPlan,
  WorkoutLog,
} from '../types/fitness';

export interface KnockKneesWorkoutPlayerProps {
  plan: TrainingPlan;
  weekNumber: number;
  day: PlanDay;
  programDay?: number;
  initialDraft?: ActiveWorkoutDraft | null;
  onExit: () => void;
  onComplete: () => void;
}

type PlayerPhase = 'ready' | 'active' | 'feedback' | 'summary';

function formatClock(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function getTimedHoldSeconds(exerciseId: string, repsText: string): number | null {
  if (exerciseId === 'butterfly-stretch') return 25;
  if (exerciseId === 'towel-scrunches') return 35;
  const match = repsText.match(/(\d+)\s*[–-]\s*(\d+)\s*sec/i);
  if (match) {
    return Math.round((Number(match[1]) + Number(match[2])) / 2);
  }
  const single = repsText.match(/(\d+)\s*sec/i);
  if (single) return Number(single[1]);
  return null;
}

function getDefaultRepTarget(repsText: string): number {
  const match = repsText.match(/(\d+)\s*[–-]\s*(\d+)/);
  if (match) return Number(match[1]);
  const single = repsText.match(/(\d+)/);
  return single ? Number(single[1]) : 12;
}

function buildInitialExercises(day: PlanDay): LoggedExercise[] {
  return day.exercises.map((pe) => {
    const def = getExerciseById(pe.exerciseId);
    const displayName = getKnockKneesDisplayName(pe.exerciseId, def?.name || pe.exerciseId);
    const holdSec = getTimedHoldSeconds(pe.exerciseId, pe.reps);
    const defaultReps = holdSec !== null ? `${holdSec} sec` : String(getDefaultRepTarget(pe.reps));
    return {
      exerciseId: pe.exerciseId,
      name: displayName,
      targetSets: pe.sets,
      targetReps: pe.reps,
      prescribedSets: pe.sets,
      prescribedReps: pe.reps,
      prescribedRestSeconds: pe.restSeconds,
      metricType: holdSec !== null ? 'time' : 'reps',
      unit: holdSec !== null ? 'sec' : 'reps',
      skipped: false,
      sets: Array.from({ length: pe.sets }, (_, idx) => ({
        setNumber: idx + 1,
        targetReps: pe.reps,
        actualReps: defaultReps,
        actualValue: holdSec !== null ? holdSec : getDefaultRepTarget(pe.reps),
        unit: holdSec !== null ? 'sec' : 'reps',
        completed: false,
      })),
    };
  });
}

export const KnockKneesWorkoutPlayer: React.FC<KnockKneesWorkoutPlayerProps> = ({
  plan,
  weekNumber,
  day,
  initialDraft,
  onExit,
  onComplete,
}) => {
  const { logWorkoutAndAdapt, setActiveDraft } = useApp();
  const { settings, updateSettings } = useAppSettings();

  const [phase, setPhase] = useState<PlayerPhase>(() =>
    initialDraft && initialDraft.dayId === day.id ? 'active' : 'ready',
  );
  const [exercises, setExercises] = useState<LoggedExercise[]>(() => {
    if (initialDraft && initialDraft.dayId === day.id && initialDraft.exercises?.length) {
      return initialDraft.exercises.map((ex) => ({
        ...ex,
        name: getKnockKneesDisplayName(ex.exerciseId, ex.name),
      }));
    }
    return buildInitialExercises(day);
  });

  const [activeIndex, setActiveIndex] = useState<number>(() => {
    if (initialDraft && initialDraft.dayId === day.id) {
      return Math.min(Math.max(0, initialDraft.currentExerciseIndex || 0), Math.max(0, day.exercises.length - 1));
    }
    return 0;
  });

  const [elapsedSeconds, setElapsedSeconds] = useState<number>(() =>
    initialDraft && initialDraft.dayId === day.id ? initialDraft.elapsedSeconds || 0 : 0,
  );
  const [isPaused, setIsPaused] = useState(false);

  // Rest timer between sets / exercises
  const [restSecondsLeft, setRestSecondsLeft] = useState<number | null>(null);
  const [restTotalSeconds, setRestTotalSeconds] = useState<number>(45);
  const [restPaused, setRestPaused] = useState(false);
  const [restNextIndex, setRestNextIndex] = useState<number | null>(null);

  // Timed hold countdown (Butterfly Stretch / Towel Scrunches)
  const [holdSecondsLeft, setHoldSecondsLeft] = useState<number | null>(null);
  const [holdRunning, setHoldRunning] = useState(false);

  // Drawers & modals
  const [safetyModalOpen, setSafetyModalOpen] = useState(false);
  const [safetyModalMode, setSafetyModalMode] = useState<'confirm' | 'info'>('confirm');
  const [infoOpen, setInfoOpen] = useState(false);
  const [listOpen, setListOpen] = useState(false);

  // Post-workout check-in state
  const [difficultyRpe, setDifficultyRpe] = useState(4);
  const [techniqueQuality, setTechniqueQuality] = useState<TechniqueQuality>('mostly_good');
  const [recoveryState, setRecoveryState] = useState<RecoveryState>('normal');
  const [painReported, setPainReported] = useState(false);
  const [painNotes, setPainNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [savedSummary, setSavedSummary] = useState<{
    durationSeconds: number;
    completedSets: number;
    totalSets: number;
    skippedCount: number;
  } | null>(null);

  const startedAtRef = useRef<number>(Date.now());
  const soundEnabled = settings.soundEnabled;

  // Kick off demo preload cleanly
  useEffect(() => {
    preloadExercise3DDemo();
  }, []);

  // Split exercises for overview & drawer
  const warmupItems = useMemo(
    () =>
      exercises
        .map((ex, index) => ({ ex, index, planEx: day.exercises[index] }))
        .filter((item) => isKnockKneesWarmupItem(item.ex.exerciseId)),
    [exercises, day.exercises],
  );
  const mainItems = useMemo(
    () =>
      exercises
        .map((ex, index) => ({ ex, index, planEx: day.exercises[index] }))
        .filter((item) => !isKnockKneesWarmupItem(item.ex.exerciseId)),
    [exercises, day.exercises],
  );

  const activeEx = exercises[activeIndex];
  const activeDef = activeEx ? getExerciseById(activeEx.exerciseId) : undefined;
  const activePlanEx = day.exercises[activeIndex];
  const activeHoldTarget = activeEx ? getTimedHoldSeconds(activeEx.exerciseId, activeEx.targetReps) : null;
  const activeIsWarmup = activeEx ? isKnockKneesWarmupItem(activeEx.exerciseId) : false;
  const activeIsUnilateral = activeEx ? isKnockKneesUnilateral(activeEx.exerciseId) : false;

  const currentSetIdx = useMemo(() => {
    if (!activeEx) return 0;
    const idx = activeEx.sets.findIndex((s) => !s.completed);
    return idx === -1 ? Math.max(0, activeEx.sets.length - 1) : idx;
  }, [activeEx]);

  const allSetsDoneForActive = Boolean(activeEx && activeEx.sets.every((s) => s.completed));

  // Total progress
  const progressStats = useMemo(() => {
    let totalSets = 0;
    let completedSets = 0;
    let skippedCount = 0;
    for (const ex of exercises) {
      totalSets += ex.sets.length;
      if (ex.skipped) {
        skippedCount += 1;
      } else {
        completedSets += ex.sets.filter((s) => s.completed).length;
      }
    }
    return { totalSets, completedSets, skippedCount };
  }, [exercises]);

  // Elapsed workout clock
  useEffect(() => {
    if (phase !== 'active' || isPaused) return;
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase, isPaused]);

  // Reset hold countdown when switching exercises
  useEffect(() => {
    setHoldRunning(false);
    setHoldSecondsLeft(null);
  }, [activeIndex]);

  // Hold timer tick
  useEffect(() => {
    if (!holdRunning || holdSecondsLeft === null || isPaused) return;
    if (holdSecondsLeft <= 0) {
      setHoldRunning(false);
      setHoldSecondsLeft(null);
      playSetCompleteChime(soundEnabled);
      return;
    }
    const timer = window.setTimeout(() => {
      setHoldSecondsLeft((prev) => (prev === null ? null : Math.max(0, prev - 1)));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [holdRunning, holdSecondsLeft, isPaused, soundEnabled]);

  // Rest timer tick
  useEffect(() => {
    if (restSecondsLeft === null || restPaused || isPaused) return;
    if (restSecondsLeft <= 0) {
      setRestSecondsLeft(null);
      const next = restNextIndex;
      setRestNextIndex(null);
      triggerRestCompleteFeedback(soundEnabled);
      if (next !== null && next < exercises.length) {
        setActiveIndex(next);
      }
      return;
    }
    const timer = window.setTimeout(() => {
      setRestSecondsLeft((prev) => (prev === null ? null : Math.max(0, prev - 1)));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [restSecondsLeft, restPaused, isPaused, restNextIndex, exercises.length, soundEnabled]);

  // Persist active draft periodically so reopening mid-session resumes smoothly
  useEffect(() => {
    if (phase !== 'active') return;
    setActiveDraft({
      planId: plan.id,
      goalId: 'knee_alignment',
      weekNumber,
      dayId: day.id,
      dayTitle: day.title,
      startedAt: startedAtRef.current,
      elapsedSeconds,
      paused: isPaused,
      currentExerciseIndex: activeIndex,
      exercises,
    });
  }, [phase, plan.id, weekNumber, day.id, day.title, elapsedSeconds, isPaused, activeIndex, exercises, setActiveDraft]);

  const handleOpenStartSafety = () => {
    unlockWorkoutAudio();
    setSafetyModalMode('confirm');
    setSafetyModalOpen(true);
  };

  const handleConfirmStart = () => {
    setSafetyModalOpen(false);
    startedAtRef.current = Date.now();
    setIsPaused(false);
    setPhase('active');
  };

  const findNextIncompleteExercise = useCallback(
    (updated: LoggedExercise[], fromIndex: number): number | null => {
      for (let i = fromIndex + 1; i < updated.length; i += 1) {
        if (!updated[i].skipped && updated[i].sets.some((s) => !s.completed)) return i;
      }
      for (let i = 0; i < fromIndex; i += 1) {
        if (!updated[i].skipped && updated[i].sets.some((s) => !s.completed)) return i;
      }
      return null;
    },
    [],
  );

  const handleCompleteSet = () => {
    if (!activeEx || allSetsDoneForActive) return;
    setHoldRunning(false);
    setHoldSecondsLeft(null);

    const updated = exercises.map((ex, idx) => {
      if (idx !== activeIndex) return ex;
      const nextSets = ex.sets.map((s, sIdx) =>
        sIdx === currentSetIdx ? { ...s, completed: true } : s,
      );
      return {
        ...ex,
        skipped: false,
        completedSetsCount: nextSets.filter((s) => s.completed).length,
        sets: nextSets,
      };
    });

    setExercises(updated);
    playSetCompleteChime(soundEnabled);

    const activeNowDone = updated[activeIndex].sets.every((s) => s.completed);
    const restSec = Math.max(15, Math.min(120, activePlanEx?.restSeconds || 45));

    if (activeNowDone) {
      const nextIdx = findNextIncompleteExercise(updated, activeIndex);
      if (nextIdx === null) {
        // Session finished!
        setRestSecondsLeft(null);
        setRestNextIndex(null);
        playWorkoutCompleteChime(soundEnabled);
        setPhase('feedback');
      } else {
        setRestTotalSeconds(restSec);
        setRestSecondsLeft(restSec);
        setRestPaused(false);
        setRestNextIndex(nextIdx);
      }
    } else {
      setRestTotalSeconds(restSec);
      setRestSecondsLeft(restSec);
      setRestPaused(false);
      setRestNextIndex(null);
    }
  };

  const handleSkipExercise = () => {
    if (!activeEx) return;
    setHoldRunning(false);
    setHoldSecondsLeft(null);
    setRestSecondsLeft(null);
    setRestNextIndex(null);

    const updated = exercises.map((ex, idx) =>
      idx === activeIndex ? { ...ex, skipped: true } : ex,
    );
    setExercises(updated);

    const nextIdx = findNextIncompleteExercise(updated, activeIndex);
    if (nextIdx === null) {
      setPhase('feedback');
    } else {
      setActiveIndex(nextIdx);
    }
  };

  const handleToggleHold = () => {
    if (activeHoldTarget === null) return;
    unlockWorkoutAudio();
    if (holdRunning) {
      setHoldRunning(false);
    } else {
      if (holdSecondsLeft === null || holdSecondsLeft <= 0) {
        setHoldSecondsLeft(activeHoldTarget);
      }
      setHoldRunning(true);
    }
  };

  const handleSkipRest = () => {
    setRestSecondsLeft(null);
    const next = restNextIndex;
    setRestNextIndex(null);
    if (next !== null && next < exercises.length) {
      setActiveIndex(next);
    }
  };

  const handleSaveWorkout = async () => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      const completedAt = new Date().toISOString();
      const totalSets = progressStats.totalSets;
      const completedSets = progressStats.completedSets;
      const skippedCount = progressStats.skippedCount;
      const completionStatus =
        skippedCount === 0 && completedSets === totalSets
          ? 'completed'
          : painReported
            ? 'modified'
            : 'partial';

      const feedback: PostWorkoutFeedback = {
        completedAsPlanned: completionStatus === 'completed',
        difficultyRpe,
        techniqueQuality,
        recoveryState,
        painReported,
        painNotes: painReported ? painNotes.trim() : '',
        completionStatus,
        programDay: day.programDay,
        completedAt,
      };

      const log: WorkoutLog = {
        id: `kk-${day.id}-${Date.now()}`,
        goalId: 'knee_alignment',
        planId: plan.id,
        weekNumber,
        dayId: day.id,
        dayTitle: day.title,
        durationSeconds: Math.max(30, elapsedSeconds),
        exercises: exercises.map((ex) => ({
          ...ex,
          completedSetsCount: ex.sets.filter((s) => s.completed).length,
          status: ex.skipped
            ? 'skipped'
            : ex.sets.every((s) => s.completed)
              ? 'completed'
              : ex.sets.some((s) => s.completed)
                ? 'partial'
                : 'unstarted',
        })),
        feedback,
        createdAt: completedAt,
      };

      await logWorkoutAndAdapt(log, plan.id, weekNumber, day.id, null);
      setActiveDraft(null);
      setSavedSummary({
        durationSeconds: log.durationSeconds,
        completedSets,
        totalSets,
        skippedCount,
      });
      setPhase('summary');
    } finally {
      setIsSaving(false);
    }
  };

  // ── 1. START OVERVIEW SCREEN ──────────────────────────────────
  if (phase === 'ready') {
    return (
      <div className="min-h-screen bg-[#F6F8F7] pb-28 dark:bg-slate-950">
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-200/80 bg-[#F6F8F7]/95 px-4 py-3 backdrop-blur dark:border-slate-800 dark:bg-slate-950/95">
          <button
            type="button"
            onClick={onExit}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
            aria-label="Back"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <span className="text-xs font-semibold uppercase tracking-wider text-[#087F73] dark:text-teal-400">
            {KNOCK_KNEES_GOAL_TITLE} · Weekly Routine
          </span>
          <button
            type="button"
            onClick={() => {
              setSafetyModalMode('info');
              setSafetyModalOpen(true);
            }}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-[#087F73] dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-teal-300"
            aria-label="Before You Start safety notice"
          >
            <ShieldCheck className="h-4 w-4" />
          </button>
        </header>

        <main className="mx-auto max-w-lg space-y-4 px-4 pt-5">
          <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h1 className="text-2xl font-bold tracking-tight text-[#101B3D] dark:text-white">
              {day.title}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Clock className="h-4 w-4 text-[#087F73]" />~{day.estimatedMinutes} min
              </span>
              <span className="font-medium">{exercises.length} exercises</span>
              <span className="text-xs text-slate-500 dark:text-slate-400">Repeats weekly</span>
            </div>

            <div className="mt-3 flex flex-wrap gap-1.5">
              {KNOCK_KNEES_MUSCLE_GROUPS.map((group) => (
                <span
                  key={group}
                  className="rounded-full bg-[#087F73]/10 px-2.5 py-1 text-[11px] font-semibold text-[#087F73] dark:bg-teal-500/15 dark:text-teal-300"
                >
                  {group}
                </span>
              ))}
            </div>

            <p className="mt-3 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {KNOCK_KNEES_GUIDANCE.whyIncluded}
            </p>
          </section>

          {/* Warm-up & Mobility */}
          <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-2.5 flex items-center justify-between px-1">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#087F73] dark:text-teal-400">
                Warm-up &amp; Mobility
              </h2>
              <span className="text-xs text-slate-400">{warmupItems.length} drills</span>
            </div>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {warmupItems.map(({ ex, planEx }) => (
                <li key={ex.exerciseId} className="flex items-center justify-between gap-3 py-2.5 px-1">
                  <span className="text-sm font-semibold text-[#101B3D] dark:text-slate-100">
                    {ex.name}
                  </span>
                  <span className="shrink-0 text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                    {planEx ? `${planEx.sets} × ${planEx.reps}` : ex.targetReps}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          {/* Main Exercises */}
          <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-2.5 flex items-center justify-between px-1">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#101B3D] dark:text-slate-200">
                Main Exercises
              </h2>
              <span className="text-xs text-slate-400">{mainItems.length} exercises</span>
            </div>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {mainItems.map(({ ex, planEx }) => (
                <li key={ex.exerciseId} className="flex items-center justify-between gap-3 py-2.5 px-1">
                  <span className="text-sm font-semibold text-[#101B3D] dark:text-slate-100">
                    {ex.name}
                  </span>
                  <span className="shrink-0 text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                    {planEx ? `${planEx.sets} × ${planEx.reps}` : ex.targetReps}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </main>

        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200/80 bg-white/95 p-4 backdrop-blur dark:border-slate-800 dark:bg-slate-950/95">
          <div className="mx-auto flex max-w-lg items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setSafetyModalMode('info');
                setSafetyModalOpen(true);
              }}
              className="inline-flex min-h-[50px] items-center justify-center gap-1.5 rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
            >
              <ShieldCheck className="h-4 w-4 text-[#087F73]" />
              Safety
            </button>
            <button
              type="button"
              onClick={handleOpenStartSafety}
              className="inline-flex min-h-[50px] flex-1 items-center justify-center gap-2 rounded-2xl bg-[#087F73] px-5 text-base font-bold text-white shadow-sm transition-colors hover:bg-[#06695f]"
            >
              Start Workout
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>
        </div>

        <KnockKneesSafetyModal
          open={safetyModalOpen}
          mode={safetyModalMode}
          onConfirm={handleConfirmStart}
          onClose={() => setSafetyModalOpen(false)}
        />
      </div>
    );
  }

  // ── 2. POST-WORKOUT CHECK-IN ──────────────────────────────────
  if (phase === 'feedback') {
    return (
      <div className="min-h-screen bg-[#F6F8F7] px-4 py-6 pb-28 dark:bg-slate-950">
        <div className="mx-auto max-w-lg space-y-4">
          <div className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs font-bold uppercase tracking-wider text-[#087F73]">
              {KNOCK_KNEES_GOAL_TITLE} · Check-in
            </p>
            <h1 className="mt-1 text-2xl font-bold text-[#101B3D] dark:text-white">
              How did that feel?
            </h1>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {progressStats.completedSets}/{progressStats.totalSets} sets completed · {formatClock(elapsedSeconds)}
            </p>

            {/* Effort RPE */}
            <div className="mt-5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200">
                <span>Session effort (1 = very easy, 10 = hard)</span>
                <span className="text-base font-bold text-[#087F73] tabular-nums">{difficultyRpe}/10</span>
              </div>
              <input
                type="range"
                min={1}
                max={10}
                value={difficultyRpe}
                onChange={(e) => setDifficultyRpe(Number(e.target.value))}
                className="mt-2 w-full accent-[#087F73]"
              />
            </div>

            {/* Control / Form */}
            <div className="mt-5">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">Movement control</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {(
                  [
                    ['strict', 'Steady & controlled'],
                    ['mostly_good', 'Mostly good'],
                    ['fatigued_form', 'Slightly shaky'],
                    ['struggled', 'Tough today'],
                  ] as [TechniqueQuality, string][]
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setTechniqueQuality(val)}
                    className={`min-h-[40px] rounded-xl border px-3 text-xs font-semibold transition-colors ${
                      techniqueQuality === val
                        ? 'border-[#087F73] bg-[#087F73]/10 text-[#087F73] dark:text-teal-300'
                        : 'border-slate-200 bg-white text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Recovery feel */}
            <div className="mt-5">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">How do your legs feel?</p>
              <div className="mt-2 grid grid-cols-4 gap-1.5">
                {(
                  [
                    ['fresh', 'Fresh'],
                    ['normal', 'Normal'],
                    ['sore', 'Sore'],
                    ['fatigued', 'Tired'],
                  ] as [RecoveryState, string][]
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setRecoveryState(val)}
                    className={`min-h-[38px] rounded-xl border text-xs font-semibold transition-colors ${
                      recoveryState === val
                        ? 'border-[#087F73] bg-[#087F73]/10 text-[#087F73] dark:text-teal-300'
                        : 'border-slate-200 bg-white text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Pain check */}
            <div className="mt-5">
              <button
                type="button"
                onClick={() => setPainReported((v) => !v)}
                className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-xs font-semibold transition-colors ${
                  painReported
                    ? 'border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200'
                    : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-200'
                }`}
              >
                <span>Any knee pain or sharp discomfort?</span>
                <span className="font-bold">{painReported ? 'Yes' : 'No'}</span>
              </button>
              {painReported && (
                <div className="mt-2 space-y-2">
                  <textarea
                    rows={2}
                    value={painNotes}
                    onChange={(e) => setPainNotes(e.target.value)}
                    placeholder="Briefly note which exercise or area felt uncomfortable…"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#087F73] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                  <p className="text-[11px] text-amber-700 dark:text-amber-300">
                    Do not push through sharp or worsening pain. Consider checking with a physiotherapist or doctor if discomfort continues.
                  </p>
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={isSaving}
            onClick={() => void handleSaveWorkout()}
            className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-[#087F73] px-5 text-base font-bold text-white shadow-sm hover:bg-[#06695f] disabled:opacity-70"
          >
            {isSaving ? <Loader2 className="h-5 w-5 animate-spin" /> : <Check className="h-5 w-5" />}
            {isSaving ? 'Saving session…' : 'Save Session'}
          </button>
        </div>
      </div>
    );
  }

  // ── 3. SESSION SUMMARY ────────────────────────────────────────
  if (phase === 'summary') {
    return (
      <div className="min-h-screen bg-[#F6F8F7] px-4 py-10 dark:bg-slate-950">
        <div className="mx-auto max-w-lg space-y-5 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#087F73]/12 text-[#087F73]">
            <CheckCircle2 className="h-9 w-9" />
          </div>
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#087F73]">
              {KNOCK_KNEES_GOAL_TITLE} · Session Saved
            </p>
            <h1 className="mt-1 text-2xl font-bold text-[#101B3D] dark:text-white">
              Nice, calm work today
            </h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              {KNOCK_KNEES_GUIDANCE.whyRecoveryMatters}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-[11px] font-medium text-slate-500">Time</p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-[#101B3D] dark:text-white">
                {formatClock(savedSummary?.durationSeconds ?? elapsedSeconds)}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-[11px] font-medium text-slate-500">Sets</p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-[#101B3D] dark:text-white">
                {savedSummary?.completedSets ?? progressStats.completedSets}/{savedSummary?.totalSets ?? progressStats.totalSets}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-[11px] font-medium text-slate-500">Skipped</p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-[#101B3D] dark:text-white">
                {savedSummary?.skippedCount ?? progressStats.skippedCount}
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-emerald-200/70 bg-emerald-50/70 p-4 text-left text-xs leading-relaxed text-emerald-950 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
            {KNOCK_KNEES_GUIDANCE.whyConsistencyMatters}
          </div>

          <button
            type="button"
            onClick={onComplete}
            className="inline-flex min-h-[52px] w-full items-center justify-center rounded-2xl bg-[#087F73] px-5 text-base font-bold text-white shadow-sm hover:bg-[#06695f]"
          >
            Back to Weekly Routine
          </button>
        </div>
      </div>
    );
  }

  // ── 4. ACTIVE FOCUSED ONE-EXERCISE PLAYER ─────────────────────
  if (!activeEx) return null;

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F8F7] dark:bg-slate-950">
      {/* Compact Header */}
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-200/80 bg-[#F6F8F7]/95 px-3 py-2.5 backdrop-blur dark:border-slate-800 dark:bg-slate-950/95">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
          aria-label="Exit workout"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>

        <div className="text-center">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#087F73] dark:text-teal-400">
            {activeIsWarmup ? 'Warm-up & Mobility' : 'Main Exercise'}
          </p>
          <p className="text-xs font-semibold tabular-nums text-slate-600 dark:text-slate-300">
            {activeIndex + 1} of {exercises.length} · {formatClock(elapsedSeconds)}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => updateSettings({ soundEnabled: !soundEnabled })}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
            aria-label={soundEnabled ? 'Mute sound' : 'Enable sound'}
          >
            {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => setListOpen(true)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
            aria-label="Exercise list"
          >
            <List className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Thin progress bar */}
      <div className="h-1 w-full bg-slate-200 dark:bg-slate-800">
        <div
          className="h-full bg-[#087F73] transition-all duration-300"
          style={{
            width: `${
              progressStats.totalSets > 0
                ? Math.round((progressStats.completedSets / progressStats.totalSets) * 100)
                : 0
            }%`,
          }}
        />
      </div>

      {/* Main Content */}
      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col gap-3 px-4 pt-3 pb-32">
        {/* Form Demonstration (minimal, zero "3D" badge, non-overlapping controls) */}
        <ExerciseDemoPlayer
          exerciseId={activeEx.exerciseId}
          alt={activeEx.name}
          visualKey={activeDef?.visualKey || 'svg_glute_bridge'}
          paused={isPaused}
          minimal
          hideBadge
          separateControls
          aspectClass="h-[34dvh] min-h-[205px] max-h-[320px]"
        />

        {/* Rest Overlay Card (replaces action panel cleanly during rest) */}
        {restSecondsLeft !== null ? (
          <section className="rounded-3xl border border-emerald-200 bg-white p-5 text-center shadow-sm dark:border-emerald-900/60 dark:bg-slate-900">
            <p className="text-xs font-bold uppercase tracking-wider text-[#087F73]">
              Recovery Rest
            </p>
            <p className="mt-2 text-5xl font-bold tabular-nums tracking-tight text-[#101B3D] dark:text-white">
              {formatClock(restSecondsLeft)}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {restNextIndex !== null && exercises[restNextIndex]
                ? `Next: ${exercises[restNextIndex].name}`
                : `Next: Set ${currentSetIdx + 1} of ${activeEx.sets.length}`}
            </p>
            <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className="h-full bg-[#087F73] transition-all duration-500"
                style={{
                  width: `${Math.max(0, Math.min(100, (restSecondsLeft / Math.max(1, restTotalSeconds)) * 100))}%`,
                }}
              />
            </div>
            <div className="mt-4 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setRestPaused((v) => !v)}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {restPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                {restPaused ? 'Resume' : 'Pause'}
              </button>
              <button
                type="button"
                onClick={() => setRestSecondsLeft((s) => (s ?? 0) + 15)}
                className="inline-flex min-h-[42px] items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Plus className="h-3.5 w-3.5" />
                15s
              </button>
              <button
                type="button"
                onClick={handleSkipRest}
                className="inline-flex min-h-[42px] items-center gap-1 rounded-xl bg-[#087F73] px-4 text-xs font-bold text-white hover:bg-[#06695f]"
              >
                Skip Rest
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </section>
        ) : (
          <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h1 className="text-xl font-bold tracking-tight text-[#101B3D] dark:text-white">
                  {activeEx.name}
                </h1>
                <p className="mt-0.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                  {activeEx.targetSets} × {activeEx.targetReps}
                  {activeIsUnilateral ? ' · Both sides' : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInfoOpen(true)}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                aria-label="Exercise form cues"
              >
                <Info className="h-4 w-4" />
              </button>
            </div>

            {/* Set progress dots */}
            <div className="mt-3 flex items-center justify-between">
              <span className="text-xs font-bold text-[#101B3D] dark:text-slate-200">
                Set {currentSetIdx + 1} of {activeEx.sets.length}
              </span>
              <div className="flex items-center gap-1.5">
                {activeEx.sets.map((s, idx) => (
                  <span
                    key={s.setNumber}
                    className={`h-2.5 w-7 rounded-full transition-colors ${
                      s.completed
                        ? 'bg-[#087F73]'
                        : idx === currentSetIdx
                          ? 'bg-[#087F73]/35 ring-1 ring-[#087F73]'
                          : 'bg-slate-200 dark:bg-slate-700'
                    }`}
                  />
                ))}
              </div>
            </div>

            {/* Timed hold countdown OR clean rep target display */}
            {activeHoldTarget !== null ? (
              <div className="mt-3 flex items-center justify-between rounded-2xl bg-slate-50 px-4 py-3 dark:bg-slate-800/70">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Hold timer
                  </p>
                  <p className="text-3xl font-bold tabular-nums text-[#101B3D] dark:text-white">
                    {formatClock(holdSecondsLeft ?? activeHoldTarget)}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setHoldRunning(false);
                      setHoldSecondsLeft(activeHoldTarget);
                    }}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                    aria-label="Reset timer"
                  >
                    <RotateCcw className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleToggleHold}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#087F73] px-3.5 text-xs font-bold text-white"
                  >
                    {holdRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {holdRunning ? 'Pause' : 'Start'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-3 rounded-2xl bg-slate-50 px-4 py-3 text-center dark:bg-slate-800/70">
                <p className="text-2xl font-bold tabular-nums text-[#101B3D] dark:text-white">
                  {activeEx.targetReps}
                </p>
                {activePlanEx?.tempoNote && (
                  <p className="mt-1 text-xs leading-snug text-slate-500 dark:text-slate-400">
                    {activePlanEx.tempoNote}
                  </p>
                )}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Bottom Sticky Actions */}
      <footer className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200/80 bg-white/95 px-4 py-3 backdrop-blur dark:border-slate-800 dark:bg-slate-950/95">
        <div className="mx-auto flex max-w-lg items-center gap-2">
          <button
            type="button"
            onClick={() => setIsPaused((v) => !v)}
            className="inline-flex min-h-[48px] w-12 shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
            aria-label={isPaused ? 'Resume workout' : 'Pause workout'}
          >
            {isPaused ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}
          </button>

          <button
            type="button"
            onClick={handleSkipExercise}
            className="inline-flex min-h-[48px] items-center justify-center gap-1 rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
          >
            <SkipForward className="h-4 w-4" />
            Skip
          </button>

          {allSetsDoneForActive ? (
            <button
              type="button"
              onClick={() => {
                const nextIdx = findNextIncompleteExercise(exercises, activeIndex);
                if (nextIdx === null) {
                  setPhase('feedback');
                } else {
                  setActiveIndex(nextIdx);
                }
              }}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-1.5 rounded-2xl bg-[#087F73] px-4 text-sm font-bold text-white hover:bg-[#06695f]"
            >
              {findNextIncompleteExercise(exercises, activeIndex) === null
                ? 'Finish Session'
                : 'Next Exercise'}
              <ArrowRight className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleCompleteSet}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-1.5 rounded-2xl bg-[#087F73] px-4 text-sm font-bold text-white hover:bg-[#06695f]"
            >
              <Check className="h-4 w-4" />
              Complete Set {currentSetIdx + 1}
            </button>
          )}
        </div>
      </footer>

      {/* Exercise Info Drawer */}
      {infoOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-3 sm:items-center"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInfoOpen(false);
          }}
        >
          <div className="w-full max-w-md max-h-[82vh] overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl dark:bg-slate-900">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-[#101B3D] dark:text-white">{activeEx.name}</h2>
                <p className="text-xs text-slate-500">{activeEx.targetSets} × {activeEx.targetReps}</p>
              </div>
              <button
                type="button"
                onClick={() => setInfoOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {activeDef?.primaryMuscles?.length ? (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {activeDef.primaryMuscles.map((m) => (
                  <span
                    key={m}
                    className="rounded-full bg-[#087F73]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#087F73] dark:text-teal-300"
                  >
                    {m}
                  </span>
                ))}
              </div>
            ) : null}

            {activeDef?.instructions?.length ? (
              <div className="mt-4">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">How to perform</p>
                <ul className="mt-1.5 space-y-1.5 text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                  {activeDef.instructions.map((step, i) => (
                    <li key={i} className="flex gap-2">
                      <span className="font-bold text-[#087F73]">{i + 1}.</span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {activeDef?.commonMistakes?.length ? (
              <div className="mt-4">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Watch out for</p>
                <ul className="mt-1.5 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                  {activeDef.commonMistakes.map((m, i) => (
                    <li key={i}>• {m}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="mt-4 rounded-xl bg-amber-50 p-3 text-[11px] leading-snug text-amber-900 dark:bg-amber-950/35 dark:text-amber-200">
              {KNOCK_KNEES_SAFETY_POINTS[2]} {KNOCK_KNEES_SAFETY_POINTS[3]}
            </div>
          </div>
        </div>
      )}

      {/* Exercise List Drawer */}
      {listOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-3 sm:items-center"
          onClick={(e) => {
            if (e.target === e.currentTarget) setListOpen(false);
          }}
        >
          <div className="w-full max-w-md max-h-[80vh] overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#101B3D] dark:text-white">Session Exercises</h2>
              <button
                type="button"
                onClick={() => setListOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
              {exercises.map((ex, idx) => {
                const done = ex.sets.every((s) => s.completed);
                const active = idx === activeIndex;
                return (
                  <li key={ex.exerciseId}>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveIndex(idx);
                        setRestSecondsLeft(null);
                        setListOpen(false);
                      }}
                      className={`flex w-full items-center justify-between gap-3 py-2.5 px-2 text-left rounded-xl transition-colors ${
                        active ? 'bg-[#087F73]/10' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[#101B3D] dark:text-slate-100">
                          {ex.name}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {isKnockKneesWarmupItem(ex.exerciseId) ? 'Warm-up' : 'Main'} · {ex.targetSets} × {ex.targetReps}
                        </p>
                      </div>
                      <span className="shrink-0 text-xs font-semibold">
                        {done ? (
                          <CheckCircle2 className="h-4 w-4 text-[#087F73]" />
                        ) : ex.skipped ? (
                          <span className="text-slate-400">Skipped</span>
                        ) : (
                          <span className="text-slate-500 tabular-nums">
                            {ex.sets.filter((s) => s.completed).length}/{ex.sets.length}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <button
              type="button"
              onClick={() => {
                setListOpen(false);
                setPhase('feedback');
              }}
              className="mt-4 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              End &amp; Check In
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
