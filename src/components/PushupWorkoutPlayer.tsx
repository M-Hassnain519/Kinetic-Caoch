import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  List,
  Loader2,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SkipForward,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getExerciseById } from '../data/exercises';
import { requestAIAdaptation, requestPushupWeekAI } from '../lib/api';
import {
  canLaunchPlanDay,
  isWorkoutLogFullCompletion,
  resolveRecordSyncStatus,
} from '../lib/progressionRules';
import {
  getPushupFinalSummary,
  getPushupInitialMax,
  getPushupOriginalTarget,
  isPushupWarmupDisplayItem,
  PUSHUP_TOTAL_WEEKS,
  summarizePreviousWeekForAI,
} from '../lib/pushupWeekly';
import {
  findCompletedPushupSessionLog,
  getPushupPartialLogId,
  getPushupStableAttemptId,
  getPushupStableLogId,
  isPushupDayCompleted,
} from '../lib/pushupSession';
import { buildLocalAdaptation, buildPushupWeekLocal } from '../utils/planGenerator';
import { ExerciseDemoPlayer, preloadExercise3DDemo } from './ExerciseDemoPlayer';
import {
  computeWorkoutBestRepsOnly,
  computeWorkoutHistoryContext,
  finalizeLoggedExercisesForSave,
  inferExerciseMetric,
  parsePrescription,
  parseStrictActualValue,
  summarizeWorkoutExercises,
  validateSetValueInput,
} from '../lib/workoutMetrics';
import {
  extractReassessmentHistory,
  formatReassessmentSummariesForAI,
} from '../lib/reassessment';
import {
  playPrepTick,
  playSetCompleteChime,
  playWorkoutCompleteChime,
  speakCoachingCue,
  stopSpeech,
  triggerRestCompleteFeedback,
  unlockWorkoutAudio,
} from '../lib/workoutFeedback';
import {
  isSpeechSupported,
  isWakeLockSupported,
  PREP_TIMER_OPTIONS,
  useAppSettings,
  type PrepTimerSeconds,
} from '../lib/appSettings';
import { resolveLocale } from '../lib/i18n';
import type {
  ActiveWorkoutDraft,
  AdaptationResult,
  LoggedExercise,
  PlanDay,
  PostWorkoutFeedback,
  RecoveryState,
  TechniqueQuality,
  TrainingPlan,
  WorkoutLog,
} from '../types/fitness';

export interface PushupWorkoutPlayerProps {
  plan: TrainingPlan;
  weekNumber: number;
  day: PlanDay;
  programDay?: number;
  initialDraft?: ActiveWorkoutDraft | null;
  onExit: () => void;
  onComplete: () => void;
}

type PlayerPhase = 'ready' | 'prep' | 'active' | 'feedback' | 'summary';
type FinishGuardState = null | 'empty' | 'partial';

