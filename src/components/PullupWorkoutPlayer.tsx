import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Info,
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
import { requestAIAdaptation, requestPullupWeekAI } from '../lib/api';
import {
  canLaunchPlanDay,
  isWorkoutLogFullCompletion,
  resolveRecordSyncStatus,
} from '../lib/progressionRules';
import {
  findCompletedPullupSessionLog,
  getPullupPartialLogId,
  getPullupStableAttemptId,
  getPullupStableLogId,
  isPullupDayCompleted,
} from '../lib/pullupSession';
import {
  getPullupFinalSummary,
  getPullupInitialMax,
  getPullupOriginalTarget,
  isPullupWarmupDisplayItem,
  PULLUP_TOTAL_WEEKS,
  summarizePreviousPullupWeekForAI,
} from '../lib/pullupWeekly';
import { buildLocalAdaptation, buildPullupWeekLocal } from '../utils/planGenerator';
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

export interface PullupWorkoutPlayerProps {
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

export const PullupWorkoutPlayer: React.FC<PullupWorkoutPlayerProps> = ({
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
  } = useApp();
  const { settings: appSettings, updateSettings: updateAppSettings } = useAppSettings();

  const livePlan = plans.find((p) => p.id === plan.id) || plan;
  const liveWeek = livePlan.weeks.find((w) => w.weekNumber === weekNumber);
  const liveDay = liveWeek?.days.find((d) => d.id === day.id) || day;
  const isSundayPullupTest = Boolean(liveDay.isWeeklyTest);

  const initialPullupMax = getPullupInitialMax(livePlan);
  const previousTestBaseline =
    typeof liveDay.previousMaxReps === 'number'
      ? liveDay.previousMaxReps
      : initialPullupMax;
  const originalPullupTarget = getPullupOriginalTarget(livePlan);
  const resolvedProgramDay =
    programDay ?? liveDay.programDay ?? (weekNumber - 1) * 7 + (liveDay.weekDay || 1);

  const completedLog = useMemo(
    () => findCompletedPullupSessionLog(workouts, livePlan.id, weekNumber, liveDay.id),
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
      (initialDraft.started ||
        initialDraft.phase === 'feedback' ||
        (initialDraft.phase === 'active' && (initialDraft.elapsedSeconds ?? 0) > 0)),
  );

  // Preload the Three.js demonstration chunk immediately when the Pull-up player opens
  useEffect(() => {
    preloadExercise3DDemo();
  }, []);

  const attemptIdRef = useRef<string>(
    matchesDraft && initialDraft?.attemptId
      ? initialDraft.attemptId
      : getPullupStableAttemptId(livePlan.id, weekNumber, liveDay.id),
  );
  const completedRef = useRef<boolean>(false);
  const startingRef = useRef<boolean>(false);

  const [exercises, setExercises] = useState<LoggedExercise[]>(() =>
    matchesDraft && initialDraft?.exercises?.length
      ? hydrateDraftExercises(initialDraft.exercises)
      : buildInitialExercises(liveDay),
  );
  const exercisesRef = useRef(exercises);
  exercisesRef.current = exercises;

  const [phase, setPhase] = useState<PlayerPhase>(() => {
    if (matchesDraft && initialDraft?.phase === 'feedback') return 'feedback';
    if (draftWasStarted) return 'active';
    return 'ready';
  });
  const [started, setStarted] = useState<boolean>(draftWasStarted);
  const [paused, setPaused] = useState<boolean>(() =>
    Boolean(matchesDraft && initialDraft?.paused),
  );
  const [currentIdx, setCurrentIdx] = useState<number>(() => {
    if (matchesDraft && typeof initialDraft?.currentExerciseIndex === 'number') {
      return Math.max(0, Math.min(liveDay.exercises.length - 1, initialDraft.currentExerciseIndex));
    }
    return 0;
  });

  // Elapsed workout timer (timestamp-anchored, accurate through pause/resume & backgrounding)
  const [accumulatedSec, setAccumulatedSec] = useState<number>(() =>
    matchesDraft ? Math.max(0, initialDraft?.elapsedSeconds || 0) : 0,
  );
  const accumulatedRef = useRef(accumulatedSec);
  accumulatedRef.current = accumulatedSec;
  const [runStartedAt, setRunStartedAt] = useState<number | null>(() =>
    draftWasStarted && !(matchesDraft && initialDraft?.paused) ? Date.now() : null,
  );
  const runStartedAtRef = useRef<number | null>(runStartedAt);
  runStartedAtRef.current = runStartedAt;
  const [elapsedSec, setElapsedSec] = useState<number>(accumulatedSec);

  // Preparation countdown (default 15s from appSettings)
  const [prepEndAt, setPrepEndAt] = useState<number | null>(null);
  const [prepRemaining, setPrepRemaining] = useState<number>(0);
  const lastPrepTickRef = useRef<number>(-1);

  // Rest countdown (timestamp-anchored with local Pause/Resume + +20s + Skip Rest)
  const [restEndAt, setRestEndAt] = useState<number | null>(() => {
    if (!matchesDraft || !initialDraft || initialDraft.paused) return null;
    if (initialDraft.restEndAt && initialDraft.restEndAt > Date.now()) {
      return initialDraft.restEndAt;
    }
    return null;
  });
  const restEndAtRef = useRef<number | null>(restEndAt);
  restEndAtRef.current = restEndAt;
  const [restRemainingPaused, setRestRemainingPaused] = useState<number>(() => {
    if (matchesDraft && initialDraft?.paused && (initialDraft.restRemainingPaused || 0) > 0) {
      return initialDraft.restRemainingPaused || 0;
    }
    return 0;
  });
  const restPausedRef = useRef(restRemainingPaused);
  restPausedRef.current = restRemainingPaused;
  const [restRemaining, setRestRemaining] = useState<number>(() => {
    if (matchesDraft && initialDraft?.paused) {
      return Math.max(0, initialDraft.restRemainingPaused || 0);
    }
    if (matchesDraft && initialDraft?.restEndAt && initialDraft.restEndAt > Date.now()) {
      return Math.max(0, Math.ceil((initialDraft.restEndAt - Date.now()) / 1000));
    }
    return 0;
  });
  const [restTotalDuration, setRestTotalDuration] = useState<number>(60);
  const [restPausedLocal, setRestPausedLocal] = useState<boolean>(false);
  const [restLabel, setRestLabel] = useState<string>('Rest');
  const [restTargetIdx, setRestTargetIdx] = useState<number | null>(null);
  const restTargetIdxRef = useRef<number | null>(null);
  restTargetIdxRef.current = restTargetIdx;

  // Timed hold exercise timer (Dead Hang / Short Dead Hang / Top Hold)
  const [workTimerRemaining, setWorkTimerRemaining] = useState<number>(30);
  const [workTimerRunning, setWorkTimerRunning] = useState<boolean>(false);
  const workTimerEndAtRef = useRef<number | null>(null);

  // Sunday Max Strict Pull-up Test state (honestly allows 0 reps!)
  const [testMaxInput, setTestMaxInput] = useState<number>(() =>
    typeof liveDay.recordedTestMaxReps === 'number'
      ? liveDay.recordedTestMaxReps
      : Math.max(0, previousTestBaseline),
  );
  const [testCountdown, setTestCountdown] = useState<number>(0);
  const [testFormConfirmed, setTestFormConfirmed] = useState<boolean>(false);
  const [savedTestMaxReps, setSavedTestMaxReps] = useState<number | null>(null);
  const [genNextWeekBusy, setGenNextWeekBusy] = useState<boolean>(false);
  const [genNextWeekError, setGenNextWeekError] = useState<string | null>(null);
  const [generatedNextWeekInfo, setGeneratedNextWeekInfo] = useState<{
    weekNumber: number;
    source: 'ai' | 'local_engine';
  } | null>(null);

  // UI drawers & finish/feedback state
  const [showAudioSheet, setShowAudioSheet] = useState<boolean>(false);
  const [showExerciseList, setShowExerciseList] = useState<boolean>(false);
  const [showInstructions, setShowInstructions] = useState<boolean>(false);
  const [setErrors, setSetErrors] = useState<Record<string, string>>({});
  const [finishGuard, setFinishGuard] = useState<FinishGuardState>(null);

  const [difficultyRpe, setDifficultyRpe] = useState<number>(6);
  const [techniqueQuality, setTechniqueQuality] = useState<TechniqueQuality>('mostly_good');
  const [recoveryState, setRecoveryState] = useState<RecoveryState>('normal');
  const [painReported, setPainReported] = useState<boolean>(false);
  const [painNotes, setPainNotes] = useState<string>('');
  const [completedAsPlanned, setCompletedAsPlanned] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [adaptError, setAdaptError] = useState<string | null>(null);
  const [adaptationResult, setAdaptationResult] = useState<AdaptationResult | null>(null);
  const [savedLogId, setSavedLogId] = useState<string | null>(null);
  const [savedWasFullCompletion, setSavedWasFullCompletion] = useState<boolean>(true);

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

  const speechSupported = useMemo(() => isSpeechSupported(), []);
  const wakeLockSupported = useMemo(() => isWakeLockSupported(), []);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  const accessCheck = useMemo(
    () =>
      canLaunchPlanDay(
        livePlan,
        weekNumber,
        liveDay.id,
        workouts,
        isAlreadyCompleted ? null : initialDraft,
      ),
    [livePlan, weekNumber, liveDay.id, workouts, initialDraft, isAlreadyCompleted],
  );

  // Stop speech & release wake lock on unmount
  useEffect(() => {
    return () => {
      stopSpeech();
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };
  }, []);

  // Optional screen wake lock during active workout
  useEffect(() => {
    if (!wakeLockSupported || !appSettings.keepScreenOn) return;
    if (phase !== 'active' && phase !== 'prep') {
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
      return;
    }
    let cancelled = false;
    const req = async () => {
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
        };
        if (!nav.wakeLock) return;
        const lock = await nav.wakeLock.request('screen');
        if (cancelled) {
          await lock.release().catch(() => {});
        } else {
          wakeLockRef.current = lock;
        }
      } catch {
        // Ignore unavailable / blocked wake lock gracefully
      }
    };
    void req();
    return () => {
      cancelled = true;
    };
  }, [wakeLockSupported, appSettings.keepScreenOn, phase]);

  // Derived exercise/progress metrics
  const currentLogged = exercises[currentIdx] || exercises[0];
  const currentCatalog = currentLogged ? getExerciseById(currentLogged.exerciseId) : undefined;
  const activeSetIdx = useMemo(() => {
    if (!currentLogged) return 0;
    const firstIncomplete = currentLogged.sets.findIndex((s) => !s.completed);
    return firstIncomplete === -1 ? Math.max(0, currentLogged.sets.length - 1) : firstIncomplete;
  }, [currentLogged]);
  const currentSet = currentLogged?.sets[activeSetIdx];
  const allSetsDoneForCurrent = Boolean(
    currentLogged && currentLogged.sets.length > 0 && currentLogged.sets.every((s) => s.completed),
  );
  const isCurrentTestExercise =
    isSundayPullupTest && currentIdx === exercises.length - 1;
  const isTimeExercise = Boolean(
    currentLogged &&
      !isCurrentTestExercise &&
      (currentLogged.metricType === 'time' ||
        inferExerciseMetric(currentLogged).metricType === 'time' ||
        Boolean(currentCatalog?.isTimeBased)),
  );
  const isResting = phase === 'active' && restRemaining > 0;

  // Reset exercise hold timer cleanly when changing exercise or active set
  useEffect(() => {
    setWorkTimerRunning(false);
    workTimerEndAtRef.current = null;
    if (!currentLogged) return;
    const parsed = parsePrescription(currentLogged.targetReps, Boolean(currentCatalog?.isTimeBased));
    if (parsed.metricType === 'time' && parsed.suggestedValue) {
      setWorkTimerRemaining(parsed.suggestedValue);
    } else {
      setWorkTimerRemaining(30);
    }
  }, [currentIdx, activeSetIdx, currentLogged?.exerciseId, currentLogged?.targetReps, currentCatalog?.isTimeBased]);

  const { warmupItems, mainItems, totalSetsTarget, completedSetsTotal, skippedExercisesCount } = useMemo(() => {
    const wu: { idx: number; pe: PlanDay['exercises'][number]; ex: NonNullable<ReturnType<typeof getExerciseById>> }[] = [];
    const mn: { idx: number; pe: PlanDay['exercises'][number]; ex: NonNullable<ReturnType<typeof getExerciseById>> }[] = [];
    liveDay.exercises.forEach((pe, idx) => {
      const ex = getExerciseById(pe.exerciseId);
      if (!ex) return;
      const isWarmup = isSundayPullupTest
        ? idx < liveDay.exercises.length - 1
        : isPullupWarmupDisplayItem(pe.exerciseId);
      if (isWarmup) wu.push({ idx, pe, ex });
      else mn.push({ idx, pe, ex });
    });
    const totalSets = exercises.reduce((sum, e) => sum + e.sets.length, 0);
    const doneSets = exercises.reduce(
      (sum, e) => sum + e.sets.filter((s) => s.completed).length,
      0,
    );
    const skippedCount = exercises.filter((e) => e.skipped).length;
    return {
      warmupItems: wu,
      mainItems: mn,
      totalSetsTarget: totalSets,
      completedSetsTotal: doneSets,
      skippedExercisesCount: skippedCount,
    };
  }, [liveDay.exercises, isSundayPullupTest, exercises]);

  const progressPct = totalSetsTarget > 0
    ? Math.round((completedSetsTotal / totalSetsTarget) * 100)
    : 0;

  // Which exercise is displayed on the SINGLE persistent 3D stage
  const previewIdx = isResting && restTargetIdx !== null ? restTargetIdx : phase === 'prep' ? 0 : currentIdx;
  const previewLogged = exercises[previewIdx] || currentLogged;
  const previewCatalog = previewLogged ? getExerciseById(previewLogged.exerciseId) : undefined;
  const previewNextMeta = useMemo(() => {
    if (!isResting) return null;
    const tIdx = restTargetIdx !== null ? restTargetIdx : currentIdx;
    const targetEx = exercises[tIdx];
    if (!targetEx) return null;
    const nextIncompleteSet = targetEx.sets.findIndex((s) => !s.completed);
    const setNum = nextIncompleteSet === -1 ? targetEx.sets.length : nextIncompleteSet + 1;
    return {
      name: targetEx.name,
      setLabel: `Set ${setNum} of ${targetEx.sets.length} · ${targetEx.targetReps}`,
    };
  }, [isResting, restTargetIdx, currentIdx, exercises]);

  // Synchronous draft snapshot helper used by Save & Exit, pagehide/beforeunload, and state updates
  const persistDraftNow = useCallback(() => {
    if (phase === 'summary' || completedRef.current || isAlreadyCompleted) return;
    if (!started && (phase === 'ready' || phase === 'prep')) return;
    const liveElapsed =
      !paused && started && phase === 'active' && runStartedAtRef.current !== null
        ? accumulatedRef.current + Math.floor((Date.now() - runStartedAtRef.current) / 1000)
        : accumulatedRef.current;
    setActiveDraft({
      planId: livePlan.id,
      goalId: livePlan.goalId,
      weekNumber,
      dayId: liveDay.id,
      dayTitle: liveDay.title,
      programDay: resolvedProgramDay,
      attemptId: attemptIdRef.current,
      startedAt: Date.now() - liveElapsed * 1000,
      elapsedSeconds: liveElapsed,
      currentExerciseIndex: currentIdx,
      exercises: exercisesRef.current,
      paused,
      restEndAt: paused || restPausedLocal ? null : restEndAtRef.current,
      restRemainingPaused: paused || restPausedLocal ? restPausedRef.current : 0,
      restLabel,
      phase: phase === 'prep' ? 'ready' : phase,
      started,
      runStartedAt: !paused && started && phase === 'active' ? runStartedAtRef.current : null,
      restCompleted: false,
    });
  }, [
    isAlreadyCompleted,
    livePlan.id,
    livePlan.goalId,
    liveDay.id,
    liveDay.title,
    resolvedProgramDay,
    weekNumber,
    restLabel,
    started,
    phase,
    paused,
    restPausedLocal,
    currentIdx,
    setActiveDraft,
  ]);

  // Persist active draft cleanly for resuming across navigation
  useEffect(() => {
    persistDraftNow();
  }, [persistDraftNow, exercises]);

  // Flush active draft synchronously if the user refreshes or closes the tab mid-workout
  useEffect(() => {
    if (isAlreadyCompleted) return;
    const handleUnload = () => {
      persistDraftNow();
    };
    window.addEventListener('beforeunload', handleUnload);
    window.addEventListener('pagehide', handleUnload);
    return () => {
      window.removeEventListener('beforeunload', handleUnload);
      window.removeEventListener('pagehide', handleUnload);
    };
  }, [isAlreadyCompleted, persistDraftNow]);

  const handleSaveAndExit = () => {
    stopSpeech();
    if (!isAlreadyCompleted && started && phase !== 'summary') {
      persistDraftNow();
    }
    onExit();
  };

  // Timestamp-anchored elapsed workout clock
  useEffect(() => {
    if (!started || paused || phase !== 'active' || runStartedAt === null) {
      setElapsedSec(accumulatedRef.current);
      return;
    }
    const tick = () => {
      setElapsedSec(accumulatedRef.current + Math.floor((Date.now() - runStartedAt) / 1000));
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [started, paused, phase, runStartedAt]);

  // Begin active session after prep countdown finishes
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
    const firstExName = getExerciseById(liveDay.exercises[0]?.exerciseId || '')?.name || liveDay.title;
    speakCoachingCue(`Exercise starting: ${firstExName}.`, voiceOptsRef.current);
  }, [liveDay.exercises, liveDay.title]);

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
      speakCoachingCue(`Get ready for Pull-ups. First exercise: ${firstExName}.`, voiceOptsRef.current);
      window.setTimeout(() => {
        startingRef.current = false;
      }, 300);
      return;
    }
    beginActiveSession();
    startingRef.current = false;
  };

  // Timestamp-anchored Preparation Countdown (default 15s)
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

  // Timestamp-anchored Rest Countdown (accurate through pause/resume & backgrounding)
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
        nextName ? `Rest finished. Next exercise: ${nextName}.` : 'Rest finished. Ready for your next set.',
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
      if (rem === 0) finishRestNow(true);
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

  // Timestamp-anchored Hold Timer (Dead Hang / Short Dead Hang / Top Hold)
  useEffect(() => {
    if (!workTimerRunning || paused || isResting) {
      workTimerEndAtRef.current = null;
      return;
    }
    if (workTimerEndAtRef.current === null) {
      workTimerEndAtRef.current = Date.now() + workTimerRemaining * 1000;
    }
    const tick = () => {
      if (workTimerEndAtRef.current === null) return;
      const rem = Math.max(0, Math.ceil((workTimerEndAtRef.current - Date.now()) / 1000));
      setWorkTimerRemaining(rem);
      if (rem <= 0) {
        workTimerEndAtRef.current = null;
        setWorkTimerRunning(false);
        playSetCompleteChime(soundEnabledRef.current, audioVolumeRef.current);
        speakCoachingCue('Hold complete. Step down safely.', voiceOptsRef.current);
      }
    };
    tick();
    const id = window.setInterval(tick, 200);
    return () => window.clearInterval(id);
  }, [workTimerRunning, paused, isResting]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sunday Test 3-second countdown
  useEffect(() => {
    if (testCountdown <= 0) return;
    playPrepTick(testCountdown === 1, soundEnabledRef.current, audioVolumeRef.current);
    if (testCountdown === 1) {
      speakCoachingCue('Go! Strict form pull-ups.', voiceOptsRef.current);
    }
    const id = window.setTimeout(() => {
      setTestCountdown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(id);
  }, [testCountdown]);

  const toggleWorkoutPause = () => {
    if (phase !== 'active') return;
    if (!paused) {
      // Pausing workout: bank elapsed seconds + remaining rest + stop hold timer
      if (runStartedAtRef.current !== null) {
        const nextAcc = accumulatedRef.current + Math.floor((Date.now() - runStartedAtRef.current) / 1000);
        setAccumulatedSec(nextAcc);
        accumulatedRef.current = nextAcc;
      }
      setRunStartedAt(null);
      runStartedAtRef.current = null;
      if (restEndAtRef.current !== null) {
        const rem = Math.max(0, Math.ceil((restEndAtRef.current - Date.now()) / 1000));
        setRestRemainingPaused(rem);
        restPausedRef.current = rem;
        setRestEndAt(null);
        restEndAtRef.current = null;
      }
      setWorkTimerRunning(false);
      setPaused(true);
    } else {
      // Resuming workout
      const now = Date.now();
      setRunStartedAt(now);
      runStartedAtRef.current = now;
      if (restPausedRef.current > 0 && !restPausedLocal) {
        const nextEnd = now + restPausedRef.current * 1000;
        setRestEndAt(nextEnd);
        restEndAtRef.current = nextEnd;
        setRestRemainingPaused(0);
        restPausedRef.current = 0;
      }
      setPaused(false);
    }
  };

  const toggleRestPause = () => {
    if (!restPausedLocal) {
      const rem = restEndAtRef.current !== null
        ? Math.max(0, Math.ceil((restEndAtRef.current - Date.now()) / 1000))
        : restRemaining;
      setRestRemainingPaused(rem);
      restPausedRef.current = rem;
      setRestEndAt(null);
      restEndAtRef.current = null;
      setRestRemaining(rem);
      setRestPausedLocal(true);
    } else {
      const rem = restPausedRef.current > 0 ? restPausedRef.current : restRemaining;
      if (rem <= 0) {
        finishRestNow(false);
        return;
      }
      const nextEnd = Date.now() + rem * 1000;
      setRestEndAt(nextEnd);
      restEndAtRef.current = nextEnd;
      setRestRemainingPaused(0);
      restPausedRef.current = 0;
      setRestPausedLocal(false);
    }
  };

  const addRestSeconds = (extraSeconds: number) => {
    if (paused || restPausedLocal) {
      const next = Math.min(600, Math.max(0, restPausedRef.current + extraSeconds));
      setRestRemainingPaused(next);
      restPausedRef.current = next;
      setRestRemaining(next);
    } else if (restEndAtRef.current !== null) {
      const nextEnd = restEndAtRef.current + extraSeconds * 1000;
      setRestEndAt(nextEnd);
      restEndAtRef.current = nextEnd;
      setRestRemaining(Math.max(0, Math.ceil((nextEnd - Date.now()) / 1000)));
    }
    setRestTotalDuration((prev) => Math.max(prev + extraSeconds, restRemaining + extraSeconds));
  };

  const startRest = (seconds: number, label: string, targetExIdx: number | null) => {
    const cleanSec = Math.max(15, Math.min(300, Math.round(seconds)));
    setRestTotalDuration(cleanSec);
    setRestLabel(label);
    setRestTargetIdx(targetExIdx);
    restTargetIdxRef.current = targetExIdx;
    setRestPausedLocal(false);
    if (paused) {
      setRestRemainingPaused(cleanSec);
      restPausedRef.current = cleanSec;
      setRestRemaining(cleanSec);
      setRestEndAt(null);
      restEndAtRef.current = null;
    } else {
      const nextEnd = Date.now() + cleanSec * 1000;
      setRestEndAt(nextEnd);
      restEndAtRef.current = nextEnd;
      setRestRemaining(cleanSec);
      setRestRemainingPaused(0);
      restPausedRef.current = 0;
    }
  };

  const updateActualValue = (exIdx: number, setIdx: number, raw: string) => {
    setExercises((prev) =>
      prev.map((ex, ei) => {
        if (ei !== exIdx) return ex;
        return {
          ...ex,
          skipped: false,
          sets: ex.sets.map((s, si) => {
            if (si !== setIdx) return s;
            const cleanNum = parseStrictActualValue(raw);
            return { ...s, actualReps: raw, actualValue: cleanNum ?? undefined };
          }),
        };
      }),
    );
    setSetErrors((prev) => {
      if (!prev[`${exIdx}:${setIdx}`]) return prev;
      const next = { ...prev };
      delete next[`${exIdx}:${setIdx}`];
      return next;
    });
  };

  const stepActualValue = (exIdx: number, setIdx: number, delta: number) => {
    const cur = exercises[exIdx]?.sets[setIdx];
    const base = parseStrictActualValue(cur?.actualReps ?? '', cur?.actualValue) ?? 0;
    const next = Math.max(0, Math.min(200, base + delta));
    updateActualValue(exIdx, setIdx, String(next));
  };

  const handleOpenFinishFlow = () => {
    if (completedSetsTotal === 0) {
      setFinishGuard('empty');
      return;
    }
    const allDone = exercises.every(
      (ex) => ex.skipped || ex.sets.every((s) => s.completed),
    );
    if (!allDone) {
      setCompletedAsPlanned(false);
      setFinishGuard('partial');
      return;
    }
    setCompletedAsPlanned(true);
    if (runStartedAtRef.current !== null) {
      const nextAcc = accumulatedRef.current + Math.floor((Date.now() - runStartedAtRef.current) / 1000);
      setAccumulatedSec(nextAcc);
      accumulatedRef.current = nextAcc;
      setRunStartedAt(null);
      runStartedAtRef.current = null;
    }
    setRestEndAt(null);
    restEndAtRef.current = null;
    setRestRemaining(0);
    setWorkTimerRunning(false);
    setPhase('feedback');
  };

  const handleCompleteCurrentSet = (exIdx: number, setIdx: number, explicitValue?: string) => {
    const targetEx = exercises[exIdx];
    const targetSet = targetEx?.sets[setIdx];
    if (!targetEx || !targetSet) return;
    unlockWorkoutAudio();

    const isTestLast = isSundayPullupTest && exIdx === exercises.length - 1;
    const candidateRaw =
      explicitValue !== undefined
        ? explicitValue
        : isTimeExercise && workTimerRemaining > 0 && targetSet.actualValue
          ? String(targetSet.actualValue)
          : targetSet.actualReps;

    if (!isTestLast) {
      const resolvedMetric = inferExerciseMetric(targetEx);
      const validation = validateSetValueInput(
        candidateRaw,
        resolvedMetric.metricType,
        resolvedMetric.unit,
      );
      if (!validation.valid) {
        setSetErrors((prev) => ({ ...prev, [`${exIdx}:${setIdx}`]: validation.error || 'Enter a valid number.' }));
        return;
      }
    }

    const numericVal = parseStrictActualValue(candidateRaw) ?? 0;
    const nextExercises = exercises.map((ex, ei) => {
      if (ei !== exIdx) return ex;
      return {
        ...ex,
        skipped: false,
        sets: ex.sets.map((s, si) =>
          si === setIdx
            ? {
                ...s,
                actualReps: String(numericVal),
                actualValue: numericVal,
                completed: true,
              }
            : s,
        ),
      };
    });
    setExercises(nextExercises);
    setWorkTimerRunning(false);
    playSetCompleteChime(soundEnabledRef.current, audioVolumeRef.current);

    const exDoneNow = nextExercises[exIdx].sets.every((s) => s.completed);
    const hasMoreSetsInEx = !exDoneNow;
    const nextIncompleteEx = nextExercises.findIndex((e, i) => i > exIdx && !e.skipped && !e.sets.every((s) => s.completed));
    const planRest = resolveRestSeconds(liveDay.exercises[exIdx]?.restSeconds, appSettings.restTimerSeconds);

    if (hasMoreSetsInEx) {
      speakCoachingCue(`Set ${setIdx + 1} complete. Rest ${planRest} seconds.`, voiceOptsRef.current);
      startRest(planRest, 'Rest Between Sets', exIdx);
      return;
    }

    if (nextIncompleteEx !== -1) {
      const betweenRest = getBetweenExerciseRest(planRest);
      const nextName = nextExercises[nextIncompleteEx]?.name || 'next exercise';
      speakCoachingCue(`Exercise complete. Rest ${betweenRest} seconds. Next: ${nextName}.`, voiceOptsRef.current);
      startRest(betweenRest, 'Next Exercise', nextIncompleteEx);
      return;
    }

    // All exercises completed or skipped -> proceed cleanly to feedback check-in
    if (runStartedAtRef.current !== null) {
      const nextAcc = accumulatedRef.current + Math.floor((Date.now() - runStartedAtRef.current) / 1000);
      setAccumulatedSec(nextAcc);
      accumulatedRef.current = nextAcc;
      setRunStartedAt(null);
      runStartedAtRef.current = null;
    }
    setRestEndAt(null);
    restEndAtRef.current = null;
    setRestRemaining(0);
    setPhase('feedback');
  };

  const handleUndoLastSet = (exIdx: number, setIdx: number) => {
    setExercises((prev) =>
      prev.map((ex, ei) =>
        ei !== exIdx
          ? ex
          : {
              ...ex,
              sets: ex.sets.map((s, si) => (si === setIdx ? { ...s, completed: false } : s)),
            },
      ),
    );
  };

  const handleSkipExercise = (exIdx: number) => {
    unlockWorkoutAudio();
    setWorkTimerRunning(false);
    const nextExercises = exercises.map((ex, ei) =>
      ei === exIdx ? { ...ex, skipped: true } : ex,
    );
    setExercises(nextExercises);
    const nextIdx = nextExercises.findIndex((e, i) => i > exIdx && !e.skipped && !e.sets.every((s) => s.completed));
    if (nextIdx !== -1) {
      setCurrentIdx(nextIdx);
      speakCoachingCue(`Skipped. Moving to ${nextExercises[nextIdx].name}.`, voiceOptsRef.current);
    } else {
      const anyCompleted = nextExercises.some((e) => e.sets.some((s) => s.completed));
      if (anyCompleted) {
        setFinishGuard('partial');
      } else {
        setFinishGuard('empty');
      }
    }
  };

  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || completedRef.current) return;
    if (isPullupDayCompleted(livePlan, weekNumber, liveDay.id, workouts)) {
      completedRef.current = true;
      setActiveDraft(null);
      return;
    }
    setSubmitting(true);
    setAdaptError(null);
    try {
      const finalDuration = Math.max(
        1,
        accumulatedRef.current +
          (runStartedAtRef.current !== null ? Math.floor((Date.now() - runStartedAtRef.current) / 1000) : 0),
      );
      const nowIso = new Date().toISOString();
      const prescribedRestByExerciseId: Record<string, number> = {};
      for (const pe of liveDay.exercises) {
        prescribedRestByExerciseId[pe.exerciseId] = resolveRestSeconds(pe.restSeconds);
      }
      const finalizedExercises = finalizeLoggedExercisesForSave(
        exercises,
        prescribedRestByExerciseId,
      );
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
        painNotes: painReported ? painNotes.trim() : '',
        completionStatus,
        programDay: resolvedProgramDay,
        recordSource: 'local',
        completedAt: nowIso,
      };

      const weekObj = livePlan.weeks.find((w) => w.weekNumber === weekNumber);
      const dayIdxInWeek = weekObj ? weekObj.days.findIndex((d) => d.id === liveDay.id) : -1;
      const nextScheduledDay: PlanDay | null =
        weekObj && dayIdxInWeek >= 0 && dayIdxInWeek + 1 < weekObj.days.length
          ? weekObj.days[dayIdxInWeek + 1]
          : null;

      const goalPriorWorkouts = workouts.filter((w) => w.planId === livePlan.id || w.goalId === livePlan.goalId);
      const reassessments = extractReassessmentHistory(assessments, 'pullups');
      const historySummary = computeWorkoutHistoryContext({
        workouts: goalPriorWorkouts,
        activePlan: livePlan,
        reassessmentSummaries: formatReassessmentSummariesForAI(reassessments),
      });

      const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
      let adaptation: AdaptationResult;
      if (!isOffline) {
        try {
          adaptation = await requestAIAdaptation({
            goalId: 'pullups',
            planTitle: livePlan.planTitle,
            fullBody: false,
            difficulty: livePlan.difficulty,
            equipment: profile.equipment,
            dayTitle: liveDay.title,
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

      const stableFullLogId = getPullupStableLogId(livePlan.id, weekNumber, liveDay.id);
      const tempLogForCheck: WorkoutLog = {
        id: stableFullLogId,
        goalId: 'pullups',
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
            id: getPullupPartialLogId(livePlan.id, weekNumber, liveDay.id),
          };

      const testExerciseIdx = exercises.length - 1;
      const recordedTestReps =
        isSundayPullupTest &&
        testExerciseIdx >= 0 &&
        exercises[testExerciseIdx]?.sets[0]?.completed
          ? Math.max(0, Math.min(200, Math.round(testMaxInput)))
          : undefined;

      const fullCompletion = isWorkoutLogFullCompletion(log);
      completedRef.current = true;
      await logWorkoutAndAdapt(
        log,
        livePlan.id,
        weekNumber,
        liveDay.id,
        adaptation,
        nextScheduledDay,
        typeof recordedTestReps === 'number'
          ? { recordedTestMaxReps: recordedTestReps }
          : undefined,
      );
      if (typeof recordedTestReps === 'number') {
        setSavedTestMaxReps(recordedTestReps);
      }
      setSavedLogId(log.id);
      setSavedWasFullCompletion(fullCompletion);
      setAdaptationResult(adaptation);
      playWorkoutCompleteChime(soundEnabledRef.current, audioVolumeRef.current);
      setPhase('summary');
    } catch (err) {
      completedRef.current = false;
      setAdaptError(
        err instanceof Error
          ? err.message
          : 'Could not save your Pull-up workout right now. Your progress stays on this device.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  // ==================== AUDIO & COUNTDOWN SETTINGS MODAL ====================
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
                {speechSupported ? 'Concise spoken Pull-up cues' : 'Not supported on this device'}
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
        </div>
      </div>
    );
  };

  // ==================== LOCKED DAY GUARD ====================
  if (!accessCheck.allowed && phase !== 'summary') {
    return (
      <div
        data-testid="workout-locked-guard"
        className="max-w-xl mx-auto py-10 px-4 space-y-4 kinetic-screen-enter"
      >
        <div className="rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] p-5 space-y-3 text-center">
          <AlertCircle className="w-8 h-8 text-[#FF795B] mx-auto" aria-hidden="true" />
          <h1 className="font-display text-lg font-bold text-[var(--kc-ink)]">Session Locked</h1>
          <p className="text-xs sm:text-sm text-[var(--kc-ink-muted)] leading-relaxed">
            {accessCheck.reason || 'Complete your previous required session first.'}
          </p>
          <button
            type="button"
            onClick={onExit}
            className="w-full min-h-[46px] rounded-xl bg-[#087F73] text-white text-sm font-bold"
          >
            Back to Programme
          </button>
        </div>
      </div>
    );
  }

  // Shared helper to generate the next adaptive Pull-up week using the real saved test result
  const handleGenerateNextPullupWeek = async (recordedMaxReps: number) => {
    const nextWeekNum = weekNumber + 1;
    const hasNextWeek = livePlan.weeks.some((w) => w.weekNumber === nextWeekNum);
    const isFinalWeek = weekNumber >= PULLUP_TOTAL_WEEKS;
    if (genNextWeekBusy || isFinalWeek || hasNextWeek) return;
    setGenNextWeekBusy(true);
    setGenNextWeekError(null);
    try {
      const targetWeekNum = nextWeekNum as 2 | 3 | 4;
      const prevSummary = summarizePreviousPullupWeekForAI(
        livePlan,
        workouts,
        weekNumber,
        recordedMaxReps,
        previousTestBaseline,
      );
      const w1Meta = livePlan.weeks.find((w) => w.weekNumber === 1)?.adaptivePullup;
      const minutesPerDay = w1Meta?.minutesPerDay || 20;
      const resolvedStartDate =
        livePlan.startDate || livePlan.createdAt.slice(0, 10) || new Date().toISOString().slice(0, 10);

      const buildLocalFallback = () =>
        buildPullupWeekLocal({
          weekNumber: targetWeekNum,
          startDate: resolvedStartDate,
          initialMaxReps: initialPullupMax,
          previousMaxReps: previousTestBaseline,
          latestTestMaxReps: recordedMaxReps,
          testSkipped: false,
          targetReps: originalPullupTarget,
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
          const aiRes = await requestPullupWeekAI({
            weekNumber: targetWeekNum,
            startDate: resolvedStartDate,
            initialMaxReps: initialPullupMax,
            previousMaxReps: previousTestBaseline,
            latestTestMaxReps: recordedMaxReps,
            testSkipped: false,
            targetReps: originalPullupTarget,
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

      const mergedWeeks = [
        ...livePlan.weeks.filter((w) => w.weekNumber !== targetWeekNum),
        nextWeek,
      ].sort((a, b) => a.weekNumber - b.weekNumber);
      await updatePlan({
        ...livePlan,
        weeks: mergedWeeks,
        status: 'active',
        updatedAt: new Date().toISOString(),
      });
      setGeneratedNextWeekInfo({ weekNumber: targetWeekNum, source: genSource });
    } catch (err) {
      setGenNextWeekError(
        err instanceof Error ? err.message : 'Could not build the next week right now.',
      );
    } finally {
      setGenNextWeekBusy(false);
    }
  };

  // ==================== READ-ONLY COMPLETED SESSION REPORT ====================
  // Reopening a completed Pull-up day NEVER starts a fresh workout or creates a duplicate log.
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
      liveDay.testSkipped
        ? null
        : typeof liveDay.recordedTestMaxReps === 'number' && Number.isFinite(liveDay.recordedTestMaxReps)
          ? liveDay.recordedTestMaxReps
          : isSundayPullupTest && completedLog
            ? (() => {
                const lastEx = completedLog.exercises?.[completedLog.exercises.length - 1];
                const firstDone = lastEx?.sets?.find((s) => s.completed);
                if (!firstDone) return null;
                if (typeof firstDone.actualValue === 'number' && Number.isFinite(firstDone.actualValue)) {
                  return Math.max(0, Math.round(firstDone.actualValue));
                }
                const m = String(firstDone.actualReps || '').match(/(\d+)/);
                return m ? Math.max(0, Math.round(Number(m[1]))) : null;
              })()
            : null;
    const techniqueLabel: Record<string, string> = {
      strict: 'Strict form',
      mostly_good: 'Mostly good',
      fatigued_form: 'Fatigued form',
      struggled: 'Struggled',
    };

    return (
      <div
        data-testid="pullup-completed-report"
        className="max-w-xl mx-auto py-3 space-y-4 pb-8 kinetic-screen-enter"
      >
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={handleSaveAndExit}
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
                {reportSummary.partialExercises.length > 0
                  ? ` · ${reportSummary.partialExercises.length} partial`
                  : ''}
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
              {
                label: 'Warm-up',
                accent: 'text-[#087F73] dark:text-[#7EE8DA]',
                items: liveDay.exercises
                  .map((pe, idx) => ({ pe, idx }))
                  .filter(({ pe }) => !isSundayPullupTest && isPullupWarmupDisplayItem(pe.exerciseId)),
              },
              {
                label: isSundayPullupTest ? 'Weekly Test' : 'Main Workout',
                accent: 'text-[#FF795B]',
                items: liveDay.exercises
                  .map((pe, idx) => ({ pe, idx }))
                  .filter(({ pe }) => isSundayPullupTest || !isPullupWarmupDisplayItem(pe.exerciseId)),
              },
            ] as const)
              .filter((sec) => sec.items.length > 0)
              .map((section) => (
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
                      const isPartial = Boolean(loggedEx) && doneSets.length > 0 && !isFull;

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
                              Planned: {loggedEx?.prescribedSets ?? pe.sets} × {loggedEx?.prescribedReps ?? pe.reps}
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
                                    : isPartial
                                      ? 'text-[#FF795B]'
                                      : 'text-[var(--kc-ink-muted)]'
                            }`}
                          >
                            {!loggedEx
                              ? 'Completed'
                              : isSkipped
                                ? 'Skipped'
                                : doneSets.length > 0
                                  ? `${doneSets.map((s) => (s.unit ? `${s.actualReps} ${s.unit}` : s.actualReps)).join(', ')}${isPartial ? ' (partial)' : ''}`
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
        {isSundayPullupTest && liveDay.testSkipped && (
          <section className="rounded-2xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800 p-4 text-xs text-amber-900 dark:text-amber-200">
            This Sunday max test was explicitly skipped. No test score was fabricated.
          </section>
        )}

        {isSundayPullupTest && savedRecordedMax !== null && (() => {
          const deltaVsPrev = savedRecordedMax - previousTestBaseline;
          const nextWeekNum = weekNumber + 1;
          const hasNextWeek = livePlan.weeks.some((w) => w.weekNumber === nextWeekNum);
          const isFinalWeek = weekNumber >= PULLUP_TOTAL_WEEKS;
          return (
            <section
              data-testid="pullup-sunday-test-completed-report-card"
              className="rounded-2xl bg-gradient-to-br from-[#101B3D] to-[#087F73] text-white p-5 space-y-3 shadow-md"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#FFB39F]">
                    Week {weekNumber} Max Test
                  </p>
                  <h2 className="font-display text-2xl font-extrabold tabular-nums">
                    {savedRecordedMax} Strict Pull-ups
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
                    {deltaVsPrev > 0 ? `+${deltaVsPrev}` : `${deltaVsPrev}`}
                  </p>
                </div>
                <div className="rounded-xl bg-white/10 p-2">
                  <p className="text-[10px] uppercase tracking-wider text-white/75">Target</p>
                  <p className="font-mono text-lg font-bold tabular-nums">{originalPullupTarget}</p>
                </div>
              </div>
              {!isFinalWeek && !hasNextWeek && !generatedNextWeekInfo && (
                <div className="space-y-2">
                  {genNextWeekError && <p className="text-xs text-[#FFD1C7]">{genNextWeekError}</p>}
                  <button
                    type="button"
                    disabled={genNextWeekBusy}
                    onClick={() => void handleGenerateNextPullupWeek(savedRecordedMax)}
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
          className="w-full min-h-[50px] rounded-2xl bg-[#087F73] hover:bg-[#06685E] text-white text-sm font-bold transition-colors"
        >
          Back to Programme
        </button>
      </div>
    );
  }

  // ==================== SUMMARY PHASE ====================
  if (phase === 'summary' && adaptationResult) {
    const syncInfo = savedLogId
      ? resolveRecordSyncStatus({
          isSignedIn: Boolean(user),
          entityId: savedLogId,
          pendingIds: pendingSyncWorkoutIds,
          overallSyncStatus: syncStatus,
        })
      : null;
    const summaryStats = summarizeWorkoutExercises(exercises);

    const nextWeekNum = weekNumber + 1;
    const hasNextWeek = livePlan.weeks.some((w) => w.weekNumber === nextWeekNum);
    const isFinalWeek = weekNumber >= PULLUP_TOTAL_WEEKS;
    const finalSummary = isFinalWeek ? getPullupFinalSummary(livePlan) : null;

    const handleGenerateNextWeek = async () => {
      if (savedTestMaxReps === null) return;
      await handleGenerateNextPullupWeek(savedTestMaxReps);
    };

    return (
      <div className="max-w-xl mx-auto py-4 space-y-4 pb-8 kinetic-screen-enter">
        <div className="rounded-2xl bg-gradient-to-br from-[#101B3D] via-[#0E314A] to-[#087F73] text-white p-5 space-y-3 shadow-md">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#7EE8DA]">
                {savedWasFullCompletion ? 'Workout Complete' : 'Partial Session Saved'}
              </p>
              <h1 className="font-display text-2xl font-extrabold mt-0.5">{liveDay.title}</h1>
            </div>
            <CheckCircle2 className="w-7 h-7 text-[#7EE8DA] shrink-0" aria-hidden="true" />
          </div>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-white/10 p-2.5">
              <p className="text-[10px] uppercase tracking-wider text-white/75">Sets</p>
              <p className="font-mono text-lg font-extrabold tabular-nums">
                {summaryStats.completedSets}/{summaryStats.totalSets}
              </p>
            </div>
            <div className="rounded-xl bg-white/10 p-2.5">
              <p className="text-[10px] uppercase tracking-wider text-white/75">Duration</p>
              <p className="font-mono text-lg font-extrabold tabular-nums">
                {formatClock(elapsedSec)}
              </p>
            </div>
            <div className="rounded-xl bg-white/10 p-2.5">
              <p className="text-[10px] uppercase tracking-wider text-white/75">Skipped</p>
              <p className="font-mono text-lg font-extrabold tabular-nums">
                {skippedExercisesCount}
              </p>
            </div>
          </div>
          {syncInfo && (
            <p className="text-[11px] text-white/80">
              {syncInfo === 'synced' ? 'Saved to cloud & this device' : 'Saved on this device'}
            </p>
          )}
        </div>

        <section className="rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] p-4 space-y-2.5">
          <p className="text-xs font-bold uppercase tracking-wider text-[#087F73] dark:text-[#7EE8DA]">
            Coaching Note
          </p>
          <p className="text-sm text-[var(--kc-ink)] leading-relaxed">
            {adaptationResult.headline}
          </p>
          {adaptationResult.explanation && (
            <p className="text-xs text-[var(--kc-ink-muted)] leading-relaxed">
              {adaptationResult.explanation}
            </p>
          )}
          {painReported && (
            <p className="text-xs text-[#B83B20] dark:text-[#FFB39F] pt-1 border-t border-[var(--kc-border)]">
              Discomfort was reported — keep pulling volume light and stop immediately if pain persists.
            </p>
          )}
        </section>

        {isSundayPullupTest && savedTestMaxReps !== null && (
          <section
            data-testid="pullup-sunday-test-summary-card"
            className="rounded-2xl bg-gradient-to-br from-[#101B3D] to-[#087F73] text-white p-5 space-y-4 shadow-md"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#FFB39F]">
                  Week {weekNumber} Max Test Saved
                </p>
                <h2 className="font-display text-2xl font-extrabold tabular-nums mt-0.5">
                  {savedTestMaxReps} Strict Pull-ups
                </h2>
              </div>
              <Trophy className="w-7 h-7 text-[#FFB39F] shrink-0" aria-hidden="true" />
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-white/10 p-2.5">
                <p className="text-[10px] uppercase tracking-wider text-white/75">Previous</p>
                <p className="font-mono text-lg font-bold tabular-nums">{previousTestBaseline}</p>
              </div>
              <div className="rounded-xl bg-white/15 p-2.5">
                <p className="text-[10px] uppercase tracking-wider text-white/75">Change</p>
                <p className="font-mono text-lg font-bold tabular-nums text-[#7EE8DA]">
                  {savedTestMaxReps - previousTestBaseline > 0
                    ? `+${savedTestMaxReps - previousTestBaseline}`
                    : `${savedTestMaxReps - previousTestBaseline}`}
                </p>
              </div>
              <div className="rounded-xl bg-white/10 p-2.5">
                <p className="text-[10px] uppercase tracking-wider text-white/75">Target</p>
                <p className="font-mono text-lg font-bold tabular-nums">{originalPullupTarget}</p>
              </div>
            </div>

            {isFinalWeek && finalSummary ? (
              <div className="rounded-xl bg-white/10 border border-white/15 p-3 text-xs">
                Start: <strong>{finalSummary.initialMaxReps}</strong> · Final achieved:{' '}
                <strong>{finalSummary.finalAchievedMaxReps ?? savedTestMaxReps}</strong> · Original target:{' '}
                <strong>{finalSummary.originalTargetReps}</strong>
              </div>
            ) : generatedNextWeekInfo ? (
              <div className="rounded-xl bg-white/15 border border-white/20 p-3 text-xs space-y-1">
                <p className="font-bold flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-[#FFB39F]" />
                  Week {generatedNextWeekInfo.weekNumber} Plan Ready!
                </p>
                <p className="text-white/85">
                  Built using your Week {weekNumber} logs and {savedTestMaxReps}-rep test (
                  {generatedNextWeekInfo.source === 'ai' ? 'AI Coach' : 'Local coaching engine'}).
                </p>
              </div>
            ) : hasNextWeek ? (
              <p className="text-xs font-medium text-[#7EE8DA]">
                Week {nextWeekNum} is already unlocked in your 30-day calendar.
              </p>
            ) : (
              <div className="space-y-2">
                {genNextWeekError && <p className="text-xs text-[#FFD1C7]">{genNextWeekError}</p>}
                <button
                  type="button"
                  data-testid="pullup-generate-next-week-btn"
                  disabled={genNextWeekBusy}
                  onClick={() => void handleGenerateNextWeek()}
                  className="w-full min-h-[48px] rounded-xl bg-white text-[#101B3D] text-sm font-bold inline-flex items-center justify-center gap-2 hover:bg-white/95 disabled:opacity-60"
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
        )}

        <button
          type="button"
          onClick={onComplete}
          className="w-full min-h-[50px] rounded-2xl bg-[#087F73] hover:bg-[#06685E] text-white text-sm font-bold transition-colors"
        >
          Back to Programme
        </button>
      </div>
    );
  }

  // ==================== FEEDBACK / CHECK-IN PHASE ====================
  if (phase === 'feedback') {
    return (
      <form
        onSubmit={(e) => void handleSubmitFeedback(e)}
        className="max-w-xl mx-auto py-4 space-y-4 pb-8 kinetic-screen-enter"
      >
        <div className="space-y-1">
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#087F73] dark:text-[#7EE8DA]">
            Quick Check-in
          </p>
          <h1 className="font-display text-2xl font-extrabold text-[var(--kc-ink)]">
            How did Pull-ups feel?
          </h1>
          <p className="text-xs text-[var(--kc-ink-muted)]">
            Your feedback guides next week&apos;s adaptive recovery and progression.
          </p>
        </div>

        <section className="rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] p-4 space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="text-[var(--kc-ink)]">Effort (RPE 1–10)</span>
              <span className="font-mono text-sm font-bold text-[#087F73] dark:text-[#7EE8DA] tabular-nums">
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
              aria-label="Session difficulty RPE"
            />
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-[var(--kc-ink)]">Form Quality</p>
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
                  className={`min-h-[40px] rounded-xl text-xs font-semibold border transition-colors ${
                    techniqueQuality === opt.id
                      ? 'bg-[#087F73] border-[#087F73] text-white'
                      : 'bg-[var(--kc-surface-muted)] border-[var(--kc-border)] text-[var(--kc-ink)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-[var(--kc-ink)]">Recovery State</p>
            <div className="grid grid-cols-3 gap-2">
              {(['fresh', 'normal', 'fatigued'] as RecoveryState[]).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setRecoveryState(opt)}
                  className={`min-h-[40px] rounded-xl text-xs font-bold capitalize border transition-colors ${
                    recoveryState === opt
                      ? 'bg-[#101B3D] border-[#101B3D] text-white dark:bg-[#087F73] dark:border-[#087F73]'
                      : 'bg-[var(--kc-surface-muted)] border-[var(--kc-border)] text-[var(--kc-ink)]'
                  }`}
                >
                  {opt}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-xs font-semibold text-[var(--kc-ink)] cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={painReported}
              onChange={(e) => setPainReported(e.target.checked)}
              className="accent-[#FF795B] h-4 w-4"
            />
            <span>I felt elbow, shoulder, or wrist discomfort</span>
          </label>
          {painReported && (
            <textarea
              value={painNotes}
              onChange={(e) => setPainNotes(e.target.value)}
              rows={2}
              placeholder="Briefly describe where and when discomfort occurred"
              className="w-full rounded-xl border border-[var(--kc-border)] bg-[var(--kc-surface-muted)] px-3 py-2 text-xs text-[var(--kc-ink)]"
            />
          )}
        </section>

        {adaptError && (
          <p className="text-xs font-medium text-[#B83B20] dark:text-[#FFB39F]">{adaptError}</p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full min-h-[52px] rounded-2xl bg-[#087F73] hover:bg-[#06685E] text-white text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60"
        >
          {submitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Saving Session…</span>
            </>
          ) : (
            <span>Save & Finish Workout</span>
          )}
        </button>
      </form>
    );
  }

  // ==================== COMPACT START / OVERVIEW SCREEN (`phase === 'ready'`) ====================
  if (phase === 'ready') {
    const isRecoverySession = liveDay.sessionType === 'recovery';
    return (
      <div className="max-w-xl mx-auto flex flex-col min-h-[calc(100dvh-5rem)] pb-4 kinetic-screen-enter">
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

        {/* Emerald-Teal Gradient Session Header (matching Push-ups) */}
        <div className="rounded-2xl bg-gradient-to-br from-[#101B3D] via-[#0E314A] to-[#087F73] text-white px-4 py-4 space-y-1.5 shadow-sm">
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#FFB39F] tabular-nums">
            Week {weekNumber} · Day {resolvedProgramDay} · Pull-ups
            {isSundayPullupTest ? ' · Max Test' : isRecoverySession ? ' · Active Recovery' : ''}
          </p>
          <h1 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight leading-snug">
            {liveDay.title}
          </h1>
          <p className="text-xs font-medium text-white/85 tabular-nums">
            ~{liveDay.estimatedMinutes} min · {exercises.length} exercises · {totalSetsTarget} sets
          </p>
        </div>

        {/* Warm-up, Main Workout, and Recovery Separation */}
        <div className="flex-1 mt-3 space-y-3 overflow-y-auto">
          {warmupItems.length > 0 && (
            <section
              data-testid="pullup-overview-warmup"
              className="rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] px-3.5 py-2.5"
            >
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
            <section
              data-testid="pullup-overview-main"
              className="rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] px-3.5 py-2.5"
            >
              <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-[#FF795B] pb-1.5">
                {isSundayPullupTest ? 'Weekly Test' : `Main Workout · ${mainItems.length}`}
              </p>
              <div className="divide-y divide-[var(--kc-border)]">
                {mainItems.map(({ idx, pe, ex }) => (
                  <div key={`${pe.exerciseId}-${idx}`} className="py-2 flex items-center justify-between gap-3">
                    <span className="text-sm font-semibold text-[var(--kc-ink)] truncate">{ex.name}</span>
                    <span className="text-xs font-mono tabular-nums text-[var(--kc-ink-muted)] shrink-0">
                      {isSundayPullupTest ? '1 × Max Strict' : `${pe.sets} × ${pe.reps}`}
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

        <div className="sticky bottom-0 pt-3 bg-[var(--kc-bg)]">
          <button
            type="button"
            data-testid="pullup-start-workout-btn"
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
  const previewPlanEx = liveDay.exercises[previewIdx];
  const isWarmupCurrent =
    !isSundayPullupTest &&
    Boolean(previewPlanEx && isPullupWarmupDisplayItem(previewPlanEx.exerciseId));
  const restPct =
    restTotalDuration > 0 ? Math.max(0, Math.min(100, (restRemaining / restTotalDuration) * 100)) : 0;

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
              handleSaveAndExit();
            }
          }}
          className="h-10 w-10 rounded-xl bg-[var(--kc-surface)] border border-[var(--kc-border)] flex items-center justify-center text-[var(--kc-ink-muted)] hover:text-[var(--kc-ink)] shrink-0"
          aria-label={phase === 'prep' ? 'Cancel countdown' : 'Exit workout'}
        >
          {phase === 'prep' ? <X className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
        </button>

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

        {phase === 'active' && (
          <>
            <button
              type="button"
              onClick={() => setShowInstructions(true)}
              className="h-10 w-10 rounded-xl bg-[var(--kc-surface)] border border-[var(--kc-border)] flex items-center justify-center text-[var(--kc-ink-muted)] hover:text-[var(--kc-ink)] shrink-0"
              aria-label="Exercise instructions"
            >
              <Info className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setShowExerciseList(true)}
              className="h-10 w-10 rounded-xl bg-[var(--kc-surface)] border border-[var(--kc-border)] flex items-center justify-center text-[var(--kc-ink-muted)] hover:text-[var(--kc-ink)] shrink-0"
              aria-label="Workout exercises"
            >
              <List className="w-4 h-4" />
            </button>
          </>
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
          visualKey={previewCatalog?.visualKey || 'img_pullup'}
          paused={phase === 'active' && paused && !isResting}
          minimal
          aspectClass="h-[37dvh] min-h-[220px] max-h-[340px]"
          fallbackText={previewLogged.name}
        />
      </div>

      {/* 3. FOCUSED PHASE PANEL (PREP / REST / ACTIVE) */}
      {phase === 'prep' ? (
        <div
          data-testid="pullup-prep-panel"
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
              data-testid="pullup-skip-prep-btn"
              onClick={beginActiveSession}
              className="min-h-[48px] rounded-xl bg-[#087F73] text-white text-xs font-bold"
            >
              Start Now
            </button>
          </div>
        </div>
      ) : isResting ? (
        <div
          data-testid="pullup-rest-panel"
          className="flex-1 flex flex-col justify-between gap-3 py-1"
        >
          <div className="text-center space-y-1.5">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#FF795B]">
              {restPausedLocal || paused ? 'Rest Paused' : 'Rest · Next Up'}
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
              data-testid="pullup-rest-add-20-btn"
              onClick={() => addRestSeconds(20)}
              className="min-h-[50px] rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] text-sm font-bold text-[#101B3D] dark:text-white tabular-nums"
            >
              +20s
            </button>
            <button
              type="button"
              data-testid="pullup-skip-rest-btn"
              onClick={() => finishRestNow(false)}
              className="min-h-[50px] rounded-2xl bg-[#087F73] hover:bg-[#06685E] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5"
            >
              <span>Skip Rest</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col justify-between gap-2.5 py-0.5">
          <div className="text-center space-y-0.5">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#087F73] dark:text-[#7EE8DA]">
              {isCurrentTestExercise
                ? 'Sunday Max Test · Strict Pull-ups'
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
                  aria-label="Decrease strict pull-ups"
                >
                  <Minus className="w-5 h-5" />
                </button>
                <div className="text-center min-w-[90px]">
                  <span className="font-mono text-4xl font-extrabold tabular-nums text-[var(--kc-ink)]">
                    {testCountdown > 0 ? testCountdown : testMaxInput}
                  </span>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--kc-ink-muted)]">
                    {testCountdown > 0 ? 'Grip the Bar' : 'Strict Reps'}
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
                  aria-label="Increase strict pull-ups"
                >
                  <Plus className="w-5 h-5" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  unlockWorkoutAudio();
                  setTestCountdown(3);
                }}
                className="w-full min-h-[36px] rounded-xl bg-[var(--kc-surface-muted)] text-xs font-semibold text-[var(--kc-ink)]"
              >
                Start 3-Second Countdown
              </button>
              <label className="flex items-center justify-center gap-2 text-[11px] font-medium text-[var(--kc-ink-muted)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={testFormConfirmed}
                  onChange={(e) => setTestFormConfirmed(e.target.checked)}
                  className="accent-[#087F73] h-4 w-4 rounded"
                />
                <span>Full range from dead hang to chin over bar</span>
              </label>
            </div>
          ) : isTimeExercise ? (
            <div className="rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] px-4 py-3 flex items-center justify-between gap-3">
              <div>
                <p className="font-mono text-4xl font-extrabold tabular-nums text-[#101B3D] dark:text-white leading-none">
                  {formatClock(workTimerRemaining)}
                </p>
                <p className="text-[11px] text-[var(--kc-ink-muted)] mt-1">
                  Hold timer {workTimerRunning ? 'running' : 'paused'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const parsed = parsePrescription(currentLogged.targetReps, true);
                    workTimerEndAtRef.current = null;
                    setWorkTimerRemaining(parsed.suggestedValue || 30);
                    setWorkTimerRunning(false);
                  }}
                  className="h-11 w-11 rounded-xl bg-[var(--kc-surface-muted)] flex items-center justify-center text-[var(--kc-ink)]"
                  aria-label="Reset hold timer"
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

          {!isCurrentTestExercise && (
            <div className="flex items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-0.5">
                {currentLogged.sets.map((s, si) => (
                  <button
                    key={s.setNumber}
                    type="button"
                    onClick={() => (s.completed ? handleUndoLastSet(currentIdx, si) : undefined)}
                    className="min-h-[36px] px-1 inline-flex items-center justify-center rounded-lg"
                    title={s.completed ? `Set ${s.setNumber} done — tap to undo` : `Set ${s.setNumber}`}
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

          {/* Thumb-Zone Bottom Controls: Previous | Complete | Skip / Next */}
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
              data-testid="pullup-complete-set-btn"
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
                  const testVal = String(Math.max(0, Math.min(200, testMaxInput)));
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
              data-testid="pullup-skip-exercise-btn"
              onClick={() => {
                if (currentLogged.sets.some((s) => s.completed)) {
                  if (currentIdx < exercises.length - 1) setCurrentIdx(currentIdx + 1);
                  else handleOpenFinishFlow();
                } else {
                  handleSkipExercise(currentIdx);
                }
              }}
              className="min-h-[52px] min-w-[56px] px-3 rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] text-[var(--kc-ink-muted)] hover:text-[var(--kc-ink)] flex items-center justify-center"
              aria-label={currentLogged.sets.some((s) => s.completed) ? 'Next exercise' : 'Skip exercise'}
              title={currentLogged.sets.some((s) => s.completed) ? 'Next exercise' : 'Skip exercise'}
            >
              {currentLogged.sets.some((s) => s.completed) ? (
                <ChevronRight className="w-5 h-5" />
              ) : (
                <SkipForward className="w-5 h-5" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* Exercise Instructions Drawer */}
      {showInstructions && currentCatalog && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#101B3D]/50 p-3">
          <div
            role="dialog"
            aria-label={`${currentCatalog.name} instructions`}
            className="w-full max-w-sm rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] p-4 space-y-3 shadow-xl max-h-[80dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--kc-ink)]">{currentCatalog.name}</h2>
              <button
                type="button"
                onClick={() => setShowInstructions(false)}
                className="h-9 w-9 rounded-lg flex items-center justify-center text-[var(--kc-ink-muted)] hover:bg-[var(--kc-surface-muted)]"
                aria-label="Close instructions"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <ol className="list-decimal list-inside space-y-1.5 text-xs text-[var(--kc-ink)] leading-relaxed">
              {currentCatalog.instructions.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ol>
            {currentCatalog.safetyNotes && (
              <p className="text-[11px] text-[var(--kc-ink-muted)] pt-2 border-t border-[var(--kc-border)]">
                <strong className="text-[var(--kc-ink)]">Safety:</strong> {currentCatalog.safetyNotes}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Exercise List Drawer */}
      {showExerciseList && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#101B3D]/50 p-3">
          <div
            role="dialog"
            aria-label="Session exercises"
            className="w-full max-w-sm rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] p-4 space-y-3 shadow-xl max-h-[80dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--kc-ink)]">Session Exercises</h2>
              <button
                type="button"
                onClick={() => setShowExerciseList(false)}
                className="h-9 w-9 rounded-lg flex items-center justify-center text-[var(--kc-ink-muted)] hover:bg-[var(--kc-surface-muted)]"
                aria-label="Close exercise list"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="divide-y divide-[var(--kc-border)]">
              {exercises.map((ex, i) => {
                const done = ex.sets.filter((s) => s.completed).length;
                const active = i === currentIdx;
                return (
                  <button
                    key={`${ex.exerciseId}-${i}`}
                    type="button"
                    onClick={() => {
                      setCurrentIdx(i);
                      setShowExerciseList(false);
                    }}
                    className={`w-full py-2.5 px-2 rounded-lg flex items-center justify-between gap-2 text-left ${
                      active ? 'bg-[#087F73]/10' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[var(--kc-ink)] truncate">
                        {i + 1}. {ex.name}
                      </p>
                      <p className="text-[11px] text-[var(--kc-ink-muted)] tabular-nums">
                        {ex.skipped
                          ? 'Skipped'
                          : `${done}/${ex.sets.length} sets · ${ex.targetReps}`}
                      </p>
                    </div>
                    {done === ex.sets.length && (
                      <CheckCircle2 className="w-4 h-4 text-[#087F73] shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Finish Guard Modal (honest empty / partial session options) */}
      {finishGuard && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#101B3D]/50 p-3">
          <div
            role="dialog"
            aria-label="Finish workout options"
            className="w-full max-w-sm rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] p-4 space-y-3 shadow-xl"
          >
            <h2 className="text-sm font-bold text-[var(--kc-ink)]">
              {finishGuard === 'empty' ? 'No sets logged yet' : 'Save partial session?'}
            </h2>
            <p className="text-xs text-[var(--kc-ink-muted)] leading-relaxed">
              {finishGuard === 'empty'
                ? 'Log at least one set to record this workout, or exit and come back anytime.'
                : `You completed ${completedSetsTotal} of ${totalSetsTarget} sets. You can keep going or save your partial session honestly.`}
            </p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => setFinishGuard(null)}
                className="w-full min-h-[44px] rounded-xl bg-[#087F73] text-white text-xs font-bold"
              >
                Continue Workout
              </button>
              {finishGuard === 'partial' && (
                <button
                  type="button"
                  onClick={() => {
                    setFinishGuard(null);
                    if (runStartedAtRef.current !== null) {
                      const nextAcc = accumulatedRef.current + Math.floor((Date.now() - runStartedAtRef.current) / 1000);
                      setAccumulatedSec(nextAcc);
                      accumulatedRef.current = nextAcc;
                      setRunStartedAt(null);
                      runStartedAtRef.current = null;
                    }
                    setRestEndAt(null);
                    restEndAtRef.current = null;
                    setRestRemaining(0);
                    setPhase('feedback');
                  }}
                  className="w-full min-h-[44px] rounded-xl border border-[var(--kc-border)] text-xs font-bold text-[var(--kc-ink)]"
                >
                  Save Partial &amp; Check In
                </button>
              )}
              <button
                type="button"
                data-testid="save-and-exit-resume-btn"
                onClick={() => {
                  setFinishGuard(null);
                  handleSaveAndExit();
                }}
                className="w-full min-h-[42px] rounded-xl text-xs font-semibold text-[var(--kc-ink-muted)] hover:text-[var(--kc-ink)]"
              >
                Save &amp; Exit / Resume Later
              </button>
            </div>
          </div>
        </div>
      )}

      {renderAudioPopover()}
    </div>
  );
};