function formatClock(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function resolveRestSeconds(raw?: number, overrideSeconds?: number | null): number {
  if (typeof overrideSeconds === 'number' && Number.isFinite(overrideSeconds) && overrideSeconds > 0) {
    return Math.min(300, Math.max(15, Math.round(overrideSeconds)));
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return Math.min(300, Math.max(15, Math.round(raw)));
  }
  return 60;
}

function getBetweenExerciseRest(restSeconds?: number): number {
  const base = resolveRestSeconds(restSeconds);
  return Math.min(180, Math.max(45, base + 15));
}

function buildInitialExercises(day: PlanDay): LoggedExercise[] {
  return day.exercises.map((pe) => {
    const ex = getExerciseById(pe.exerciseId);
    const parsed = parsePrescription(pe.reps, Boolean(ex?.isTimeBased));
    const defaultInput = parsed.suggestedValue !== null ? String(parsed.suggestedValue) : '';
    return {
      exerciseId: pe.exerciseId,
      name: ex?.name || pe.exerciseId,
      targetSets: pe.sets,
      targetReps: pe.reps,
      metricType: parsed.metricType,
      unit: parsed.unit,
      isRangeTarget: parsed.mode === 'range',
      skipped: false,
      sets: Array.from({ length: pe.sets }, (_, i) => ({
        setNumber: i + 1,
        targetReps: pe.reps,
        actualReps: defaultInput,
        actualValue: parsed.suggestedValue ?? undefined,
        unit: parsed.unit || undefined,
        completed: false,
      })),
    };
  });
}

function hydrateDraftExercises(draftExercises: LoggedExercise[]): LoggedExercise[] {
  return draftExercises.map((ex) => {
    const catalog = getExerciseById(ex.exerciseId);
    const parsed = parsePrescription(ex.targetReps, Boolean(catalog?.isTimeBased));
    const resolvedMetric = ex.metricType || parsed.metricType;
    const resolvedUnit = ex.unit ?? parsed.unit;
    return {
      ...ex,
      metricType: resolvedMetric,
      unit: resolvedUnit,
      isRangeTarget: ex.isRangeTarget ?? parsed.mode === 'range',
      skipped: Boolean(ex.skipped),
      sets: ex.sets.map((s) => {
        const cleanVal = parseStrictActualValue(s.actualReps, s.actualValue);
        return {
          ...s,
          unit: s.unit || resolvedUnit || undefined,
          actualValue: cleanVal ?? undefined,
        };
      }),
    };
  });
}

/**
 * Resolve the next target set/exercise to preview during rest or auto-advance.
 * Pure helper so unit tests can assert Skip Rest never skips an exercise.
 */
export function resolveNextActionAfterRest(
  exercises: LoggedExercise[],
  currentIdx: number,
): { nextIdx: number; nextSetIdx: number; label: string } {
  const curr = exercises[currentIdx];
  const nextIncompleteInCurr = curr ? curr.sets.findIndex((s) => !s.completed) : -1;
  if (nextIncompleteInCurr !== -1) {
    return {
      nextIdx: currentIdx,
      nextSetIdx: nextIncompleteInCurr,
      label: `Set ${nextIncompleteInCurr + 1} of ${curr.sets.length}`,
    };
  }
  const nextExIdx = currentIdx + 1 < exercises.length ? currentIdx + 1 : currentIdx;
  const nextEx = exercises[nextExIdx];
  const firstOpen = nextEx ? Math.max(0, nextEx.sets.findIndex((s) => !s.completed)) : 0;
  return {
    nextIdx: nextExIdx,
    nextSetIdx: firstOpen,
    label: nextEx ? `Set ${firstOpen + 1} of ${nextEx.sets.length}` : '',
  };
}

export const PushupWorkoutPlayer: React.FC<PushupWorkoutPlayerProps> = ({
  plan,
  weekNumber,
  day,
  programDay,
  initialDraft,
  onExit,
  onComplete,
}) => {
  const {
    user,
    syncStatus,
    pendingSyncWorkoutIds,
    profile,
    plans,
    workouts,
    assessments,
    setActiveDraft,
    logWorkoutAndAdapt,
    updatePlan,
    acceptPendingAdaptation,
    declinePendingAdaptation,
  } = useApp();
  const { settings: appSettings, updateSettings: updateAppSettings } = useAppSettings();
  const speechSupported = isSpeechSupported();

  // Start downloading the 3D demo chunk immediately on mount
  useEffect(() => {
    preloadExercise3DDemo();
  }, []);

  const livePlan = plans.find((p) => p.id === plan.id) || plan;
  const liveWeek = livePlan.weeks.find((w) => w.weekNumber === weekNumber);
  const liveDay = liveWeek?.days.find((d) => d.id === day.id) || day;
  const isSundayPushupTest = Boolean(liveDay.isWeeklyTest);
  const previousTestBaseline =
    typeof liveDay.previousMaxReps === 'number'
      ? liveDay.previousMaxReps
      : getPushupInitialMax(livePlan);
  const originalPushupTarget = getPushupOriginalTarget(livePlan);
  const initialPushupMax = getPushupInitialMax(livePlan);
  const resolvedProgramDay =
    programDay ?? liveDay.programDay ?? (weekNumber - 1) * 7 + (liveDay.weekDay || 1);

  const completedLog = useMemo(
    () => findCompletedPushupSessionLog(workouts, livePlan.id, weekNumber, liveDay.id),
    [workouts, livePlan.id, weekNumber, liveDay.id],
  );
  const isAlreadyCompleted = Boolean(liveDay.completed || completedLog);

  const matchesDraft = Boolean(
    !isAlreadyCompleted &&
      initialDraft &&
      initialDraft.planId === livePlan.id &&
      initialDraft.weekNumber === weekNumber &&
      initialDraft.dayId === liveDay.id,
  );
  const draftWasStarted = Boolean(
    matchesDraft &&
      initialDraft &&
      (initialDraft.started === true ||
        initialDraft.phase === 'feedback' ||
        (initialDraft.phase === 'active' && (initialDraft.elapsedSeconds ?? 0) > 0)),
  );

  const accessCheck = useMemo(
    () => canLaunchPlanDay(livePlan, weekNumber, liveDay.id, workouts, isAlreadyCompleted ? null : initialDraft),
    [livePlan, weekNumber, liveDay.id, workouts, initialDraft, isAlreadyCompleted],
  );

  const attemptIdRef = useRef<string>(
    matchesDraft && initialDraft?.attemptId
      ? initialDraft.attemptId
      : getPushupStableAttemptId(livePlan.id, weekNumber, liveDay.id),
  );
  const startingRef = useRef<boolean>(false);

  const [exercises, setExercises] = useState<LoggedExercise[]>(() =>
    matchesDraft && initialDraft?.exercises?.length
      ? hydrateDraftExercises(initialDraft.exercises)
      : buildInitialExercises(day),
  );
  const [currentIdx, setCurrentIdx] = useState(() =>
    matchesDraft && initialDraft
      ? Math.min(Math.max(0, initialDraft.currentExerciseIndex), Math.max(0, day.exercises.length - 1))
      : 0,
  );
  const [phase, setPhase] = useState<PlayerPhase>(() => {
    if (!matchesDraft || !initialDraft) return 'ready';
    if (initialDraft.phase === 'feedback') return 'feedback';
    if (draftWasStarted) return 'active';
    return 'ready';
  });
  const [started, setStarted] = useState<boolean>(draftWasStarted);

  // Elapsed workout clock (timestamp-anchored)
  const [accumulatedSec, setAccumulatedSec] = useState<number>(() =>
    matchesDraft && initialDraft ? Math.max(0, Math.floor(initialDraft.elapsedSeconds ?? 0)) : 0,
  );
  const [paused, setPaused] = useState<boolean>(() => (!draftWasStarted ? true : Boolean(initialDraft?.paused)));
  const [runStartedAt, setRunStartedAt] = useState<number | null>(() => {
    if (!draftWasStarted || initialDraft?.paused) return null;
    return typeof initialDraft?.runStartedAt === 'number' && initialDraft.runStartedAt > 0
      ? initialDraft.runStartedAt
      : Date.now();
  });
  const [elapsedSec, setElapsedSec] = useState<number>(() => {
    if (!matchesDraft || !initialDraft) return 0;
    const base = Math.max(0, Math.floor(initialDraft.elapsedSeconds ?? 0));
    if (draftWasStarted && !initialDraft.paused && typeof initialDraft.runStartedAt === 'number') {
      return base + Math.max(0, Math.floor((Date.now() - initialDraft.runStartedAt) / 1000));
    }
    return base;
  });

  // Preparation countdown (default 15s from appSettings)
  const [prepEndAt, setPrepEndAt] = useState<number | null>(null);
  const [prepRemaining, setPrepRemaining] = useState<number>(0);

  // Rest countdown (timestamp-anchored across backgrounding)
  const [restEndAt, setRestEndAt] = useState<number | null>(() => {
    if (!draftWasStarted || !initialDraft || initialDraft.paused) return null;
    return initialDraft.restEndAt && initialDraft.restEndAt > Date.now() ? initialDraft.restEndAt : null;
  });
  const [restRemainingPaused, setRestRemainingPaused] = useState<number>(() => {
    if (!matchesDraft || !initialDraft) return 0;
    if (initialDraft.paused && (initialDraft.restRemainingPaused || 0) > 0) {
      return initialDraft.restRemainingPaused || 0;
    }
    if (initialDraft.paused && initialDraft.restEndAt && initialDraft.restEndAt > Date.now()) {
      return Math.max(0, Math.ceil((initialDraft.restEndAt - Date.now()) / 1000));
    }
    return 0;
  });
  const [restLabel, setRestLabel] = useState<string>(() =>
    matchesDraft && initialDraft?.restLabel ? initialDraft.restLabel : 'Rest',
  );
  const [restRemaining, setRestRemaining] = useState<number>(() => {
    if (!draftWasStarted || !initialDraft) return 0;
    if (initialDraft.paused) return Math.max(0, initialDraft.restRemainingPaused || 0);
    if (initialDraft.restEndAt && initialDraft.restEndAt > Date.now()) {
      return Math.max(0, Math.ceil((initialDraft.restEndAt - Date.now()) / 1000));
    }
    return 0;
  });
  const [restTotalDuration, setRestTotalDuration] = useState<number>(60);
  const [restPausedLocal, setRestPausedLocal] = useState<boolean>(false);
  const [restTargetIdx, setRestTargetIdx] = useState<number | null>(null);

  // Per-set timed exercise countdown (for warm-ups like wrist circles, arm circles, crossovers)
  const [workTimerRemaining, setWorkTimerRemaining] = useState<number>(0);
  const [workTimerRunning, setWorkTimerRunning] = useState<boolean>(false);
  const workTimerKeyRef = useRef<string>('');

  // UI popovers
  const [showAudioSheet, setShowAudioSheet] = useState(false);
  const [showExerciseList, setShowExerciseList] = useState(false);
  const [setErrors, setSetErrors] = useState<Record<string, string>>({});
  const [finishGuard, setFinishGuard] = useState<FinishGuardState>(null);

  // Sunday Max Strict Push-up Test state
  const [testMaxInput, setTestMaxInput] = useState<number>(() =>
    typeof day.recordedTestMaxReps === 'number'
      ? day.recordedTestMaxReps
      : Math.max(1, previousTestBaseline),
  );
  const [testCountdown, setTestCountdown] = useState<number>(0);
  const [testFormConfirmed, setTestFormConfirmed] = useState<boolean>(false);
  const [savedTestMaxReps, setSavedTestMaxReps] = useState<number | null>(null);

  // Feedback & summary state
  const [completedAsPlanned, setCompletedAsPlanned] = useState(true);
  const [difficultyRpe, setDifficultyRpe] = useState(6);
  const [techniqueQuality, setTechniqueQuality] = useState<TechniqueQuality>('strict');
  const [recoveryState, setRecoveryState] = useState<RecoveryState>('normal');
  const [painReported, setPainReported] = useState(false);
  const [painNotes, setPainNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [savedOffline, setSavedOffline] = useState(false);
  const [adaptError, setAdaptError] = useState<string | null>(null);
  const [adaptationResult, setAdaptationResult] = useState<AdaptationResult | null>(null);
  const [adaptationDecision, setAdaptationDecision] = useState<'pending' | 'accepted' | 'declined'>('pending');
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [savedLogId, setSavedLogId] = useState<string | null>(null);
  const [savedWasFullCompletion, setSavedWasFullCompletion] = useState<boolean>(true);
  const [genNextWeekBusy, setGenNextWeekBusy] = useState<boolean>(false);
  const [genNextWeekError, setGenNextWeekError] = useState<string | null>(null);
  const [generatedNextWeekInfo, setGeneratedNextWeekInfo] = useState<{
    weekNumber: number;
    source: 'ai' | 'local_engine';
  } | null>(null);

  // Stable live refs for timers & audio callbacks
  const completedRef = useRef<boolean>(false);
  const setActionLockRef = useRef<number>(0);
  const lastPrepTickRef = useRef<number>(-1);
  const soundEnabledRef = useRef<boolean>(appSettings.soundEnabled);
  soundEnabledRef.current = appSettings.soundEnabled;
  const audioVolumeRef = useRef<number>(appSettings.audioVolume);
  audioVolumeRef.current = appSettings.audioVolume;
  const voiceOptsRef = useRef({
    enabled: appSettings.voiceEnabled,
    engine: appSettings.voiceEngine,
    voiceURI: appSettings.voiceURI,
    lang: resolveLocale(profile.language),
    volume: appSettings.audioVolume,
  });
  voiceOptsRef.current = {
    enabled: appSettings.voiceEnabled,
    engine: appSettings.voiceEngine,
    voiceURI: appSettings.voiceURI,
    lang: resolveLocale(profile.language),
    volume: appSettings.audioVolume,
  };
  const restOverrideRef = useRef<number | null>(appSettings.restTimerSeconds);
  restOverrideRef.current = appSettings.restTimerSeconds;
  const accumulatedRef = useRef<number>(accumulatedSec);
  accumulatedRef.current = accumulatedSec;
  const runStartedAtRef = useRef<number | null>(runStartedAt);
  runStartedAtRef.current = runStartedAt;
  const restEndAtRef = useRef<number | null>(restEndAt);
  restEndAtRef.current = restEndAt;
  const restPausedRef = useRef<number>(restRemainingPaused);
  restPausedRef.current = restRemainingPaused;
  const restLabelRef = useRef<string>(restLabel);
  restLabelRef.current = restLabel;
  const restTargetIdxRef = useRef<number | null>(restTargetIdx);
  restTargetIdxRef.current = restTargetIdx;
  const exercisesRef = useRef<LoggedExercise[]>(exercises);
  exercisesRef.current = exercises;

  // Derived workout metadata
  const currentLogged = exercises[currentIdx];
  const currentPlanEx = day.exercises[currentIdx];
  const currentCatalog = getExerciseById(currentLogged.exerciseId);
  const currentMetric = inferExerciseMetric(currentLogged);
  const isTimeExercise = currentMetric.metricType === 'time';
  const activeSetIdx = Math.max(0, currentLogged.sets.findIndex((s) => !s.completed));
  const currentSet = currentLogged.sets[activeSetIdx] || currentLogged.sets[0];
  const allSetsDoneForCurrent = currentLogged.sets.every((s) => s.completed);
  const isCurrentTestExercise = isSundayPushupTest && currentIdx === exercises.length - 1;
  const isResting = phase === 'active' && restRemaining > 0;

  const exerciseSummary = useMemo(() => summarizeWorkoutExercises(exercises), [exercises]);
  const completedSetsTotal = exerciseSummary.completedSets;
  const totalSetsTarget = exerciseSummary.totalSets;
  const progressPct = totalSetsTarget > 0 ? Math.min(100, (completedSetsTotal / totalSetsTarget) * 100) : 0;

  // Split exercises cleanly into Warm-up vs Main Workout (scapular-pushup strictly Warm-up!)
  const { warmupItems, mainItems } = useMemo(() => {
    const warm: { idx: number; pe: PlanDay['exercises'][number]; ex: LoggedExercise }[] = [];
    const main: { idx: number; pe: PlanDay['exercises'][number]; ex: LoggedExercise }[] = [];
    day.exercises.forEach((pe, idx) => {
      const item = { idx, pe, ex: exercises[idx] };
      if (!isSundayPushupTest && isPushupWarmupDisplayItem(pe.exerciseId, pe.sets, pe.restSeconds)) {
        warm.push(item);
      } else {
        main.push(item);
      }
    });
    return { warmupItems: warm, mainItems: main };
  }, [day.exercises, exercises, isSundayPushupTest]);

  const nextScheduledDay = useMemo(() => {
    let found = false;
    for (const w of plan.weeks) {
      for (const d of w.days) {
        if (found && !d.completed) return d;
        if (w.weekNumber === weekNumber && d.id === day.id) found = true;
      }
    }
    return null;
  }, [plan, weekNumber, day.id]);

  // Which exercise should the single persistent 3D demo show RIGHT NOW?
  const previewIdx = isResting && restTargetIdx !== null ? restTargetIdx : currentIdx;
  const previewLogged = exercises[previewIdx] || currentLogged;
  const previewCatalog = getExerciseById(previewLogged.exerciseId);
  const previewNextMeta = useMemo(() => {
    if (!isResting) return null;
    const targetIdx = restTargetIdx ?? currentIdx;
    const targetEx = exercises[targetIdx];
    if (!targetEx) return null;
    const openSet = targetEx.sets.findIndex((s) => !s.completed);
    const setNum = openSet === -1 ? targetEx.sets.length : openSet + 1;
    return {
      name: targetEx.name,
      setLabel: `Set ${setNum} of ${targetEx.sets.length} · ${targetEx.targetReps}`,
    };
  }, [isResting, restTargetIdx, currentIdx, exercises]);

  // Reset per-set work timer when switching to a new time-based exercise/set
  useEffect(() => {
    const key = `${currentIdx}:${activeSetIdx}`;
    if (workTimerKeyRef.current !== key) {
      workTimerKeyRef.current = key;
      setWorkTimerRunning(false);
      if (isTimeExercise) {
        const parsed = parsePrescription(currentLogged.targetReps, true);
        setWorkTimerRemaining(parsed.suggestedValue || 30);
      } else {
        setWorkTimerRemaining(0);
      }
    }
  }, [currentIdx, activeSetIdx, isTimeExercise, currentLogged.targetReps]);

  // Stop speech when leaving player
  useEffect(() => {
    return () => {
      stopSpeech();
    };
  }, []);

  // Keep Screen Wake Lock active during workout
  useEffect(() => {
    if (!appSettings.keepScreenOn || (phase !== 'active' && phase !== 'prep') || paused || !isWakeLockSupported()) {
      return;
    }
    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;
    const acquire = async () => {
      try {
        const wl = await navigator.wakeLock.request('screen');
        if (cancelled) {
          void wl.release().catch(() => {});
          return;
        }
        sentinel = wl;
      } catch {
        // Ignore wake lock failures
      }
    };
    void acquire();
    return () => {
      cancelled = true;
      if (sentinel) void sentinel.release().catch(() => {});
    };
  }, [appSettings.keepScreenOn, phase, paused]);

  const computeLiveElapsed = useCallback((): number => {
    const start = runStartedAtRef.current;
    if (start !== null) {
      return accumulatedRef.current + Math.max(0, Math.floor((Date.now() - start) / 1000));
    }
    return accumulatedRef.current;
  }, []);

  // Persist draft cleanly so refresh/navigation preserves exact state
  const persistDraftNow = useCallback(
    (overrides?: Partial<ActiveWorkoutDraft>) => {
      if (phase === 'summary' || completedRef.current || isAlreadyCompleted) return;
      const isActivelyRunning =
        !paused && started && phase === 'active' && runStartedAtRef.current !== null;
      const savedElapsed = isActivelyRunning ? accumulatedRef.current : computeLiveElapsed();
      setActiveDraft({
        planId: livePlan.id,
        goalId: livePlan.goalId,
        weekNumber,
        dayId: liveDay.id,
        dayTitle: liveDay.title,
        programDay: resolvedProgramDay,
        attemptId: attemptIdRef.current,
        startedAt: Date.now() - computeLiveElapsed() * 1000,
        elapsedSeconds: started ? savedElapsed : 0,
        currentExerciseIndex: currentIdx,
        exercises,
        paused,
        restEndAt: paused || restPausedLocal ? null : restEndAtRef.current,
        restRemainingPaused: paused || restPausedLocal ? restPausedRef.current : 0,
        restLabel: restLabelRef.current,
        phase: phase === 'prep' ? 'ready' : phase,
        started,
        runStartedAt: isActivelyRunning ? runStartedAtRef.current : null,
        restCompleted: false,
        ...overrides,
      });
    },
    [
      computeLiveElapsed,
      currentIdx,
      exercises,
      isAlreadyCompleted,
      liveDay.id,
      liveDay.title,
      livePlan.goalId,
      livePlan.id,
      paused,
      phase,
      resolvedProgramDay,
      restPausedLocal,
      setActiveDraft,
      started,
      weekNumber,
    ],
  );

  useEffect(() => {
    if (isAlreadyCompleted) return;
    if (!started && (phase === 'ready' || phase === 'prep')) return;
    if (!accessCheck.allowed && phase !== 'summary') return;
    persistDraftNow();
  }, [
    exercises,
    currentIdx,
    paused,
    phase,
    started,
    runStartedAt,
    restEndAt,
    restRemainingPaused,
    restPausedLocal,
    accessCheck.allowed,
    isAlreadyCompleted,
    persistDraftNow,
  ]);

  // Timestamp-anchored workout clock
  useEffect(() => {
    if (!started || paused || phase !== 'active' || runStartedAt === null) return;
    const syncClock = () => {
      setElapsedSec(accumulatedRef.current + Math.max(0, Math.floor((Date.now() - runStartedAt) / 1000)));
    };
    syncClock();
    const id = window.setInterval(syncClock, 500);
    const onVis = () => {
      if (document.visibilityState === 'visible') syncClock();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [started, paused, phase, runStartedAt]);

  // Begin active exercise session cleanly after prep countdown reaches 0
  const beginActiveSession = useCallback(() => {
    const now = Date.now();
    setPrepEndAt(null);
    setPrepRemaining(0);
    lastPrepTickRef.current = -1;
    setStarted(true);
    setPaused(false);
    setPhase('active');
    setAccumulatedSec(0);
    accumulatedRef.current = 0;
    setElapsedSec(0);
    setRunStartedAt(now);
    runStartedAtRef.current = now;
    setFinishGuard(null);
    playPrepTick(true, soundEnabledRef.current, audioVolumeRef.current);
    const firstExName = getExerciseById(day.exercises[0]?.exerciseId || '')?.name || day.title;
    speakCoachingCue(`Exercise starting: ${firstExName}.`, voiceOptsRef.current);
  }, [day.exercises, day.title]);

  const handleStartWorkout = () => {
    if (isAlreadyCompleted || startingRef.current) return;
    startingRef.current = true;
    unlockWorkoutAudio();
    if (draftWasStarted || completedSetsTotal > 0 || elapsedSec > 0) {
      const now = Date.now();
      setStarted(true);
      setPaused(false);
      setRunStartedAt(now);
      runStartedAtRef.current = now;
      setPhase('active');
      startingRef.current = false;
      return;
    }
    const prepSec = appSettings.prepTimerSeconds;
    if (prepSec > 0 && phase === 'ready') {
      const endAt = Date.now() + prepSec * 1000;
      lastPrepTickRef.current = prepSec;
      setPrepEndAt(endAt);
      setPrepRemaining(prepSec);
      setPhase('prep');
      const firstExName = getExerciseById(liveDay.exercises[0]?.exerciseId || '')?.name || liveDay.title;
      speakCoachingCue(`Get ready. First exercise: ${firstExName}.`, voiceOptsRef.current);
      window.setTimeout(() => {
        startingRef.current = false;
      }, 300);
      return;
    }
    beginActiveSession();
    startingRef.current = false;
  };

  // Timestamp-anchored Preparation Countdown (15s default — never starts exercise timer early!)
  useEffect(() => {
    if (phase !== 'prep' || prepEndAt === null) return;
    const tick = () => {
      const rem = Math.max(0, Math.ceil((prepEndAt - Date.now()) / 1000));
      setPrepRemaining(rem);
      if (rem <= 0) {
        beginActiveSession();
        return;
      }
      if (rem <= 3 && rem !== lastPrepTickRef.current) {
        lastPrepTickRef.current = rem;
        playPrepTick(false, soundEnabledRef.current, audioVolumeRef.current);
        speakCoachingCue(String(rem), { ...voiceOptsRef.current, interrupt: true });
      }
    };
    tick();
    const id = window.setInterval(tick, 200);
    const onVis = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [phase, prepEndAt, beginActiveSession]);

  // Timestamp-anchored Rest Countdown (pauses accurately, auto-advances to target set/exercise without skipping!)
  const finishRestNow = useCallback((announce: boolean) => {
    const targetIdx = restTargetIdxRef.current;
    setRestEndAt(null);
    restEndAtRef.current = null;
    setRestRemainingPaused(0);
    restPausedRef.current = 0;
    setRestRemaining(0);
    setRestPausedLocal(false);
    setRestTargetIdx(null);
    restTargetIdxRef.current = null;

    if (targetIdx !== null && targetIdx >= 0 && targetIdx < exercisesRef.current.length) {
      setCurrentIdx(targetIdx);
    }

    if (announce) {
      const nextName =
        targetIdx !== null ? exercisesRef.current[targetIdx]?.name : undefined;
      triggerRestCompleteFeedback(soundEnabledRef.current, audioVolumeRef.current);
      speakCoachingCue(
        nextName ? `Rest finished. Next exercise: ${nextName}.` : 'Rest finished. Ready to go.',
        voiceOptsRef.current,
      );
    }
  }, []);

  useEffect(() => {
    if (!started || phase !== 'active') return;
    if (paused || restPausedLocal) {
      setRestRemaining(restRemainingPaused);
      return;
    }
    if (restEndAt === null) {
      setRestRemaining(0);
      return;
    }
    const updateRest = () => {
      const rem = Math.max(0, Math.ceil((restEndAt - Date.now()) / 1000));
      setRestRemaining(rem);
      if (rem === 0) {
        finishRestNow(true);
      }
    };
    updateRest();
    const id = window.setInterval(updateRest, 200);
    const onVis = () => {
      if (document.visibilityState === 'visible') updateRest();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [started, phase, restEndAt, paused, restPausedLocal, restRemainingPaused, finishRestNow]);

  // Timed warm-up work interval countdown
  useEffect(() => {
    if (!workTimerRunning || paused || isResting) return;
    if (workTimerRemaining <= 0) {
      setWorkTimerRunning(false);
      return;
    }
    const id = window.setInterval(() => {
      setWorkTimerRemaining((prev) => {
        if (prev <= 1) {
          setWorkTimerRunning(false);
          playSetCompleteChime(soundEnabledRef.current, audioVolumeRef.current);
          speakCoachingCue('Time is up. Set completed.', voiceOptsRef.current);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [workTimerRunning, workTimerRemaining, paused, isResting]);

  // Sunday Max Test 3-second countdown
  useEffect(() => {
    if (testCountdown <= 0) return;
    playPrepTick(testCountdown === 1, soundEnabledRef.current, audioVolumeRef.current);
    if (testCountdown === 1) {
      speakCoachingCue('Go! Strict form push-ups.', voiceOptsRef.current);
    }
    const id = window.setTimeout(() => {
      setTestCountdown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(id);
  }, [testCountdown]);

  const startRest = (seconds: number, label: string, nextExerciseIndex: number) => {
    const cleanSec = Math.min(300, Math.max(15, Math.round(seconds)));
    setRestLabel(label);
    restLabelRef.current = label;
    setRestTotalDuration(cleanSec);
    setRestTargetIdx(nextExerciseIndex);
    restTargetIdxRef.current = nextExerciseIndex;
    setRestPausedLocal(false);
    setRestRemaining(cleanSec);
    if (paused) {
      setRestEndAt(null);
      restEndAtRef.current = null;
      setRestRemainingPaused(cleanSec);
      restPausedRef.current = cleanSec;
    } else {
      const endAt = Date.now() + cleanSec * 1000;
      setRestRemainingPaused(0);
      restPausedRef.current = 0;
      setRestEndAt(endAt);
      restEndAtRef.current = endAt;
    }
  };

  const addRestSeconds = (extraSeconds: number) => {
    setRestTotalDuration((prev) => Math.max(prev + extraSeconds, restRemaining + extraSeconds));
    if (paused || restPausedLocal) {
      setRestRemainingPaused((prev) => {
        const next = Math.min(600, prev + extraSeconds);
        restPausedRef.current = next;
        setRestRemaining(next);
        return next;
      });
      return;
    }
    setRestEndAt((prev) => {
      const base = prev && prev > Date.now() ? prev : Date.now();
      const next = Math.min(Date.now() + 600_000, base + extraSeconds * 1000);
      restEndAtRef.current = next;
      setRestRemaining(Math.max(0, Math.ceil((next - Date.now()) / 1000)));
      return next;
    });
  };

  const toggleRestPause = () => {
    if (!isResting) return;
    if (!restPausedLocal) {
      const rem = restEndAtRef.current
        ? Math.max(0, Math.ceil((restEndAtRef.current - Date.now()) / 1000))
        : restRemaining;
      setRestRemainingPaused(rem);
      restPausedRef.current = rem;
      setRestRemaining(rem);
      setRestEndAt(null);
      restEndAtRef.current = null;
      setRestPausedLocal(true);
    } else {
      const rem = restPausedRef.current > 0 ? restPausedRef.current : restRemaining;
      const endAt = Date.now() + rem * 1000;
      setRestEndAt(endAt);
      restEndAtRef.current = endAt;
      setRestRemainingPaused(0);
      restPausedRef.current = 0;
      setRestPausedLocal(false);
    }
  };

  const toggleWorkoutPause = () => {
    if (!started || phase !== 'active') return;
    if (!paused) {
      const frozen = computeLiveElapsed();
      setAccumulatedSec(frozen);
      accumulatedRef.current = frozen;
      setElapsedSec(frozen);
      setRunStartedAt(null);
      runStartedAtRef.current = null;
      setWorkTimerRunning(false);
      if (restEndAtRef.current !== null) {
        const rem = Math.max(0, Math.ceil((restEndAtRef.current - Date.now()) / 1000));
        setRestRemainingPaused(rem);
        restPausedRef.current = rem;
        setRestRemaining(rem);
        setRestEndAt(null);
        restEndAtRef.current = null;
      }
      setPaused(true);
    } else {
      const now = Date.now();
      setRunStartedAt(now);
      runStartedAtRef.current = now;
      if (restPausedRef.current > 0 && !restPausedLocal) {
        const endAt = now + restPausedRef.current * 1000;
        setRestEndAt(endAt);
        restEndAtRef.current = endAt;
        setRestRemaining(restPausedRef.current);
        setRestRemainingPaused(0);
        restPausedRef.current = 0;
      }
      setPaused(false);
    }
  };

  const updateActualValue = (exIndex: number, setIndex: number, val: string) => {
    const cleaned = val.slice(0, 12);
    const errKey = `${exIndex}:${setIndex}`;
    setSetErrors((prev) => {
      if (!prev[errKey]) return prev;
      const next = { ...prev };
      delete next[errKey];
      return next;
    });
    setExercises((prev) =>
      prev.map((ex, ei) => {
        if (ei !== exIndex) return ex;
        const metric = inferExerciseMetric(ex);
        const strict = parseStrictActualValue(cleaned);
        return {
          ...ex,
          sets: ex.sets.map((s, si) =>
            si === setIndex
              ? { ...s, actualReps: cleaned, actualValue: strict ?? undefined, unit: metric.unit || s.unit }
              : s,
          ),
        };
      }),
    );
  };

  const stepActualValue = (exIndex: number, setIndex: number, delta: number) => {
    const ex = exercises[exIndex];
    const s = ex?.sets[setIndex];
    if (!s) return;
    const metric = inferExerciseMetric(ex);
    const cur = parseStrictActualValue(s.actualReps, s.actualValue) ?? (metric.metricType === 'time' ? 30 : 8);
    const min = metric.metricType === 'time' ? 5 : 1;
    const max = metric.metricType === 'time' ? 600 : 200;
    const next = Math.min(max, Math.max(min, Math.round(cur + delta)));
    updateActualValue(exIndex, setIndex, String(next));
  };

  const handleCompleteCurrentSet = (exIndex: number, setIndex: number, overrideRawValue?: string) => {
    const now = Date.now();
    if (now - setActionLockRef.current < 260) return;
    setActionLockRef.current = now;

    const targetEx = exercises[exIndex];
    const targetSet = targetEx?.sets[setIndex];
    if (!targetEx || !targetSet) return;

    const metric = inferExerciseMetric(targetEx);
    const rawValue =
      overrideRawValue ??
      (targetSet.actualReps || (metric.metricType === 'time' ? String(workTimerRemaining || 30) : ''));
    const check = validateSetValueInput(rawValue, metric.metricType, metric.unit);
    const errKey = `${exIndex}:${setIndex}`;

    if (!check.valid || check.value === null) {
      setSetErrors((prev) => ({
        ...prev,
        [errKey]: check.error || 'Enter a valid positive number.',
      }));
      return;
    }

    setSetErrors((prev) => {
      if (!prev[errKey]) return prev;
      const copy = { ...prev };
      delete copy[errKey];
      return copy;
    });

    setWorkTimerRunning(false);
    const updatedExSets = targetEx.sets.map((s, si) =>
      si === setIndex
        ? {
            ...s,
            actualReps: String(check.value),
            actualValue: check.value!,
            unit: metric.unit || s.unit,
            completed: true,
          }
        : s,
    );

    const nextExercises = exercises.map((ex, ei) =>
      ei === exIndex
        ? { ...ex, metricType: metric.metricType, unit: metric.unit, skipped: false, sets: updatedExSets }
        : ex,
    );
    setExercises(nextExercises);
    exercisesRef.current = nextExercises;
    setFinishGuard(null);
    persistDraftNow({ exercises: nextExercises, started: true, phase: 'active' });

    playSetCompleteChime(soundEnabledRef.current, audioVolumeRef.current);

    const exNowFinished = updatedExSets.every((s) => s.completed);
    const hasNextExercise = exIndex < nextExercises.length - 1;
    const exRest = resolveRestSeconds(day.exercises[exIndex]?.restSeconds, restOverrideRef.current);

    if (!exNowFinished) {
      startRest(exRest, 'Rest between sets', exIndex);
      speakCoachingCue(`Set completed. Rest ${exRest} seconds.`, voiceOptsRef.current);
    } else if (hasNextExercise) {
      const between = getBetweenExerciseRest(exRest);
      const nextIdx = exIndex + 1;
      const nextName = nextExercises[nextIdx]?.name || 'next exercise';
      startRest(between, 'Next exercise', nextIdx);
      speakCoachingCue(`Rest starting, ${between} seconds. Next exercise: ${nextName}.`, voiceOptsRef.current);
    } else {
      // Every exercise completed — move cleanly to feedback
      finishRestNow(false);
      const frozen = computeLiveElapsed();
      setAccumulatedSec(frozen);
      accumulatedRef.current = frozen;
      setElapsedSec(frozen);
      setRunStartedAt(null);
      runStartedAtRef.current = null;
      setCompletedAsPlanned(true);
      speakCoachingCue('All sets completed. Great session.', voiceOptsRef.current);
      setPhase('feedback');
    }
  };

  const handleToggleSkipExercise = (exIndex: number) => {
    const target = exercises[exIndex];
    if (!target || target.sets.some((s) => s.completed)) return;
    const willSkip = !target.skipped;
    const nextExercises = exercises.map((ex, ei) =>
      ei === exIndex ? { ...ex, skipped: willSkip } : ex,
    );
    const nextIndex = willSkip && exIndex < exercises.length - 1 ? exIndex + 1 : currentIdx;
    setExercises(nextExercises);
    exercisesRef.current = nextExercises;
    setFinishGuard(null);
    if (willSkip) {
      finishRestNow(false);
      if (nextIndex !== currentIdx) {
        setCurrentIdx(nextIndex);
      }
    }
    persistDraftNow({
      exercises: nextExercises,
      currentExerciseIndex: nextIndex,
      started: true,
    });
  };

  const handleUndoLastSet = (exIndex: number, setIndex: number) => {
    const nextExercises = exercises.map((ex, ei) =>
      ei === exIndex
        ? {
            ...ex,
            sets: ex.sets.map((s, si) => (si === setIndex ? { ...s, completed: false } : s)),
          }
        : ex,
    );
    setExercises(nextExercises);
    exercisesRef.current = nextExercises;
    persistDraftNow({ exercises: nextExercises, started: true });
  };

  const handleOpenFinishFlow = () => {
    if (completedSetsTotal === 0) {
      setFinishGuard('empty');
      return;
    }
    if (completedSetsTotal < totalSetsTarget || exerciseSummary.skippedExercises.length > 0) {
      setCompletedAsPlanned(false);
      setFinishGuard('partial');
      return;
    }
    const frozen = computeLiveElapsed();
    setAccumulatedSec(frozen);
    accumulatedRef.current = frozen;
    setElapsedSec(frozen);
    setRunStartedAt(null);
    runStartedAtRef.current = null;
    finishRestNow(false);
    setCompletedAsPlanned(true);
    setFinishGuard(null);
    setPhase('feedback');
  };

  const handleFinishSession = async () => {
    if (submitting || completedRef.current) return;
    if (isPushupDayCompleted(livePlan, weekNumber, liveDay.id, workouts)) {
      completedRef.current = true;
      setActiveDraft(null);
      return;
    }
    if (completedSetsTotal === 0) {
      setPhase('active');
      setFinishGuard('empty');
      return;
    }

    setAdaptError(null);
    setSubmitting(true);
    const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    setSavedOffline(isOffline);

    const nowIso = new Date().toISOString();
    const prescribedRestByExerciseId: Record<string, number> = {};
    for (const pe of day.exercises) {
      prescribedRestByExerciseId[pe.exerciseId] = resolveRestSeconds(pe.restSeconds);
    }
    const finalizedExercises = finalizeLoggedExercisesForSave(exercises, prescribedRestByExerciseId);
    const finalizedSummary = summarizeWorkoutExercises(finalizedExercises);
    const allPlannedComplete =
      finalizedSummary.completedSets === finalizedSummary.totalSets &&
      finalizedSummary.skippedExercises.length === 0 &&
      finalizedSummary.totalSets > 0;
    const completionStatus = painReported
      ? ('modified' as const)
      : allPlannedComplete
        ? ('completed' as const)
        : ('partial' as const);

    const feedback: PostWorkoutFeedback = {
      completedAsPlanned: completedAsPlanned && allPlannedComplete,
      difficultyRpe,
      techniqueQuality,
      recoveryState,
      painReported,
      painNotes: painNotes.trim(),
      completionStatus,
      programDay: resolvedProgramDay,
      recordSource: 'local',
      completedAt: nowIso,
    };

    const goalPriorWorkouts = workouts.filter((w) => w.planId === plan.id || w.goalId === plan.goalId);
    const reassessmentHistory = extractReassessmentHistory(assessments, 'pushups');
    const historySummary = computeWorkoutHistoryContext({
      workouts: goalPriorWorkouts,
      activePlan: plan,
      reassessmentSummaries: formatReassessmentSummariesForAI(reassessmentHistory),
    });

    try {
      let adaptation: AdaptationResult;
      if (!isOffline) {
        try {
          adaptation = await requestAIAdaptation({
            goalId: plan.goalId,
            planTitle: plan.planTitle,
            fullBody: false,
            difficulty: plan.difficulty,
            equipment: profile.equipment,
            dayTitle: day.title,
            feedback,
            exercises: finalizedExercises.map((ex) => ({
              name: ex.name,
              targetSets: ex.targetSets,
              completedSets: ex.completedSetsCount ?? ex.sets.filter((s) => s.completed).length,
              targetReps: ex.targetReps,
              actualReps:
                ex.status === 'skipped'
                  ? 'skipped'
                  : ex.sets
                      .filter((s) => s.completed)
                      .map((s) => `${s.actualReps}${s.unit ? ` ${s.unit}` : ''}`)
                      .join(', ') || 'not completed',
            })),
            nextSession: nextScheduledDay,
            historySummary,
          });
        } catch {
          adaptation = buildLocalAdaptation(feedback, nextScheduledDay, historySummary);
        }
      } else {
        adaptation = buildLocalAdaptation(feedback, nextScheduledDay, historySummary);
      }

      const finalDuration = Math.max(elapsedSec, computeLiveElapsed());
      const stableFullLogId = getPushupStableLogId(livePlan.id, weekNumber, liveDay.id);
      const tempLogForCheck: WorkoutLog = {
        id: stableFullLogId,
        goalId: livePlan.goalId,
        planId: livePlan.id,
        weekNumber,
        dayId: liveDay.id,
        dayTitle: liveDay.title,
        durationSeconds: finalDuration,
        exercises: finalizedExercises,
        feedback,
        adaptation,
        bestNumericRep: computeWorkoutBestRepsOnly(finalizedExercises),
        createdAt: nowIso,
      };
      const log: WorkoutLog = isWorkoutLogFullCompletion(tempLogForCheck)
        ? tempLogForCheck
        : {
            ...tempLogForCheck,
            id: getPushupPartialLogId(livePlan.id, weekNumber, liveDay.id),
          };

      const testExerciseIdx = exercises.length - 1;
      const recordedTestReps =
        isSundayPushupTest &&
        testExerciseIdx >= 0 &&
        exercises[testExerciseIdx]?.sets[0]?.completed
          ? Math.max(0, Math.min(200, Math.round(testMaxInput)))
          : undefined;

      const fullCompletion = isWorkoutLogFullCompletion(log);
      completedRef.current = true;
      await logWorkoutAndAdapt(
        log,
        plan.id,
        weekNumber,
        day.id,
        adaptation,
        nextScheduledDay,
        typeof recordedTestReps === 'number' ? { recordedTestMaxReps: recordedTestReps } : undefined,
      );
      if (typeof recordedTestReps === 'number') setSavedTestMaxReps(recordedTestReps);
      setSavedLogId(log.id);
      setSavedWasFullCompletion(fullCompletion);
      setAdaptationDecision('pending');
      setAdaptationResult(adaptation);
      playWorkoutCompleteChime(soundEnabledRef.current, audioVolumeRef.current);
      speakCoachingCue('Workout completed. Great job.', voiceOptsRef.current);
      setPhase('summary');
    } catch (err) {
      completedRef.current = false;
      setAdaptError(
        err instanceof Error
          ? err.message
          : 'Could not save your workout right now. Your progress is still safe on this device.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  // Compact Audio Settings Sheet (shared across Ready / Prep / Active / Rest)
  const renderAudioPopover = () => {
    if (!showAudioSheet) return null;
    const volumePct = Math.round(appSettings.audioVolume * 100);
    return (
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#101B3D]/50 p-3">
        <div
          role="dialog"
          aria-label="Audio and countdown settings"
          className="w-full max-w-sm rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] p-4 space-y-4 shadow-xl"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[var(--kc-ink)]">Coach Audio & Countdown</h2>
            <button
              type="button"
              onClick={() => setShowAudioSheet(false)}
              className="h-9 w-9 rounded-lg flex items-center justify-center text-[var(--kc-ink-muted)] hover:bg-[var(--kc-surface-muted)]"
              aria-label="Close audio settings"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-[var(--kc-ink)]">Voice Guidance</p>
              <p className="text-[11px] text-[var(--kc-ink-muted)]">
                {speechSupported ? 'Concise spoken workout cues' : 'Not supported on this device'}
              </p>
            </div>
            <button
              type="button"
              disabled={!speechSupported}
              onClick={() => {
                const next = !appSettings.voiceEnabled;
                updateAppSettings({ voiceEnabled: next });
                if (next) {
                  speakCoachingCue('Voice guidance enabled.', {
                    enabled: true,
                    engine: appSettings.voiceEngine,
                    voiceURI: appSettings.voiceURI,
                    lang: resolveLocale(profile.language),
                    volume: appSettings.audioVolume,
                  });
                } else {
                  stopSpeech();
                }
              }}
              className={`min-h-[38px] min-w-[64px] rounded-xl px-3 text-xs font-bold transition-colors disabled:opacity-40 ${
                appSettings.voiceEnabled
                  ? 'bg-[#087F73] text-white'
                  : 'bg-[var(--kc-surface-muted)] text-[var(--kc-ink-muted)]'
              }`}
              aria-pressed={appSettings.voiceEnabled}
            >
              {appSettings.voiceEnabled ? 'On' : 'Off'}
            </button>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-[var(--kc-ink)]">Sound Effects</p>
              <p className="text-[11px] text-[var(--kc-ink-muted)]">Countdown ticks & completion chimes</p>
            </div>
            <button
              type="button"
              onClick={() => {
                const next = !appSettings.soundEnabled;
                updateAppSettings({ soundEnabled: next });
                if (next) {
                  unlockWorkoutAudio();
                  playSetCompleteChime(true, appSettings.audioVolume);
                }
              }}
              className={`min-h-[38px] min-w-[64px] rounded-xl px-3 text-xs font-bold transition-colors ${
                appSettings.soundEnabled
                  ? 'bg-[#087F73] text-white'
                  : 'bg-[var(--kc-surface-muted)] text-[var(--kc-ink-muted)]'
              }`}
              aria-pressed={appSettings.soundEnabled}
            >
              {appSettings.soundEnabled ? 'On' : 'Off'}
            </button>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[var(--kc-ink)]">Volume</span>
              <span className="font-mono font-bold tabular-nums text-[#087F73] dark:text-[#7EE8DA]">
                {volumePct}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={volumePct}
              onChange={(e) => updateAppSettings({ audioVolume: Number(e.target.value) / 100 })}
              className="w-full accent-[#087F73] h-2 rounded-lg cursor-pointer"
              aria-label="Audio volume"
            />
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-[var(--kc-ink)]">Get Ready Countdown</p>
            <div className="grid grid-cols-6 gap-1">
              {PREP_TIMER_OPTIONS.map((opt) => {
                const active = appSettings.prepTimerSeconds === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => updateAppSettings({ prepTimerSeconds: opt.value as PrepTimerSeconds })}
                    className={`min-h-[36px] rounded-lg text-[11px] font-bold tabular-nums transition-colors ${
                      active
                        ? 'bg-[#101B3D] text-white dark:bg-[#087F73]'
                        : 'bg-[var(--kc-surface-muted)] text-[var(--kc-ink-muted)] hover:text-[var(--kc-ink)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowAudioSheet(false)}
            className="w-full min-h-[44px] rounded-xl bg-[#087F73] text-white text-sm font-bold"
          >
            Done
          </button>
        </div>
      </div>
    );
  };

  // Shared helper to generate the next adaptive Push-up week after a Sunday max test
  const handleGenerateNextPushupWeek = async (recordedMaxReps: number) => {
    const nextWeekNum = weekNumber + 1;
    const hasNextWeek = livePlan.weeks.some((w) => w.weekNumber === nextWeekNum);
    const isFinalWeek = weekNumber >= PUSHUP_TOTAL_WEEKS;
    if (genNextWeekBusy || isFinalWeek || hasNextWeek) return;
    setGenNextWeekBusy(true);
    setGenNextWeekError(null);
    try {
      const targetWeekNum = nextWeekNum as 2 | 3 | 4;
      const prevSummary = summarizePreviousWeekForAI(
        livePlan,
        workouts,
        weekNumber,
        recordedMaxReps,
        previousTestBaseline,
      );
      const w1Meta = livePlan.weeks.find((w) => w.weekNumber === 1)?.adaptivePushup;
      const minutesPerDay = w1Meta?.minutesPerDay || 20;
      const resolvedStartDate =
        livePlan.startDate || livePlan.createdAt.slice(0, 10) || new Date().toISOString().slice(0, 10);
      const buildLocalFallback = () =>
        buildPushupWeekLocal({
          weekNumber: targetWeekNum,
          startDate: resolvedStartDate,
          initialMaxReps: initialPushupMax,
          previousMaxReps: previousTestBaseline,
          latestTestMaxReps: recordedMaxReps,
          testSkipped: false,
          targetReps: originalPushupTarget,
          minutesPerDay,
          experience: profile.experience,
          equipment: profile.equipment,
          age: profile.age,
          heightCm: profile.heightCm,
          weightKg: profile.weightKg,
          gender: profile.gender,
          previousWeekAnalysis: prevSummary.analysis,
        });

      let nextWeek;
      let genSource: 'ai' | 'local_engine' = 'local_engine';
      const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
      if (!isOffline) {
        try {
          const aiRes = await requestPushupWeekAI({
            weekNumber: targetWeekNum,
            startDate: resolvedStartDate,
            initialMaxReps: initialPushupMax,
            previousMaxReps: previousTestBaseline,
            latestTestMaxReps: recordedMaxReps,
            testSkipped: false,
            targetReps: originalPushupTarget,
            minutesPerDay,
            profile,
            previousWeekSummary: prevSummary,
          });
          nextWeek = aiRes.week;
          genSource = 'ai';
        } catch {
          nextWeek = buildLocalFallback();
          genSource = 'local_engine';
        }
      } else {
        nextWeek = buildLocalFallback();
        genSource = 'local_engine';
      }

      const mergedWeeks = [...livePlan.weeks.filter((w) => w.weekNumber !== targetWeekNum), nextWeek].sort(
        (a, b) => a.weekNumber - b.weekNumber,
      );
      await updatePlan({
        ...livePlan,
        weeks: mergedWeeks,
        status: 'active',
        updatedAt: new Date().toISOString(),
      });
      setGeneratedNextWeekInfo({ weekNumber: targetWeekNum, source: genSource });
    } catch (err) {
      setGenNextWeekError(
        err instanceof Error ? err.message : 'Could not create the next week right now.',
      );
    } finally {
      setGenNextWeekBusy(false);
    }
  };

  // ==================== READ-ONLY COMPLETED SESSION REPORT ====================
  // Reopening a completed Push-up day NEVER starts a fresh workout or creates a duplicate log.
  if (isAlreadyCompleted && phase !== 'summary') {
    const completedAtIso =
      completedLog?.feedback?.completedAt ||
      completedLog?.createdAt ||
      liveDay.completedAt ||
      '';
    const completedAtLabel = (() => {
      if (!completedAtIso) return 'Completed';
      const d = new Date(completedAtIso);
      if (Number.isNaN(d.getTime())) return 'Completed';
      return d.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
    })();
    const reportSyncState = completedLog
      ? resolveRecordSyncStatus({
          isSignedIn: Boolean(user),
          entityId: completedLog.id,
          pendingIds: pendingSyncWorkoutIds,
          overallSyncStatus: syncStatus,
        })
      : user
        ? 'synced'
        : 'guest';
    const reportExercises = completedLog?.exercises || [];
    const reportSummary = reportExercises.length > 0 ? summarizeWorkoutExercises(reportExercises) : null;
    const savedRecordedMax =
      typeof liveDay.recordedTestMaxReps === 'number'
        ? liveDay.recordedTestMaxReps
        : typeof completedLog?.bestNumericRep === 'number' && isSundayPushupTest
          ? completedLog.bestNumericRep
          : null;
    const techniqueLabel: Record<string, string> = {
      strict: 'Strict form',
      mostly_good: 'Mostly good',
      fatigued_form: 'Fatigued form',
      struggled: 'Struggled',
    };

    return (
      <div
        data-testid="pushup-completed-report"
        className="max-w-xl mx-auto py-3 space-y-4 pb-8 kinetic-screen-enter"
      >
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1 min-h-[44px] px-2 -ml-2 rounded-lg text-sm font-medium text-[var(--kc-ink-muted)] hover:text-[var(--kc-ink)]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-[#087F73] dark:text-[#7EE8DA]">
            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Completed</span>
          </span>
        </div>

        <div className="rounded-2xl bg-gradient-to-br from-[#101B3D] to-[#087F73] p-5 text-white space-y-2 shadow-md">
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#FFB39F] tabular-nums">
            Week {weekNumber} · Day {resolvedProgramDay} · Completed Report
          </p>
          <h1 className="font-display text-2xl font-extrabold tracking-tight leading-snug">
            {liveDay.title}
          </h1>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-white/90">
            <span>{completedAtLabel}</span>
            {completedLog && (
              <>
                <span aria-hidden="true" className="opacity-40">|</span>
                <span>{formatClock(completedLog.durationSeconds)}</span>
              </>
            )}
            {reportSummary && (
              <>
                <span aria-hidden="true" className="opacity-40">|</span>
                <span>{reportSummary.completedSets}/{reportSummary.totalSets} sets</span>
              </>
            )}
          </div>
          <p className="text-[11px] text-white/75">
            {reportSyncState === 'guest'
              ? 'Saved on this device'
              : reportSyncState === 'pending'
                ? 'Saved locally · Pending cloud sync'
                : reportSyncState === 'error'
                  ? 'Saved locally · Sync retry needed'
                  : 'Saved & synced'}
          </p>
        </div>

        {/* Prescribed vs Actual Performance */}
        <section className="rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <h2 className="font-bold text-[var(--kc-ink)]">Prescribed vs Actual</h2>
            {reportSummary ? (
              <span className="text-[var(--kc-ink-muted)] tabular-nums">
                {reportSummary.completedExercises.length}/{reportExercises.length} complete
                {reportSummary.skippedExercises.length > 0
                  ? ` · ${reportSummary.skippedExercises.length} skipped`
                  : ''}
              </span>
            ) : (
              <span className="text-[var(--kc-ink-muted)]">Prescribed plan</span>
            )}
          </div>

          {!completedLog && (
            <p className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-[var(--kc-border)] px-3 py-2 text-xs text-[var(--kc-ink-muted)]">
              Marked completed in your programme. Detailed set logs were not recorded for this earlier session.
            </p>
          )}

          <div className="space-y-3">
            {([
              { label: 'Warm-up', accent: 'text-[#087F73] dark:text-[#7EE8DA]', items: liveDay.exercises.map((pe, idx) => ({ pe, idx })).filter(({ pe }) => !isSundayPushupTest && isPushupWarmupDisplayItem(pe.exerciseId, pe.sets, pe.restSeconds)) },
              { label: isSundayPushupTest ? 'Weekly Test' : 'Main Workout', accent: 'text-[#FF795B]', items: liveDay.exercises.map((pe, idx) => ({ pe, idx })).filter(({ pe }) => isSundayPushupTest || !isPushupWarmupDisplayItem(pe.exerciseId, pe.sets, pe.restSeconds)) },
            ] as const).filter((sec) => sec.items.length > 0).map((section) => (
              <div key={section.label} className="space-y-1">
                <p className={`text-[10px] font-bold uppercase tracking-[0.12em] ${section.accent}`}>
                  {section.label}
                </p>
                <div className="divide-y divide-[var(--kc-border)]">
                  {section.items.map(({ pe, idx }) => {
                    const catalog = getExerciseById(pe.exerciseId);
                    const loggedEx =
                      reportExercises[idx]?.exerciseId === pe.exerciseId
                        ? reportExercises[idx]
                        : reportExercises.find((le) => le.exerciseId === pe.exerciseId);
                    const doneSets = loggedEx ? loggedEx.sets.filter((s) => s.completed) : [];
                    const isSkipped = Boolean(loggedEx?.skipped) && doneSets.length === 0;
                    const isFull =
                      Boolean(loggedEx) &&
                      loggedEx!.sets.length > 0 &&
                      doneSets.length === loggedEx!.sets.length;

                    return (
                      <div
                        key={`${pe.exerciseId}-${idx}`}
                        className="py-2.5 flex items-start justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-[var(--kc-ink)] truncate">
                            {loggedEx?.name || catalog?.name || pe.exerciseId}
                          </p>
                          <p className="text-[11px] text-[var(--kc-ink-muted)] tabular-nums">
                            Planned: {pe.sets} × {pe.reps}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 text-right font-semibold tabular-nums ${
                            !loggedEx
                              ? 'text-[var(--kc-ink-muted)]'
                              : isFull
                                ? 'text-[#087F73] dark:text-[#7EE8DA]'
                                : isSkipped
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-[var(--kc-ink-muted)]'
                          }`}
                        >
                          {!loggedEx
                            ? 'Completed'
                            : isSkipped
                              ? 'Skipped'
                              : doneSets.length > 0
                                ? doneSets.map((s) => s.actualReps).join(', ')
                                : `0/${loggedEx.sets.length}`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Saved Feedback */}
        {completedLog?.feedback && (
          <section className="rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] p-4 space-y-2.5">
            <h2 className="text-xs font-bold text-[var(--kc-ink)]">Post-Workout Feedback</h2>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-[var(--kc-surface-muted)] p-2">
                <p className="text-[10px] uppercase tracking-wider text-[var(--kc-ink-muted)]">Effort</p>
                <p className="font-mono text-sm font-bold text-[var(--kc-ink)] tabular-nums">
                  {completedLog.feedback.difficultyRpe}/10
                </p>
              </div>
              <div className="rounded-xl bg-[var(--kc-surface-muted)] p-2">
                <p className="text-[10px] uppercase tracking-wider text-[var(--kc-ink-muted)]">Form</p>
                <p className="text-xs font-bold text-[var(--kc-ink)]">
                  {techniqueLabel[completedLog.feedback.techniqueQuality] || completedLog.feedback.techniqueQuality}
                </p>
              </div>
              <div className="rounded-xl bg-[var(--kc-surface-muted)] p-2">
                <p className="text-[10px] uppercase tracking-wider text-[var(--kc-ink-muted)]">Recovery</p>
                <p className="text-xs font-bold capitalize text-[var(--kc-ink)]">
                  {completedLog.feedback.recoveryState}
                </p>
              </div>
            </div>
            {completedLog.feedback.painReported && (
              <div className="rounded-xl bg-[#FF795B]/10 border border-[#FF795B]/40 px-3 py-2 text-xs text-[#B83B20] dark:text-[#FFB39F]">
                Discomfort reported
                {completedLog.feedback.painNotes ? `: ${completedLog.feedback.painNotes}` : '.'}
              </div>
            )}
          </section>
        )}

        {/* Saved Coach / Adaptation Note */}
        {completedLog?.adaptation && (
          <section className="rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] p-4 space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-bold text-[#087F73] dark:text-[#7EE8DA]">Saved Coach Note</span>
              <span className="text-[var(--kc-ink-muted)]">
                {completedLog.adaptation.source === 'ai' ? 'AI Coach' : 'Local engine'}
              </span>
            </div>
            <h2 className="text-sm font-bold text-[var(--kc-ink)]">{completedLog.adaptation.headline}</h2>
            <p className="text-xs text-[var(--kc-ink-muted)] leading-relaxed">
              {completedLog.adaptation.explanation}
            </p>
          </section>
        )}

        {/* Sunday Max Test Result & Next Week Generation */}
        {isSundayPushupTest && savedRecordedMax !== null && (() => {
          const deltaVsPrev = savedRecordedMax - previousTestBaseline;
          const nextWeekNum = weekNumber + 1;
          const hasNextWeek = livePlan.weeks.some((w) => w.weekNumber === nextWeekNum);
          const isFinalWeek = weekNumber >= PUSHUP_TOTAL_WEEKS;
          return (
            <section
              data-testid="sunday-test-completed-report-card"
              className="rounded-2xl bg-gradient-to-br from-[#101B3D] to-[#087F73] text-white p-5 space-y-3 shadow-md"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#FFB39F]">
                    Week {weekNumber} Max Test
                  </p>
                  <h2 className="font-display text-2xl font-extrabold tabular-nums">
                    {savedRecordedMax} Strict Push-ups
                  </h2>
                </div>
                <Trophy className="w-7 h-7 text-[#FFB39F] shrink-0" />
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-white/10 p-2">
                  <p className="text-[10px] uppercase tracking-wider text-white/75">Previous</p>
                  <p className="font-mono text-lg font-bold tabular-nums">{previousTestBaseline}</p>
                </div>
                <div className="rounded-xl bg-white/15 p-2">
                  <p className="text-[10px] uppercase tracking-wider text-white/75">Change</p>
                  <p className="font-mono text-lg font-bold tabular-nums text-[#7EE8DA]">
                    {deltaVsPrev >= 0 ? `+${deltaVsPrev}` : `${deltaVsPrev}`}
                  </p>
                </div>
                <div className="rounded-xl bg-white/10 p-2">
                  <p className="text-[10px] uppercase tracking-wider text-white/75">Target</p>
                  <p className="font-mono text-lg font-bold tabular-nums">{originalPushupTarget}</p>
                </div>
              </div>
              {!isFinalWeek && !hasNextWeek && !generatedNextWeekInfo && (
                <div className="space-y-2">
                  {genNextWeekError && <p className="text-xs text-[#FFD1C7]">{genNextWeekError}</p>}
                  <button
                    type="button"
                    disabled={genNextWeekBusy}
                    onClick={() => void handleGenerateNextPushupWeek(savedRecordedMax)}
                    className="w-full min-h-[46px] rounded-xl bg-white text-[#101B3D] text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    {genNextWeekBusy ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Building Week {nextWeekNum}…</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4 text-[#087F73]" />
                        <span>Generate Week {nextWeekNum} Plan</span>
                      </>
                    )}
                  </button>
                </div>
              )}
              {(hasNextWeek || generatedNextWeekInfo) && !isFinalWeek && (
                <p className="text-xs font-semibold text-[#7EE8DA]">
                  Week {nextWeekNum} is ready in your programme.
                </p>
              )}
            </section>
          );
        })()}

        <button
          type="button"
          onClick={onExit}
          className="w-full min-h-[48px] rounded-xl bg-[#087F73] hover:bg-[#06685E] text-white text-sm font-bold transition-colors"
        >
          Back to Programme
        </button>
      </div>
    );
  }

  // Locked guard
  if (!accessCheck.allowed && phase !== 'summary') {
    return (
      <div className="max-w-xl mx-auto py-8 space-y-4 kinetic-screen-enter">
        <div
          data-testid="workout-locked-guard"
          className="rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] p-6 text-center space-y-3"
        >
          <AlertCircle className="w-10 h-10 text-amber-500 mx-auto" aria-hidden="true" />
          <p className="text-xs font-medium text-[var(--kc-ink-muted)] tabular-nums">
            Week {weekNumber} · Day {resolvedProgramDay}
          </p>
          <h1 className="font-display text-xl font-bold text-[var(--kc-ink)]">
            This Workout Is Locked
          </h1>
          <p className="text-sm text-[var(--kc-ink-muted)] leading-relaxed">
            {accessCheck.reason || 'Complete the previous required workout first to unlock this session.'}
          </p>
          <button
            type="button"
            onClick={onExit}
            className="mt-2 min-h-[44px] px-5 rounded-xl bg-[#087F73] text-white text-sm font-semibold inline-flex items-center gap-2"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Programme</span>
          </button>
        </div>
      </div>
    );
  }

  // ==================== SUMMARY PHASE ====================
  if (phase === 'summary' && adaptationResult) {
    const summarySyncState = savedLogId
      ? resolveRecordSyncStatus({
          isSignedIn: Boolean(user),
          entityId: savedLogId,
          pendingIds: pendingSyncWorkoutIds,
          overallSyncStatus: syncStatus,
        })
      : user
        ? savedOffline
          ? 'pending'
          : 'synced'
        : 'guest';

    return (
      <div className="max-w-xl mx-auto py-3 space-y-4 pb-8 kinetic-screen-enter">
        <div
          className={`rounded-2xl bg-gradient-to-br p-5 text-white text-center space-y-2 shadow-md ${
            savedWasFullCompletion
              ? 'from-[#101B3D] to-[#087F73]'
              : 'from-[#101B3D] to-amber-700'
          }`}
        >
          <CheckCircle2 className="w-11 h-11 mx-auto text-[#7EE8DA]" aria-hidden="true" />
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#FFB39F] tabular-nums">
            Week {weekNumber} · Day {resolvedProgramDay}
          </p>
          <h1 className="font-display text-2xl font-extrabold tracking-tight">
            {savedWasFullCompletion ? 'Workout Complete' : 'Partial Session Saved'}
          </h1>
          <div className="flex items-center justify-center gap-4 text-sm font-mono tabular-nums text-white/90">
            <span>{formatClock(elapsedSec)}</span>
            <span aria-hidden="true" className="opacity-40">|</span>
            <span>{completedSetsTotal}/{totalSetsTarget} sets</span>
          </div>
          <p className="text-[11px] text-white/75">
            {summarySyncState === 'guest'
              ? 'Saved on this device'
              : summarySyncState === 'pending'
                ? 'Saved locally · Pending cloud sync'
                : summarySyncState === 'error'
                  ? 'Saved locally · Sync retry needed'
                  : 'Saved & synced'}
          </p>
        </div>

        {/* Recorded Exercise Breakdown */}
        <section className="rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] p-4 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <h2 className="font-bold text-[var(--kc-ink)]">Recorded Sets</h2>
            <span className="text-[var(--kc-ink-muted)] tabular-nums">
              {exerciseSummary.completedExercises.length}/{exercises.length} complete
              {exerciseSummary.skippedExercises.length > 0
                ? ` · ${exerciseSummary.skippedExercises.length} skipped`
                : ''}
            </span>
          </div>
          <div className="divide-y divide-[var(--kc-border)]">
            {exercises.map((ex, idx) => {
              const done = ex.sets.filter((s) => s.completed).length;
              const isFull = done === ex.sets.length && ex.sets.length > 0;
              const isSkipped = Boolean(ex.skipped) && done === 0;
              return (
                <div key={`${ex.exerciseId}-${idx}`} className="py-2 flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[var(--kc-ink)] truncate">{ex.name}</span>
                  <span
                    className={`shrink-0 font-semibold tabular-nums ${
                      isFull
                        ? 'text-[#087F73] dark:text-[#7EE8DA]'
                        : isSkipped
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-[var(--kc-ink-muted)]'
                    }`}
                  >
                    {isFull
                      ? ex.sets.map((s) => s.actualReps).join(', ')
                      : isSkipped
                        ? 'Skipped'
                        : `${done}/${ex.sets.length}`}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Next-session guidance / Adaptation */}
        <section className="rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] p-4 space-y-2.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-bold text-[#087F73] dark:text-[#7EE8DA]">
              {adaptationResult.recommendedChanges.length > 0 && nextScheduledDay
                ? 'Suggested adjustment'
                : 'Coach note'}
            </span>
            <span className="text-[var(--kc-ink-muted)]">
              {adaptationResult.source === 'ai' ? 'AI Coach' : 'Local engine'}
            </span>
          </div>
          <h2 className="text-base font-bold text-[var(--kc-ink)]">{adaptationResult.headline}</h2>
          <p className="text-xs text-[var(--kc-ink-muted)] leading-relaxed">
            {adaptationResult.explanation}
          </p>
          {adaptationResult.recommendedChanges.length > 0 && nextScheduledDay && (
            <div className="pt-2 border-t border-[var(--kc-border)] space-y-2">
              {adaptationDecision === 'pending' ? (
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={decisionBusy}
                    onClick={async () => {
                      setDecisionBusy(true);
                      const targetWeek = plan.weeks.find((w) =>
                        w.days.some((d) => d.id === nextScheduledDay.id),
                      )?.weekNumber;
                      if (targetWeek && (await acceptPendingAdaptation(plan.id, targetWeek, nextScheduledDay.id))) {
                        setAdaptationDecision('accepted');
                      }
                      setDecisionBusy(false);
                    }}
                    className="flex-1 min-h-[42px] rounded-xl bg-[#087F73] text-white text-xs font-bold"
                  >
                    Accept change
                  </button>
                  <button
                    type="button"
                    disabled={decisionBusy}
                    onClick={async () => {
                      setDecisionBusy(true);
                      const targetWeek = plan.weeks.find((w) =>
                        w.days.some((d) => d.id === nextScheduledDay.id),
                      )?.weekNumber;
                      if (targetWeek && (await declinePendingAdaptation(plan.id, targetWeek, nextScheduledDay.id))) {
                        setAdaptationDecision('declined');
                      }
                      setDecisionBusy(false);
                    }}
                    className="flex-1 min-h-[42px] rounded-xl bg-[var(--kc-surface-muted)] border border-[var(--kc-border-strong)] text-[var(--kc-ink)] text-xs font-bold"
                  >
                    Keep plan
                  </button>
                </div>
              ) : (
                <p className="text-xs font-semibold text-[#087F73] dark:text-[#7EE8DA]">
                  {adaptationDecision === 'accepted'
                    ? `Applied to ${nextScheduledDay.title}.`
                    : `Kept original schedule.`}
                </p>
              )}
            </div>
          )}
        </section>

        {/* Sunday Max Test Result Comparison & Next Week Generation */}
        {isSundayPushupTest && savedTestMaxReps !== null && (() => {
          const deltaVsPrev = savedTestMaxReps - previousTestBaseline;
          const deltaVsInitial = savedTestMaxReps - initialPushupMax;
          const nextWeekNum = weekNumber + 1;
          const hasNextWeek = livePlan.weeks.some((w) => w.weekNumber === nextWeekNum);
          const isFinalWeek = weekNumber >= PUSHUP_TOTAL_WEEKS;
          const finalSummary = isFinalWeek ? getPushupFinalSummary(livePlan) : null;

          const handleGenerateNextWeek = () => handleGenerateNextPushupWeek(savedTestMaxReps);

          return (
            <section
              data-testid="sunday-test-summary-card"
              className="rounded-2xl bg-gradient-to-br from-[#101B3D] to-[#087F73] text-white p-5 space-y-3 shadow-md"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#FFB39F]">
                    Week {weekNumber} Max Test
                  </p>
                  <h2 className="font-display text-2xl font-extrabold tabular-nums">
                    {savedTestMaxReps} Strict Push-ups
                  </h2>
                </div>
                <Trophy className="w-7 h-7 text-[#FFB39F] shrink-0" />
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-white/10 p-2">
                  <p className="text-[10px] uppercase tracking-wider text-white/75">Previous</p>
                  <p className="font-mono text-lg font-bold tabular-nums">{previousTestBaseline}</p>
                </div>
                <div className="rounded-xl bg-white/15 p-2">
                  <p className="text-[10px] uppercase tracking-wider text-white/75">Change</p>
                  <p className="font-mono text-lg font-bold tabular-nums text-[#7EE8DA]">
                    {deltaVsPrev >= 0 ? `+${deltaVsPrev}` : `${deltaVsPrev}`}
                  </p>
                </div>
                <div className="rounded-xl bg-white/10 p-2">
                  <p className="text-[10px] uppercase tracking-wider text-white/75">Target</p>
                  <p className="font-mono text-lg font-bold tabular-nums">{originalPushupTarget}</p>
                </div>
              </div>
              {isFinalWeek && finalSummary ? (
                <p className="text-xs text-white/90">
                  30-day progress: {finalSummary.initialMaxReps} → {finalSummary.finalAchievedMaxReps ?? savedTestMaxReps} strict push-ups ({deltaVsInitial >= 0 ? `+${deltaVsInitial}` : deltaVsInitial}).
                </p>
              ) : generatedNextWeekInfo ? (
                <p className="text-xs font-semibold text-[#7EE8DA]">
                  Week {generatedNextWeekInfo.weekNumber} ready ({generatedNextWeekInfo.source === 'ai' ? 'AI Coach' : 'Local engine'}).
                </p>
              ) : hasNextWeek ? (
                <p className="text-xs font-semibold text-[#7EE8DA]">
                  Week {nextWeekNum} is already unlocked.
                </p>
              ) : (
                <div className="space-y-2">
                  {genNextWeekError && <p className="text-xs text-[#FFD1C7]">{genNextWeekError}</p>}
                  <button
                    type="button"
                    data-testid="generate-next-week-btn"
                    disabled={genNextWeekBusy}
                    onClick={handleGenerateNextWeek}
                    className="w-full min-h-[46px] rounded-xl bg-white text-[#101B3D] text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    {genNextWeekBusy ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Building Week {nextWeekNum}…</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4 text-[#087F73]" />
                        <span>Generate Week {nextWeekNum} Plan</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </section>
          );
        })()}

        <button
          type="button"
          onClick={onComplete}
          className="w-full min-h-[48px] rounded-xl bg-[#087F73] text-white text-sm font-bold"
        >
          Back to Programme
        </button>
      </div>
    );
  }

  // ==================== FEEDBACK / CHECK-IN PHASE ====================
  if (phase === 'feedback') {
    return (
      <div className="max-w-xl mx-auto py-3 space-y-4 pb-8 kinetic-screen-enter">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setPhase('active')}
            className="inline-flex items-center gap-1 min-h-[44px] px-2 -ml-2 text-sm font-medium text-[var(--kc-ink-muted)]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
          <span className="font-mono text-xs tabular-nums text-[var(--kc-ink-muted)]">
            {formatClock(elapsedSec)} · {completedSetsTotal}/{totalSetsTarget} sets
          </span>
        </div>

        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-[#087F73] dark:text-[#7EE8DA]">
            Session Check-in
          </p>
          <h1 className="font-display text-2xl font-extrabold text-[var(--kc-ink)]">
            How did it feel?
          </h1>
        </div>

        <section className="rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] p-4 space-y-4">
          <div className="space-y-2">
            <div className="flex justify-between text-xs font-semibold">
              <span className="text-[var(--kc-ink)]">Effort (RPE)</span>
              <span className="font-mono text-[#087F73] dark:text-[#7EE8DA] tabular-nums">
                {difficultyRpe}/10
              </span>
            </div>
            <input
              type="range"
              min={1}
              max={10}
              value={difficultyRpe}
              onChange={(e) => setDifficultyRpe(Number(e.target.value))}
              className="w-full accent-[#087F73]"
            />
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-[var(--kc-ink)]">Form quality</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'strict', label: 'Strict' },
                  { id: 'mostly_good', label: 'Mostly good' },
                  { id: 'fatigued_form', label: 'Fatigued' },
                  { id: 'struggled', label: 'Struggled' },
                ] as { id: TechniqueQuality; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTechniqueQuality(opt.id)}
                  className={`min-h-[40px] rounded-xl text-xs font-semibold transition-colors ${
                    techniqueQuality === opt.id
                      ? 'bg-[#087F73] text-white'
                      : 'bg-[var(--kc-surface-muted)] text-[var(--kc-ink-muted)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-[var(--kc-ink)]">Recovery feeling</p>
            <div className="grid grid-cols-3 gap-1.5">
              {(['fresh', 'normal', 'fatigued'] as RecoveryState[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRecoveryState(r)}
                  className={`min-h-[40px] rounded-xl text-xs font-semibold capitalize transition-colors ${
                    recoveryState === r
                      ? 'bg-[#101B3D] text-white dark:bg-[#087F73]'
                      : 'bg-[var(--kc-surface-muted)] text-[var(--kc-ink-muted)]'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 pt-1 border-t border-[var(--kc-border)]">
            <button
              type="button"
              onClick={() => setPainReported((v) => !v)}
              className={`w-full min-h-[42px] px-3 rounded-xl text-xs font-semibold flex items-center justify-between border transition-colors ${
                painReported
                  ? 'bg-[#FF795B]/10 border-[#FF795B] text-[#B83B20] dark:text-[#FFB39F]'
                  : 'bg-[var(--kc-surface-muted)] border-transparent text-[var(--kc-ink)]'
              }`}
            >
              <span>Any joint pain or discomfort?</span>
              <span>{painReported ? 'Yes' : 'No'}</span>
            </button>
            {painReported && (
              <textarea
                rows={2}
                value={painNotes}
                onChange={(e) => setPainNotes(e.target.value)}
                placeholder="Where did you feel discomfort? (e.g., left wrist, shoulder)"
                className="w-full rounded-xl bg-[var(--kc-surface-muted)] border border-[var(--kc-border)] px-3 py-2 text-xs text-[var(--kc-ink)]"
              />
            )}
          </div>
        </section>

        {adaptError && (
          <p className="text-xs font-medium text-[#B83B20] dark:text-[#FFB39F]">{adaptError}</p>
        )}

        <button
          type="button"
          disabled={submitting}
          onClick={handleFinishSession}
          className="w-full min-h-[50px] rounded-2xl bg-[#087F73] hover:bg-[#06685E] text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm disabled:opacity-60"
        >
          {submitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Saving Workout…</span>
            </>
          ) : (
            <>
              <Check className="w-4 h-4" />
              <span>Save & View Summary</span>
            </>
          )}
        </button>
      </div>
    );
  }

  // ==================== COMPACT START / OVERVIEW SCREEN (`phase === 'ready'`) ====================
  if (phase === 'ready') {
    const isRecoverySession = day.sessionType === 'recovery';
    return (
      <div className="max-w-xl mx-auto flex flex-col min-h-[calc(100dvh-5rem)] pb-4 kinetic-screen-enter">
        {/* Compact Header */}
        <div className="flex items-center justify-between gap-2 py-1">
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1 min-h-[44px] px-2 -ml-2 rounded-lg text-sm font-medium text-[var(--kc-ink-muted)] hover:text-[var(--kc-ink)]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
          <button
            type="button"
            onClick={() => setShowAudioSheet(true)}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl bg-[var(--kc-surface)] border border-[var(--kc-border)] text-xs font-semibold text-[var(--kc-ink)]"
            aria-label="Audio and countdown settings"
          >
            {appSettings.voiceEnabled || appSettings.soundEnabled ? (
              <Volume2 className="w-4 h-4 text-[#087F73]" />
            ) : (
              <VolumeX className="w-4 h-4 text-[var(--kc-ink-muted)]" />
            )}
            <span className="tabular-nums">
              {appSettings.prepTimerSeconds > 0 ? `${appSettings.prepTimerSeconds}s` : 'Off'}
            </span>
          </button>
        </div>

        {/* Compact Gradient Session Header */}
        <div className="rounded-2xl bg-gradient-to-br from-[#101B3D] via-[#0E314A] to-[#087F73] text-white px-4 py-4 space-y-1.5 shadow-sm">
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#FFB39F] tabular-nums">
            Week {weekNumber} · Day {resolvedProgramDay}
            {isSundayPushupTest ? ' · Max Test' : isRecoverySession ? ' · Active Recovery' : ''}
          </p>
          <h1 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight leading-snug">
            {day.title}
          </h1>
          <p className="text-xs font-medium text-white/85 tabular-nums">
            ~{day.estimatedMinutes} min · {exercises.length} exercises · {totalSetsTarget} sets
          </p>
        </div>

        {/* Compact Warm-up & Main Workout Lists */}
        <div className="flex-1 mt-3 space-y-3 overflow-y-auto">
          {warmupItems.length > 0 && (
            <section className="rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] px-3.5 py-2.5">
              <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-[#087F73] dark:text-[#7EE8DA] pb-1.5">
                Warm-up · {warmupItems.length}
              </p>
              <div className="divide-y divide-[var(--kc-border)]">
                {warmupItems.map(({ idx, pe, ex }) => (
                  <div key={`${pe.exerciseId}-${idx}`} className="py-2 flex items-center justify-between gap-3">
                    <span className="text-sm font-semibold text-[var(--kc-ink)] truncate">{ex.name}</span>
                    <span className="text-xs font-mono tabular-nums text-[var(--kc-ink-muted)] shrink-0">
                      {pe.sets} × {pe.reps}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {mainItems.length > 0 && (
            <section className="rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] px-3.5 py-2.5">
              <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-[#FF795B] pb-1.5">
                {isSundayPushupTest ? 'Weekly Test' : `Main Workout · ${mainItems.length}`}
              </p>
              <div className="divide-y divide-[var(--kc-border)]">
                {mainItems.map(({ idx, pe, ex }) => (
                  <div key={`${pe.exerciseId}-${idx}`} className="py-2 flex items-center justify-between gap-3">
                    <span className="text-sm font-semibold text-[var(--kc-ink)] truncate">{ex.name}</span>
                    <span className="text-xs font-mono tabular-nums text-[var(--kc-ink-muted)] shrink-0">
                      {isSundayPushupTest ? '1 × Max Strict' : `${pe.sets} × ${pe.reps}`}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          <div className="flex items-center justify-between px-3.5 py-2.5 rounded-2xl bg-[var(--kc-surface-muted)] border border-[var(--kc-border)] text-xs">
            <span className="font-bold uppercase tracking-[0.08em] text-[var(--kc-ink-muted)]">
              Recovery
            </span>
            <span className="font-medium text-[var(--kc-ink)] tabular-nums">
              {appSettings.restTimerSeconds
                ? `${appSettings.restTimerSeconds}s custom rest`
                : 'Guided rest between sets'}
              {appSettings.prepTimerSeconds > 0 ? ` · ${appSettings.prepTimerSeconds}s prep` : ''}
            </span>
          </div>
        </div>

        {/* Sticky-bottom primary Start CTA */}
        <div className="sticky bottom-0 pt-3 bg-[var(--kc-bg)]">
          <button
            type="button"
            data-testid="pushup-start-workout-btn"
            onClick={handleStartWorkout}
            className="w-full min-h-[52px] rounded-2xl bg-[#087F73] hover:bg-[#06685E] text-white text-base font-bold inline-flex items-center justify-center gap-2 shadow-md transition-colors"
          >
            <Play className="w-5 h-5 fill-current" />
            <span>
              {draftWasStarted || completedSetsTotal > 0 || elapsedSec > 0
                ? 'Resume Workout'
                : `Start Workout${appSettings.prepTimerSeconds > 0 ? ` · ${appSettings.prepTimerSeconds}s prep` : ''}`}
            </span>
          </button>
        </div>

        {renderAudioPopover()}
      </div>
    );
  }

  // ==================== PERSISTENT 3D STAGE FOR PREP / ACTIVE / REST ====================
  const previewPlanEx = day.exercises[previewIdx];
  const isWarmupCurrent =
    !isSundayPushupTest &&
    Boolean(
      previewPlanEx &&
        isPushupWarmupDisplayItem(previewPlanEx.exerciseId, previewPlanEx.sets, previewPlanEx.restSeconds),
    );
  const restPct = restTotalDuration > 0 ? Math.max(0, Math.min(100, (restRemaining / restTotalDuration) * 100)) : 0;

  return (
    <div className="max-w-xl mx-auto flex flex-col min-h-[calc(100dvh-1.5rem)] justify-between gap-2 pb-2 kinetic-screen-enter">
      {/* 1. Compact Top Bar */}
      <div className="flex items-center gap-2 pt-0.5 shrink-0">
        <button
          type="button"
          onClick={() => {
            if (phase === 'prep') {
              setPrepEndAt(null);
              setPrepRemaining(0);
              stopSpeech();
              setPhase('ready');
              return;
            }
            if (completedSetsTotal > 0) {
              handleOpenFinishFlow();
            } else {
              onExit();
            }
          }}
          className="h-10 w-10 rounded-xl bg-[var(--kc-surface)] border border-[var(--kc-border)] flex items-center justify-center text-[var(--kc-ink-muted)] hover:text-[var(--kc-ink)] shrink-0"
          aria-label={phase === 'prep' ? 'Cancel countdown' : 'Exit workout'}
        >
          {phase === 'prep' ? <X className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
        </button>

        {/* Progress track */}
        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-semibold tabular-nums text-[var(--kc-ink-muted)]">
            <span className="truncate">
              {phase === 'prep'
                ? `W${weekNumber} D${resolvedProgramDay} · Get Ready`
                : isResting
                  ? `W${weekNumber} D${resolvedProgramDay} · ${restLabel}`
                  : `W${weekNumber} D${resolvedProgramDay} · Ex ${currentIdx + 1}/${exercises.length} · Set ${Math.min(activeSetIdx + 1, currentLogged.sets.length)}/${currentLogged.sets.length}`}
            </span>
            {phase === 'active' && (
              <span className="font-mono text-[var(--kc-ink)] shrink-0 ml-2">
                {paused ? 'Paused' : formatClock(elapsedSec)}
              </span>
            )}
          </div>
          <div className="h-1.5 w-full rounded-full bg-[var(--kc-border)] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#087F73] transition-all duration-300"
              style={{ width: `${phase === 'prep' ? 0 : progressPct}%` }}
            />
          </div>
        </div>

        {/* Exercise list & Audio icon buttons */}
        {phase === 'active' && (
          <button
            type="button"
            onClick={() => setShowExerciseList(true)}
            className="h-10 w-10 rounded-xl bg-[var(--kc-surface)] border border-[var(--kc-border)] flex items-center justify-center text-[var(--kc-ink-muted)] hover:text-[var(--kc-ink)] shrink-0"
            aria-label="Workout exercises"
          >
            <List className="w-4 h-4" />
          </button>
        )}
        <button
          type="button"
          onClick={() => setShowAudioSheet(true)}
          className="h-10 w-10 rounded-xl bg-[var(--kc-surface)] border border-[var(--kc-border)] flex items-center justify-center text-[var(--kc-ink)] shrink-0"
          aria-label="Audio settings"
        >
          {appSettings.voiceEnabled || appSettings.soundEnabled ? (
            <Volume2 className="w-4 h-4 text-[#087F73]" />
          ) : (
            <VolumeX className="w-4 h-4 text-[var(--kc-ink-muted)]" />
          )}
        </button>
      </div>

      {/* 2. SINGLE PERSISTENT 3D DEMONSTRATION STAGE (reuses one WebGL context across prep, active & rest!) */}
      <div className="shrink-0">
        <ExerciseDemoPlayer
          exerciseId={previewLogged.exerciseId}
          alt={previewLogged.name}
          visualKey={previewCatalog?.visualKey || 'img_pushup'}
          paused={phase === 'active' && paused && !isResting}
          minimal
          aspectClass="h-[37dvh] min-h-[210px] max-h-[330px]"
          fallbackText={previewLogged.name}
        />
      </div>

      {/* 3. FOCUSED PHASE PANEL (PREP / REST / ACTIVE) */}
      {phase === 'prep' ? (
        <div
          data-testid="pushup-prep-panel"
          className="flex-1 flex flex-col justify-between gap-3 py-1"
        >
          <div className="text-center space-y-1">
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#087F73] dark:text-[#7EE8DA]">
              Get Into Position · Up First
            </p>
            <h1 className="font-display text-2xl font-extrabold text-[var(--kc-ink)] leading-tight">
              {exercises[0]?.name}
            </h1>
            <p className="text-xs font-mono tabular-nums text-[var(--kc-ink-muted)]">
              {exercises[0]?.sets.length} × {exercises[0]?.targetReps}
            </p>
            <div className="pt-2 font-mono text-6xl font-extrabold tabular-nums text-[#101B3D] dark:text-white leading-none">
              {prepRemaining}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setPrepEndAt(null);
                setPrepRemaining(0);
                stopSpeech();
                setPhase('ready');
              }}
              className="min-h-[48px] rounded-xl bg-[var(--kc-surface)] border border-[var(--kc-border)] text-xs font-bold text-[var(--kc-ink)]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => setPrepEndAt((prev) => (prev ? prev + 10_000 : Date.now() + 10_000))}
              className="min-h-[48px] rounded-xl bg-[var(--kc-surface)] border border-[var(--kc-border)] text-xs font-bold text-[var(--kc-ink)] tabular-nums"
            >
              +10s
            </button>
            <button
              type="button"
              data-testid="pushup-skip-prep-btn"
              onClick={beginActiveSession}
              className="min-h-[48px] rounded-xl bg-[#087F73] text-white text-xs font-bold"
            >
              Start Now
            </button>
          </div>
        </div>
      ) : isResting ? (
        <div
          data-testid="pushup-rest-panel"
          className="flex-1 flex flex-col justify-between gap-3 py-1"
        >
          <div className="text-center space-y-1.5">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#FF795B]">
              {restPausedLocal ? 'Rest Paused' : 'Rest · Next Up'}
            </p>
            <div className="font-mono text-6xl font-extrabold tabular-nums text-[#101B3D] dark:text-white leading-none">
              {formatClock(restRemaining)}
            </div>
            <div className="h-1.5 w-40 mx-auto rounded-full bg-[var(--kc-border)] overflow-hidden">
              <div
                className="h-full rounded-full bg-[#FF795B] transition-all duration-200"
                style={{ width: `${restPct}%` }}
              />
            </div>
            {previewNextMeta && (
              <div className="pt-1">
                <p className="font-display text-lg font-bold text-[var(--kc-ink)] truncate">
                  {previewNextMeta.name}
                </p>
                <p className="text-xs font-mono tabular-nums text-[var(--kc-ink-muted)]">
                  {previewNextMeta.setLabel}
                </p>
              </div>
            )}
          </div>

          {/* Dedicated Rest Controls: Pause/Resume, +20s, Skip Rest (NEVER skips next exercise!) */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={toggleRestPause}
              className="min-h-[50px] rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] text-sm font-bold text-[var(--kc-ink)] inline-flex items-center justify-center gap-1.5"
            >
              {restPausedLocal ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
              <span>{restPausedLocal ? 'Resume' : 'Pause'}</span>
            </button>
            <button
              type="button"
              data-testid="pushup-rest-add-20-btn"
              onClick={() => addRestSeconds(20)}
              className="min-h-[50px] rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] text-sm font-bold text-[#101B3D] dark:text-white tabular-nums"
            >
              +20s
            </button>
            <button
              type="button"
              data-testid="pushup-skip-rest-btn"
              onClick={() => finishRestNow(false)}
              className="min-h-[50px] rounded-2xl bg-[#087F73] hover:bg-[#06685E] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5"
            >
              <span>Skip Rest</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      ) : (
        /* ACTIVE EXERCISE PANEL */
        <div className="flex-1 flex flex-col justify-between gap-2.5 py-0.5">
          {/* Exercise Title & Prescription */}
          <div className="text-center space-y-0.5">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#087F73] dark:text-[#7EE8DA]">
              {isCurrentTestExercise
                ? 'Sunday Max Test · Strict Form'
                : isWarmupCurrent
                  ? 'Warm-up'
                  : 'Main Workout'}
            </p>
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-[var(--kc-ink)] leading-tight truncate">
              {currentLogged.name}
            </h1>
            <p className="text-xs font-medium text-[var(--kc-ink-muted)] tabular-nums">
              {isCurrentTestExercise
                ? `ONE max strict set · Previous best ${previousTestBaseline} reps`
                : `Set ${Math.min(activeSetIdx + 1, currentLogged.sets.length)} of ${currentLogged.sets.length} · Target ${currentLogged.targetReps}`}
            </p>
          </div>

          {/* Primary Input / Timer Control */}
          {isCurrentTestExercise ? (
            <div className="space-y-2.5 rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] p-3">
              <div className="flex items-center justify-center gap-4">
                <button
                  type="button"
                  onClick={() => {
                    const next = Math.max(0, testMaxInput - 1);
                    setTestMaxInput(next);
                    updateActualValue(currentIdx, 0, String(next));
                  }}
                  className="h-12 w-12 rounded-xl bg-[var(--kc-surface-muted)] flex items-center justify-center text-[var(--kc-ink)]"
                  aria-label="Decrease max reps"
                >
                  <Minus className="w-5 h-5" />
                </button>
                <div className="text-center min-w-[90px]">
                  <span className="font-mono text-4xl font-extrabold tabular-nums text-[var(--kc-ink)]">
                    {testCountdown > 0 ? testCountdown : testMaxInput}
                  </span>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--kc-ink-muted)]">
                    {testCountdown > 0 ? 'Get Ready' : 'Strict Reps'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = Math.min(200, testMaxInput + 1);
                    setTestMaxInput(next);
                    updateActualValue(currentIdx, 0, String(next));
                  }}
                  className="h-12 w-12 rounded-xl bg-[var(--kc-surface-muted)] flex items-center justify-center text-[var(--kc-ink)]"
                  aria-label="Increase max reps"
                >
                  <Plus className="w-5 h-5" />
                </button>
              </div>
              <label className="flex items-center justify-center gap-2 text-[11px] font-medium text-[var(--kc-ink-muted)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={testFormConfirmed}
                  onChange={(e) => setTestFormConfirmed(e.target.checked)}
                  className="accent-[#087F73] h-4 w-4 rounded"
                />
                <span>Stopped when strict form broke</span>
              </label>
            </div>
          ) : isTimeExercise ? (
            <div className="rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] px-4 py-3 flex items-center justify-between gap-3">
              <div>
                <p className="font-mono text-4xl font-extrabold tabular-nums text-[#101B3D] dark:text-white leading-none">
                  {formatClock(workTimerRemaining)}
                </p>
                <p className="text-[11px] text-[var(--kc-ink-muted)] mt-1">
                  Timer {workTimerRunning ? 'running' : 'paused'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const parsed = parsePrescription(currentLogged.targetReps, true);
                    setWorkTimerRemaining(parsed.suggestedValue || 30);
                    setWorkTimerRunning(false);
                  }}
                  className="h-11 w-11 rounded-xl bg-[var(--kc-surface-muted)] flex items-center justify-center text-[var(--kc-ink)]"
                  aria-label="Reset exercise timer"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    unlockWorkoutAudio();
                    setWorkTimerRunning((v) => !v);
                  }}
                  className="min-h-[44px] px-4 rounded-xl bg-[#101B3D] dark:bg-[#087F73] text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  {workTimerRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                  <span>{workTimerRunning ? 'Pause' : 'Start Timer'}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] px-3 py-2.5 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => stepActualValue(currentIdx, activeSetIdx, -1)}
                className="h-12 w-14 rounded-xl bg-[var(--kc-surface-muted)] hover:bg-[var(--kc-border)] flex items-center justify-center text-[var(--kc-ink)]"
                aria-label="Decrease repetitions"
              >
                <Minus className="w-5 h-5" />
              </button>
              <div className="text-center">
                <div className="font-mono text-4xl font-extrabold tabular-nums text-[#101B3D] dark:text-white leading-none">
                  {currentSet?.actualReps || '0'}
                </div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--kc-ink-muted)] mt-0.5">
                  reps
                </p>
              </div>
              <button
                type="button"
                onClick={() => stepActualValue(currentIdx, activeSetIdx, 1)}
                className="h-12 w-14 rounded-xl bg-[var(--kc-surface-muted)] hover:bg-[var(--kc-border)] flex items-center justify-center text-[var(--kc-ink)]"
                aria-label="Increase repetitions"
              >
                <Plus className="w-5 h-5" />
              </button>
            </div>
          )}

          {setErrors[`${currentIdx}:${activeSetIdx}`] && (
            <p className="text-center text-xs font-medium text-[#B83B20] dark:text-[#FFB39F]">
              {setErrors[`${currentIdx}:${activeSetIdx}`]}
            </p>
          )}

          {/* Set status bars (accessible touch targets for undo) + clear Pause/Resume toggle */}
          {!isCurrentTestExercise && (
            <div className="flex items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-0.5">
                {currentLogged.sets.map((s, si) => (
                  <button
                    key={s.setNumber}
                    type="button"
                    onClick={() => (s.completed ? handleUndoLastSet(currentIdx, si) : undefined)}
                    className="min-h-[36px] px-1 inline-flex items-center justify-center rounded-lg focus-visible:outline-2 focus-visible:outline-[#087F73]"
                    title={s.completed ? `Set ${s.setNumber} done (${s.actualReps}) — tap to undo` : `Set ${s.setNumber}`}
                    aria-label={s.completed ? `Undo set ${s.setNumber}` : `Set ${s.setNumber}`}
                  >
                    <span
                      className={`h-2.5 rounded-full transition-all ${
                        s.completed
                          ? 'w-7 bg-[#087F73]'
                          : si === activeSetIdx
                            ? 'w-7 bg-[#FF795B]'
                            : 'w-2.5 bg-[var(--kc-border-strong)]'
                      }`}
                    />
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={toggleWorkoutPause}
                className={`min-h-[36px] px-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border transition-colors ${
                  paused
                    ? 'bg-[#FF795B]/12 border-[#FF795B]/45 text-[#B83B20] dark:text-[#FFB39F]'
                    : 'bg-[var(--kc-surface-muted)] border-transparent text-[var(--kc-ink-muted)] hover:text-[var(--kc-ink)]'
                }`}
              >
                {paused ? <Play className="w-3.5 h-3.5 fill-current" /> : <Pause className="w-3.5 h-3.5" />}
                <span>{paused ? 'Resume' : 'Pause'}</span>
              </button>
            </div>
          )}

          {/* Consistent Thumb-Zone Bottom Controls: Previous | Complete | Next/Skip */}
          <div className="grid grid-cols-[auto_1fr_auto] gap-2 shrink-0">
            <button
              type="button"
              disabled={currentIdx === 0}
              onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
              className="min-h-[52px] min-w-[56px] px-3 rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] text-[var(--kc-ink)] disabled:opacity-35 flex items-center justify-center"
              aria-label="Previous exercise"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            <button
              type="button"
              data-testid="pushup-complete-set-btn"
              disabled={isCurrentTestExercise && !testFormConfirmed}
              onClick={() => {
                if (allSetsDoneForCurrent) {
                  if (currentIdx < exercises.length - 1) {
                    setCurrentIdx(currentIdx + 1);
                  } else {
                    handleOpenFinishFlow();
                  }
                  return;
                }
                if (isCurrentTestExercise) {
                  const testVal = String(Math.max(1, testMaxInput));
                  updateActualValue(currentIdx, 0, testVal);
                  handleCompleteCurrentSet(currentIdx, activeSetIdx, testVal);
                  return;
                }
                handleCompleteCurrentSet(currentIdx, activeSetIdx);
              }}
              className="min-h-[52px] px-4 rounded-2xl bg-[#087F73] hover:bg-[#06685E] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-50"
            >
              <Check className="w-4 h-4" />
              <span>
                {allSetsDoneForCurrent
                  ? currentIdx < exercises.length - 1
                    ? 'Next Exercise'
                    : 'Finish Workout'
                  : isCurrentTestExercise
                    ? 'Save Max Test'
                    : isTimeExercise
                      ? 'Complete Set'
                      : `Complete Set ${activeSetIdx + 1}`}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (currentLogged.sets.some((s) => s.completed)) {
                  if (currentIdx < exercises.length - 1) {
                    setCurrentIdx(currentIdx + 1);
                  } else {
                    handleOpenFinishFlow();
                  }
                } else {
                  handleToggleSkipExercise(currentIdx);
                }
              }}
              className="min-h-[52px] min-w-[56px] px-3 rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] text-[var(--kc-ink-muted)] hover:text-[var(--kc-ink)] flex items-center justify-center"
              aria-label={currentLogged.sets.some((s) => s.completed) ? 'Next exercise' : 'Skip exercise'}
              title={currentLogged.sets.some((s) => s.completed) ? 'Next' : 'Skip'}
            >
              {currentLogged.sets.some((s) => s.completed) ? (
                <ChevronRight className="w-5 h-5" />
              ) : (
                <SkipForward className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* Finish Guard Modal (honest empty / partial handling) */}
      {finishGuard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#101B3D]/55 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] p-5 space-y-3 shadow-xl">
            <h2 className="font-display text-lg font-bold text-[var(--kc-ink)]">
              {finishGuard === 'empty' ? 'No sets logged yet' : 'Save partial workout?'}
            </h2>
            <p className="text-xs text-[var(--kc-ink-muted)] leading-relaxed">
              {finishGuard === 'empty'
                ? 'Complete at least one set to log this session, or exit without saving.'
                : `You completed ${completedSetsTotal} of ${totalSetsTarget} planned sets. Partial progress saves honestly without unlocking the next day yet.`}
            </p>
            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                onClick={() => setFinishGuard(null)}
                className="min-h-[44px] rounded-xl bg-[#087F73] text-white text-xs font-bold"
              >
                Keep Training
              </button>
              {finishGuard === 'partial' && (
                <>
                  <button
                    type="button"
                    data-testid="save-and-exit-resume-btn"
                    onClick={() => {
                      const frozen = computeLiveElapsed();
                      setAccumulatedSec(frozen);
                      accumulatedRef.current = frozen;
                      setElapsedSec(frozen);
                      setRunStartedAt(null);
                      runStartedAtRef.current = null;
                      persistDraftNow({
                        paused: true,
                        elapsedSeconds: frozen,
                        runStartedAt: null,
                        started: true,
                        phase: 'active',
                      });
                      setFinishGuard(null);
                      stopSpeech();
                      onExit();
                    }}
                    className="min-h-[44px] rounded-xl bg-[#101B3D] dark:bg-[#087F73]/25 border border-[#087F73]/40 text-xs font-bold text-white dark:text-[#7EE8DA]"
                  >
                    Save & Exit (Resume Later)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFinishGuard(null);
                      const frozen = computeLiveElapsed();
                      setAccumulatedSec(frozen);
                      accumulatedRef.current = frozen;
                      setElapsedSec(frozen);
                      setRunStartedAt(null);
                      runStartedAtRef.current = null;
                      finishRestNow(false);
                      setCompletedAsPlanned(false);
                      setPhase('feedback');
                    }}
                    className="min-h-[44px] rounded-xl bg-[var(--kc-surface-muted)] border border-[var(--kc-border-strong)] text-xs font-bold text-[var(--kc-ink)]"
                  >
                    Save Partial Progress
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  completedRef.current = true;
                  setActiveDraft(null);
                  stopSpeech();
                  onExit();
                }}
                className="min-h-[40px] rounded-xl text-xs font-semibold text-[#B83B20] dark:text-[#FFB39F]"
              >
                Discard & Exit
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Compact Exercise Jump Sheet (hidden by default so Active Player stays laser-focused!) */}
      {showExerciseList && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#101B3D]/55 p-3">
          <div className="w-full max-w-sm rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] p-4 space-y-3 shadow-xl max-h-[80dvh] flex flex-col">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--kc-ink)]">
                Exercises ({completedSetsTotal}/{totalSetsTarget} sets)
              </h2>
              <button
                type="button"
                onClick={() => setShowExerciseList(false)}
                className="h-9 w-9 rounded-lg flex items-center justify-center text-[var(--kc-ink-muted)]"
                aria-label="Close exercise list"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-y-auto space-y-3">
              {([
                { label: 'Warm-up', accent: 'text-[#087F73] dark:text-[#7EE8DA]', items: warmupItems },
                { label: isSundayPushupTest ? 'Weekly Test' : 'Main Workout', accent: 'text-[#FF795B]', items: mainItems },
              ] as const).filter((sec) => sec.items.length > 0).map((section) => (
                <div key={section.label} className="space-y-0.5">
                  <p className={`px-2 text-[10px] font-bold uppercase tracking-[0.12em] ${section.accent}`}>
                    {section.label}
                  </p>
                  <div className="divide-y divide-[var(--kc-border)]">
                    {section.items.map(({ idx, ex }) => {
                      const done = ex.sets.filter((s) => s.completed).length;
                      const active = idx === currentIdx;
                      return (
                        <button
                          key={`${ex.exerciseId}-${idx}`}
                          type="button"
                          onClick={() => {
                            finishRestNow(false);
                            setCurrentIdx(idx);
                            setShowExerciseList(false);
                          }}
                          className={`w-full min-h-[44px] py-2 px-2 flex items-center justify-between gap-2 text-left rounded-lg ${
                            active ? 'bg-[#087F73]/10' : 'hover:bg-[var(--kc-surface-muted)]'
                          }`}
                        >
                          <span className="text-xs font-semibold text-[var(--kc-ink)] truncate">
                            {idx + 1}. {ex.name}
                          </span>
                          <span
                            className={`text-[11px] font-mono tabular-nums shrink-0 ${
                              ex.skipped && done === 0
                                ? 'text-amber-600 dark:text-amber-400'
                                : done === ex.sets.length
                                  ? 'text-[#087F73] dark:text-[#7EE8DA] font-bold'
                                  : 'text-[var(--kc-ink-muted)]'
                            }`}
                          >
                            {ex.skipped && done === 0 ? 'Skipped' : `${done}/${ex.sets.length}`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                setShowExerciseList(false);
                handleOpenFinishFlow();
              }}
              className="w-full min-h-[44px] rounded-xl bg-[#101B3D] dark:bg-[#087F73] text-white text-xs font-bold"
            >
              Finish Workout
            </button>
          </div>
        </div>
      )}

      {renderAudioPopover()}
    </div>
  );
};
