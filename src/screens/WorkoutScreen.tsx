import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BellRing,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Dumbbell,
  FastForward,
  Flame,
  HeartPulse,
  Loader2,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Target,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getExerciseById } from '../data/exercises';
import { requestAIAdaptation, requestPullupWeekAI, requestPushupWeekAI } from '../lib/api';
import { sanitizeDocId } from '../lib/syncEngine';
import {
  canLaunchPlanDay,
  getNextWorkoutAttemptId,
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
  getPullupFinalSummary,
  getPullupInitialMax,
  getPullupOriginalTarget,
  PULLUP_TOTAL_WEEKS,
  summarizePreviousPullupWeekForAI,
} from '../lib/pullupWeekly';
import { buildLocalAdaptation, buildPullupWeekLocal, buildPushupWeekLocal } from '../utils/planGenerator';
import { ExerciseDemoPlayer } from '../components/ExerciseDemoPlayer';
import { PushupWorkoutPlayer } from '../components/PushupWorkoutPlayer';
import { PullupWorkoutPlayer } from '../components/PullupWorkoutPlayer';
import { KnockKneesWorkoutPlayer } from '../components/KnockKneesWorkoutPlayer';
import {
  computeWorkoutBestByMetric,
  computeWorkoutBestRepsOnly,
  computeWorkoutHistoryContext,
  finalizeLoggedExercisesForSave,
  formatMetricValue,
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
import type { AssessmentProgramKey } from '../types/fitness';
import {
  getWorkoutSoundEnabled,
  playPrepTick,
  setWorkoutSoundEnabled,
  speakCoachingCue,
  stopSpeech,
  triggerRestCompleteFeedback,
  unlockWorkoutAudio,
} from '../lib/workoutFeedback';
import { isWakeLockSupported, useAppSettings } from '../lib/appSettings';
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

interface WorkoutScreenProps {
  plan: TrainingPlan;
  weekNumber: number;
  day: PlanDay;
  programDay?: number;
  initialDraft?: ActiveWorkoutDraft | null;
  onExit: () => void;
  onComplete: () => void;
}

type PlayerPhase = 'ready' | 'active' | 'feedback' | 'summary';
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

export const WorkoutScreen: React.FC<WorkoutScreenProps> = (props) => {
  const isPushupOnlyGoal =
    props.plan.goalId === 'pushups' && !/full\s*body/i.test(props.plan.goalTitle);
  if (isPushupOnlyGoal) {
    return <PushupWorkoutPlayer {...props} />;
  }
  const isPullupOnlyGoal =
    props.plan.goalId === 'pullups' && !/full\s*body/i.test(props.plan.goalTitle);
  if (isPullupOnlyGoal) {
    return <PullupWorkoutPlayer {...props} />;
  }
  if (props.plan.goalId === 'knee_alignment') {
    return <KnockKneesWorkoutPlayer {...props} />;
  }
  return <LegacyWorkoutScreen {...props} />;
};

const LegacyWorkoutScreen: React.FC<WorkoutScreenProps> = ({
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
  const isSundayPushupTest = Boolean(day.isWeeklyTest);
  const isPullupOnlyPlan =
    plan.goalId === 'pullups' && !/full\s*body/i.test(plan.goalTitle);
  const livePlan = plans.find((p) => p.id === plan.id) || plan;
  const initialPushupMax = isPullupOnlyPlan
    ? getPullupInitialMax(livePlan)
    : getPushupInitialMax(livePlan);
  const previousTestBaseline =
    typeof day.previousMaxReps === 'number'
      ? day.previousMaxReps
      : initialPushupMax;
  const originalPushupTarget = isPullupOnlyPlan
    ? getPullupOriginalTarget(livePlan)
    : getPushupOriginalTarget(livePlan);

  const [adaptationDecision, setAdaptationDecision] = useState<'pending' | 'accepted' | 'declined'>('pending');
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [savedLogId, setSavedLogId] = useState<string | null>(null);
  const [savedWasFullCompletion, setSavedWasFullCompletion] = useState<boolean>(true);
  const [testMaxInput, setTestMaxInput] = useState<number>(() =>
    typeof day.recordedTestMaxReps === 'number'
      ? day.recordedTestMaxReps
      : Math.max(1, previousTestBaseline),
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
  const [prepRemaining, setPrepRemaining] = useState<number>(0);
  const [setWorkTimerSec, setSetWorkTimerSec] = useState<number>(30);
  const [setWorkRemaining, setSetWorkRemaining] = useState<number>(0);
  const [setWorkRunning, setSetWorkRunning] = useState<boolean>(false);
  const [wakeLockActive, setWakeLockActive] = useState<boolean>(false);

  const resolvedProgramDay =
    programDay ?? day.programDay ?? (weekNumber - 1) * 7 + (day.weekDay || 1);

  const matchesDraft = Boolean(
    initialDraft &&
      initialDraft.planId === plan.id &&
      initialDraft.weekNumber === weekNumber &&
      initialDraft.dayId === day.id,
  );

  // Determine whether the draft represents an explicitly started session
  const draftWasStarted = Boolean(
    matchesDraft &&
      initialDraft &&
      (initialDraft.started === true ||
        initialDraft.phase === 'feedback' ||
        (initialDraft.phase === 'active' && (initialDraft.elapsedSeconds ?? 0) > 0)),
  );

  // Authoritative lock guard snapshot captured on mount (never flashes locked after completing)
  const accessCheck = useMemo(
    () => canLaunchPlanDay(plan, weekNumber, day.id, workouts, initialDraft),
    [plan, weekNumber, day.id, workouts, initialDraft],
  );

  // Capture attemptId once so double-clicks, retries, or refreshes reuse the exact same log ID,
  // while retrying after a prior partial attempt or repeating a completed day gets a fresh ID.
  const attemptIdRef = useRef<string>(
    matchesDraft && initialDraft?.attemptId
      ? initialDraft.attemptId
      : getNextWorkoutAttemptId(plan.id, weekNumber, day.id, Boolean(day.completed), workouts),
  );

  const [exercises, setExercises] = useState<LoggedExercise[]>(() => {
    if (matchesDraft && initialDraft?.exercises?.length) {
      return hydrateDraftExercises(initialDraft.exercises);
    }
    return buildInitialExercises(day);
  });

  const [currentIdx, setCurrentIdx] = useState(() => {
    if (matchesDraft && initialDraft) {
      return Math.min(
        Math.max(0, initialDraft.currentExerciseIndex),
        Math.max(0, day.exercises.length - 1),
      );
    }
    return 0;
  });

  const [phase, setPhase] = useState<PlayerPhase>(() => {
    if (!matchesDraft || !initialDraft) return 'ready';
    if (initialDraft.phase === 'feedback') return 'feedback';
    if (draftWasStarted) return 'active';
    return 'ready';
  });

  const [started, setStarted] = useState<boolean>(draftWasStarted);

  // Timestamp-anchored timer: accumulatedSec stores seconds completed before the current run segment.
  const [accumulatedSec, setAccumulatedSec] = useState<number>(() => {
    if (!matchesDraft || !initialDraft) return 0;
    return Math.max(0, Math.floor(initialDraft.elapsedSeconds ?? 0));
  });

  const [paused, setPaused] = useState<boolean>(() => {
    if (!draftWasStarted) return true;
    return Boolean(initialDraft?.paused);
  });

  const [runStartedAt, setRunStartedAt] = useState<number | null>(() => {
    if (!draftWasStarted || initialDraft?.paused) return null;
    if (typeof initialDraft?.runStartedAt === 'number' && initialDraft.runStartedAt > 0) {
      return initialDraft.runStartedAt;
    }
    return Date.now();
  });

  const [elapsedSec, setElapsedSec] = useState<number>(() => {
    if (!matchesDraft || !initialDraft) return 0;
    const base = Math.max(0, Math.floor(initialDraft.elapsedSeconds ?? 0));
    if (draftWasStarted && !initialDraft.paused && typeof initialDraft.runStartedAt === 'number') {
      const liveDelta = Math.max(0, Math.floor((Date.now() - initialDraft.runStartedAt) / 1000));
      return base + liveDelta;
    }
    return base;
  });

  // Accurate timestamp-based rest timer that freezes cleanly when paused
  const [restEndAt, setRestEndAt] = useState<number | null>(() => {
    if (!draftWasStarted || !initialDraft || initialDraft.paused) return null;
    if (initialDraft.restEndAt && initialDraft.restEndAt > Date.now()) {
      return initialDraft.restEndAt;
    }
    return null;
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
    matchesDraft && initialDraft?.restLabel ? initialDraft.restLabel : 'Rest between sets',
  );
  const [restRemaining, setRestRemaining] = useState<number>(() => {
    if (!draftWasStarted || !initialDraft) return 0;
    if (initialDraft.paused) {
      return Math.max(0, initialDraft.restRemainingPaused || 0);
    }
    if (initialDraft.restEndAt && initialDraft.restEndAt > Date.now()) {
      return Math.max(0, Math.ceil((initialDraft.restEndAt - Date.now()) / 1000));
    }
    return 0;
  });

  const [restCompletedMessage, setRestCompletedMessage] = useState<string | null>(() => {
    if (matchesDraft && initialDraft?.restCompleted) {
      return initialDraft.restCompletedMessage || 'Rest complete — ready for your next set.';
    }
    // If an active rest expired while the app was closed/refreshed, notify clearly on reopen
    if (
      draftWasStarted &&
      initialDraft &&
      !initialDraft.paused &&
      initialDraft.restEndAt &&
      initialDraft.restEndAt <= Date.now()
    ) {
      return initialDraft.restLabel === 'Rest before next exercise'
        ? 'Rest complete — ready for the next exercise.'
        : 'Rest complete — ready for your next set.';
    }
    return null;
  });

  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => appSettings.soundEnabled ?? getWorkoutSoundEnabled());
  useEffect(() => {
    setSoundEnabled(appSettings.soundEnabled);
  }, [appSettings.soundEnabled]);

  useEffect(() => {
    if (testCountdown <= 0) return;
    playPrepTick(testCountdown === 1, soundEnabledRef.current);
    if (testCountdown === 1) {
      speakCoachingCue(
        isPullupOnlyPlan ? 'Go! Strict form pull-ups.' : 'Go! Strict form push-ups.',
        voiceOptsRef.current,
      );
    }
    const id = window.setTimeout(() => {
      setTestCountdown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(id);
  }, [isPullupOnlyPlan, testCountdown]);
  const [setErrors, setSetErrors] = useState<Record<string, string>>({});
  const [showMoreGuidance, setShowMoreGuidance] = useState(false);
  const [finishGuard, setFinishGuard] = useState<FinishGuardState>(null);

  // Post-workout check-in & confirmation state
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

  const completedRef = useRef<boolean>(false);
  const setActionLockRef = useRef<number>(0);
  const soundEnabledRef = useRef<boolean>(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const voiceOptsRef = useRef({
    enabled: appSettings.voiceEnabled,
    engine: appSettings.voiceEngine,
    voiceURI: appSettings.voiceURI,
    lang: resolveLocale(profile.language),
  });
  voiceOptsRef.current = {
    enabled: appSettings.voiceEnabled,
    engine: appSettings.voiceEngine,
    voiceURI: appSettings.voiceURI,
    lang: resolveLocale(profile.language),
  };
  const restOverrideRef = useRef<number | null>(appSettings.restTimerSeconds);
  restOverrideRef.current = appSettings.restTimerSeconds;
  const elapsedRef = useRef<number>(elapsedSec);
  elapsedRef.current = elapsedSec;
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
  const restCompletedMsgRef = useRef<string | null>(restCompletedMessage);
  restCompletedMsgRef.current = restCompletedMessage;

  const computeLiveElapsed = useCallback((): number => {
    const start = runStartedAtRef.current;
    if (start !== null) {
      return accumulatedRef.current + Math.max(0, Math.floor((Date.now() - start) / 1000));
    }
    return accumulatedRef.current;
  }, []);

  const persistDraftNow = useCallback(
    (overrides?: Partial<ActiveWorkoutDraft>) => {
      if (phase === 'summary' || completedRef.current) return;
      const isActivelyRunning = !paused && started && phase === 'active' && runStartedAtRef.current !== null;
      const savedElapsed = isActivelyRunning ? accumulatedRef.current : computeLiveElapsed();
      const draftPhase: ActiveWorkoutDraft['phase'] = phase;
      setActiveDraft({
        planId: plan.id,
        goalId: plan.goalId,
        weekNumber,
        dayId: day.id,
        dayTitle: day.title,
        programDay: resolvedProgramDay,
        attemptId: attemptIdRef.current,
        startedAt: Date.now() - computeLiveElapsed() * 1000,
        elapsedSeconds: started ? savedElapsed : 0,
        currentExerciseIndex: currentIdx,
        exercises,
        paused,
        restEndAt: paused ? null : restEndAtRef.current,
        restRemainingPaused: paused ? restPausedRef.current : 0,
        restLabel: restLabelRef.current,
        phase: draftPhase,
        started,
        runStartedAt: isActivelyRunning ? runStartedAtRef.current : null,
        restCompleted: Boolean(restCompletedMsgRef.current),
        restCompletedMessage: restCompletedMsgRef.current || undefined,
        ...overrides,
      });
    },
    [
      computeLiveElapsed,
      currentIdx,
      day.id,
      day.title,
      exercises,
      paused,
      phase,
      plan.goalId,
      plan.id,
      resolvedProgramDay,
      setActiveDraft,
      started,
      weekNumber,
    ],
  );

  // Persist draft on structural changes only once explicitly started and unlocked
  useEffect(() => {
    if (!started && phase === 'ready') return;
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
    restLabel,
    restCompletedMessage,
    accessCheck.allowed,
    persistDraftNow,
  ]);

  // Persist elapsed time every 5 seconds while actively running so refresh recovers accurately
  useEffect(() => {
    if (!started || phase !== 'active' || paused || completedRef.current) return;
    const id = window.setInterval(() => {
      if (!completedRef.current) {
        persistDraftNow({
          elapsedSeconds: accumulatedRef.current,
          runStartedAt: runStartedAtRef.current,
        });
      }
    }, 5_000);
    return () => window.clearInterval(id);
  }, [started, phase, paused, persistDraftNow]);

  // Accurate timestamp-anchored workout clock (stays exact across tab backgrounding)
  useEffect(() => {
    if (!started || paused || phase !== 'active' || runStartedAt === null) return;
    const syncClock = () => {
      setElapsedSec(accumulatedRef.current + Math.max(0, Math.floor((Date.now() - runStartedAt) / 1000)));
    };
    syncClock();
    const id = window.setInterval(syncClock, 500);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') syncClock();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [started, paused, phase, runStartedAt]);

  // Accurate rest countdown (freezes seamlessly when paused; fires completion cue once at 0)
  useEffect(() => {
    if (!started || phase !== 'active') return;
    if (paused) {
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
        const doneMsg =
          restLabelRef.current === 'Rest before next exercise'
            ? 'Rest complete — ready for the next exercise.'
            : 'Rest complete — ready for your next set.';
        setRestEndAt(null);
        setRestRemainingPaused(0);
        setRestCompletedMessage(doneMsg);
        triggerRestCompleteFeedback(soundEnabledRef.current);
        speakCoachingCue(doneMsg, voiceOptsRef.current);
      }
    };

    updateRest();
    const id = window.setInterval(updateRest, 250);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') updateRest();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [started, phase, restEndAt, paused, restRemainingPaused]);

  // Stop any queued voice cue when exiting the Workout Player
  useEffect(() => {
    return () => {
      stopSpeech();
    };
  }, []);

  // Real Screen Wake Lock during active, unpaused workouts
  useEffect(() => {
    if (!appSettings.keepScreenOn || phase !== 'active' || paused || !isWakeLockSupported()) {
      setWakeLockActive(false);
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
        setWakeLockActive(true);
        wl.addEventListener?.('release', () => {
          if (!cancelled) setWakeLockActive(false);
        });
      } catch {
        if (!cancelled) setWakeLockActive(false);
      }
    };
    void acquire();
    const onVis = () => {
      if (document.visibilityState === 'visible' && !cancelled) void acquire();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVis);
      if (sentinel) {
        void sentinel.release().catch(() => {});
      }
      setWakeLockActive(false);
    };
  }, [appSettings.keepScreenOn, phase, paused]);

  // Optional Time-mode work interval timer
  useEffect(() => {
    if (!setWorkRunning) return;
    if (setWorkRemaining <= 0) {
      setSetWorkRunning(false);
      return;
    }
    const id = window.setInterval(() => {
      setSetWorkRemaining((prev) => {
        if (prev <= 1) {
          setSetWorkRunning(false);
          triggerRestCompleteFeedback(soundEnabledRef.current);
          speakCoachingCue('Set complete. Nice work.', voiceOptsRef.current);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [setWorkRunning, setWorkRemaining]);

  const currentLogged = exercises[currentIdx];
  const currentPlanEx = day.exercises[currentIdx];
  const currentCatalog = getExerciseById(currentLogged.exerciseId);
  const currentMetric = inferExerciseMetric(currentLogged);
  const currentRestSeconds = resolveRestSeconds(currentPlanEx?.restSeconds, appSettings.restTimerSeconds);
  const activeSetIdx = currentLogged.sets.findIndex((s) => !s.completed);

  const exerciseSummary = useMemo(
    () => summarizeWorkoutExercises(exercises),
    [exercises],
  );

  const nextScheduledDay = useMemo(() => {
    let foundCurrent = false;
    for (const w of plan.weeks) {
      for (const d of w.days) {
        if (foundCurrent && !d.completed) return d;
        if (w.weekNumber === weekNumber && d.id === day.id) foundCurrent = true;
      }
    }
    return null;
  }, [plan, weekNumber, day.id]);

  const completedSetsTotal = exerciseSummary.completedSets;
  const totalSetsTarget = exerciseSummary.totalSets;
  const remainingSetsTotal = Math.max(0, totalSetsTarget - completedSetsTotal);

  const exCompletedCount = currentLogged.sets.filter((s) => s.completed).length;
  const exRemainingCount = Math.max(0, currentLogged.sets.length - exCompletedCount);
  const allSetsDone = completedSetsTotal === totalSetsTarget && totalSetsTarget > 0;
  const isLastExercise = currentIdx === exercises.length - 1;

  const sessionRepBest = useMemo(
    () => computeWorkoutBestByMetric(exercises, 'reps'),
    [exercises],
  );
  const sessionTimeBest = useMemo(
    () => computeWorkoutBestByMetric(exercises, 'time'),
    [exercises],
  );
  const sessionDistanceBest = useMemo(
    () => computeWorkoutBestByMetric(exercises, 'distance'),
    [exercises],
  );

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    setWorkoutSoundEnabled(next);
    updateAppSettings({ soundEnabled: next });
    if (next) unlockWorkoutAudio();
  };

  const beginActiveSession = useCallback(() => {
    const now = Date.now();
    setPrepRemaining(0);
    setStarted(true);
    setPaused(false);
    setPhase('active');
    setAccumulatedSec(elapsedRef.current);
    accumulatedRef.current = elapsedRef.current;
    setRunStartedAt(now);
    runStartedAtRef.current = now;
    setFinishGuard(null);
    playPrepTick(true, soundEnabledRef.current);
    const firstExName = getExerciseById(day.exercises[0]?.exerciseId || '')?.name || day.title;
    speakCoachingCue(`Starting workout. First up: ${firstExName}.`, voiceOptsRef.current);
  }, [day.exercises, day.title]);

  const handleStartWorkout = () => {
    unlockWorkoutAudio();
    if (appSettings.prepTimerSeconds > 0 && phase === 'ready') {
      setPrepRemaining(appSettings.prepTimerSeconds);
      speakCoachingCue(
        `Get ready. Starting in ${appSettings.prepTimerSeconds} seconds.`,
        voiceOptsRef.current,
      );
      return;
    }
    beginActiveSession();
  };

  // Preparation countdown effect before workout begins
  useEffect(() => {
    if (phase !== 'ready' || prepRemaining <= 0) return;
    const id = window.setTimeout(() => {
      const next = prepRemaining - 1;
      if (next <= 0) {
        beginActiveSession();
      } else {
        if (next <= 3) {
          playPrepTick(false, soundEnabledRef.current);
          speakCoachingCue(String(next), voiceOptsRef.current);
        }
        setPrepRemaining(next);
      }
    }, 1000);
    return () => window.clearTimeout(id);
  }, [phase, prepRemaining, beginActiveSession]);

  const startRest = (seconds: number, label = 'Rest between sets') => {
    const cleanSec = Math.min(300, Math.max(15, Math.round(seconds)));
    setRestCompletedMessage(null);
    setRestLabel(label);
    if (paused) {
      setRestEndAt(null);
      setRestRemainingPaused(cleanSec);
      setRestRemaining(cleanSec);
    } else {
      setRestRemainingPaused(0);
      setRestEndAt(Date.now() + cleanSec * 1000);
      setRestRemaining(cleanSec);
    }
  };

  const addRest = (extraSeconds: number) => {
    setRestCompletedMessage(null);
    if (paused) {
      setRestRemainingPaused((prev) => Math.min(600, prev + extraSeconds));
      return;
    }
    setRestEndAt((prev) =>
      Math.min(
        Date.now() + 600_000,
        (prev && prev > Date.now() ? prev : Date.now()) + extraSeconds * 1000,
      ),
    );
  };

  const skipRest = () => {
    setRestEndAt(null);
    setRestRemainingPaused(0);
    setRestRemaining(0);
    setRestCompletedMessage(null);
  };

  const togglePause = () => {
    if (!started || phase !== 'active') return;
    if (!paused) {
      // Freeze BOTH elapsed timer and active rest countdown atomically
      const frozenElapsed = computeLiveElapsed();
      setAccumulatedSec(frozenElapsed);
      accumulatedRef.current = frozenElapsed;
      setElapsedSec(frozenElapsed);
      setRunStartedAt(null);
      runStartedAtRef.current = null;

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
      // Resume BOTH elapsed timer and frozen rest countdown atomically
      const now = Date.now();
      setRunStartedAt(now);
      runStartedAtRef.current = now;
      if (restPausedRef.current > 0) {
        const nextEnd = now + restPausedRef.current * 1000;
        setRestEndAt(nextEnd);
        restEndAtRef.current = nextEnd;
        setRestRemaining(restPausedRef.current);
        setRestRemainingPaused(0);
        restPausedRef.current = 0;
      }
      setPaused(false);
    }
  };

  const getSetErrorKey = (exIndex: number, setIndex: number) => `${exIndex}:${setIndex}`;

  const updateActualReps = (exIndex: number, setIndex: number, val: string) => {
    const cleaned = val.slice(0, 12);
    const errKey = getSetErrorKey(exIndex, setIndex);
    setSetErrors((prev) => {
      if (!prev[errKey]) return prev;
      const copy = { ...prev };
      delete copy[errKey];
      return copy;
    });
    setExercises((prev) =>
      prev.map((ex, ei) => {
        if (ei !== exIndex) return ex;
        const metric = inferExerciseMetric(ex);
        const strict = parseStrictActualValue(cleaned);
        const sets = ex.sets.map((s, si) =>
          si === setIndex
            ? {
                ...s,
                actualReps: cleaned,
                actualValue: strict ?? undefined,
                unit: metric.unit || s.unit,
              }
            : s,
        );
        return { ...ex, sets };
      }),
    );
  };

  const validateAndCompleteSet = (exIndex: number, setIndex: number) => {
    // Guard against accidental rapid double-taps
    const now = Date.now();
    if (now - setActionLockRef.current < 260) return;
    setActionLockRef.current = now;

    const targetEx = exercises[exIndex];
    const targetSet = targetEx.sets[setIndex];
    if (!targetSet) return;

    const errKey = getSetErrorKey(exIndex, setIndex);

    // If already completed, allow toggling back to incomplete for correction
    if (targetSet.completed) {
      setExercises((prev) =>
        prev.map((ex, ei) =>
          ei === exIndex
            ? {
                ...ex,
                sets: ex.sets.map((s, si) =>
                  si === setIndex ? { ...s, completed: false } : s,
                ),
              }
            : ex,
        ),
      );
      return;
    }

    const metric = inferExerciseMetric(targetEx);
    const check = validateSetValueInput(targetSet.actualReps, metric.metricType, metric.unit);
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

    setExercises((prev) =>
      prev.map((ex, ei) =>
        ei === exIndex
          ? {
              ...ex,
              metricType: metric.metricType,
              unit: metric.unit,
              skipped: false, // Completing a set naturally clears any skipped mark
              sets: updatedExSets,
            }
          : ex,
      ),
    );
    setFinishGuard(null);

    const exRest = resolveRestSeconds(day.exercises[exIndex]?.restSeconds, restOverrideRef.current);
    const exNowFinished = updatedExSets.every((s) => s.completed);
    const hasNextExercise = exIndex < exercises.length - 1;

    if (!exNowFinished) {
      startRest(exRest, 'Rest between sets');
      speakCoachingCue(`Rest for ${exRest} seconds.`, voiceOptsRef.current);
    } else if (hasNextExercise) {
      const between = getBetweenExerciseRest(exRest);
      startRest(between, 'Rest before next exercise');
      const nextName = exercises[exIndex + 1]?.name || 'next exercise';
      speakCoachingCue(`Rest ${between} seconds. Next up: ${nextName}.`, voiceOptsRef.current);
    } else {
      skipRest();
      speakCoachingCue('All exercises complete. Great session.', voiceOptsRef.current);
    }
  };

  const handleToggleSkipExercise = (exIndex: number) => {
    const target = exercises[exIndex];
    const hasDoneSets = target.sets.some((s) => s.completed);
    if (hasDoneSets) return;

    const willSkip = !target.skipped;
    setExercises((prev) =>
      prev.map((ex, ei) => (ei === exIndex ? { ...ex, skipped: willSkip } : ex)),
    );
    setFinishGuard(null);

    if (willSkip) {
      skipRest();
      if (exIndex < exercises.length - 1) {
        setCurrentIdx(exIndex + 1);
        setShowMoreGuidance(false);
      }
    }
  };

  const goToExercise = (idx: number) => {
    const clamped = Math.min(Math.max(0, idx), exercises.length - 1);
    setCurrentIdx(clamped);
    setShowMoreGuidance(false);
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
    // Freeze clock while entering check-in
    const frozen = computeLiveElapsed();
    setAccumulatedSec(frozen);
    accumulatedRef.current = frozen;
    setElapsedSec(frozen);
    setRunStartedAt(null);
    runStartedAtRef.current = null;
    skipRest();
    setCompletedAsPlanned(true);
    setFinishGuard(null);
    setPhase('feedback');
  };

  const handleProceedPartialToFeedback = () => {
    const frozen = computeLiveElapsed();
    setAccumulatedSec(frozen);
    accumulatedRef.current = frozen;
    setElapsedSec(frozen);
    setRunStartedAt(null);
    runStartedAtRef.current = null;
    skipRest();
    setCompletedAsPlanned(false);
    setFinishGuard(null);
    setPhase('feedback');
  };

  const handleDiscardAndExit = () => {
    completedRef.current = true;
    setActiveDraft(null);
    onExit();
  };

  const handleFinishSession = async () => {
    if (submitting || completedRef.current) return;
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
    const isFullBody = plan.goalTitle === 'Full Body Workout';
    const programKey: AssessmentProgramKey = isFullBody
      ? 'full_body'
      : plan.goalId === 'knee_alignment'
        ? 'knee_support'
        : plan.goalId === 'carrying_angle'
          ? 'carrying_angle'
          : plan.goalId === 'flat_feet'
            ? 'flat_feet'
            : plan.goalId === 'pullups'
              ? 'pullups'
              : 'pushups';

    const prescribedRestByExerciseId: Record<string, number> = {};
    for (const pe of day.exercises) {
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
      painNotes: painNotes.trim(),
      completionStatus,
      programDay: resolvedProgramDay,
      // Always record honest origin; cloud sync status is derived independently from the sync queue
      recordSource: 'local',
      completedAt: nowIso,
    };

    const goalPriorWorkouts = workouts.filter((w) => {
      if (w.planId === plan.id) return true;
      if (isFullBody) return false;
      return w.goalId === plan.goalId;
    });
    const reassessmentHistory = extractReassessmentHistory(assessments, programKey);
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
            fullBody: isFullBody,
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
      const log: WorkoutLog = {
        id: sanitizeDocId(`log-${attemptIdRef.current}`),
        goalId: plan.goalId,
        planId: plan.id,
        weekNumber,
        dayId: day.id,
        dayTitle: day.title,
        durationSeconds: finalDuration,
        exercises: finalizedExercises,
        feedback,
        adaptation,
        // Strictly reps only — never mixes timed holds or distance!
        bestNumericRep: computeWorkoutBestRepsOnly(finalizedExercises),
        createdAt: nowIso,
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
        typeof recordedTestReps === 'number'
          ? { recordedTestMaxReps: recordedTestReps }
          : undefined,
      );
      if (typeof recordedTestReps === 'number') {
        setSavedTestMaxReps(recordedTestReps);
      }
      setSavedLogId(log.id);
      setSavedWasFullCompletion(fullCompletion);
      setAdaptationDecision('pending');
      setAdaptationResult(adaptation);
      setPhase('summary');
    } catch (err) {
      completedRef.current = false;
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not save your workout right now. Your progress is still safe on this device.';
      setAdaptError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  // Defensive lock screen if somehow mounted on a locked future day
  if (!accessCheck.allowed && phase !== 'summary') {
    return (
      <div className="max-w-xl mx-auto py-8 space-y-4 kinetic-screen-enter">
        <div
          data-testid="workout-locked-guard"
          className="rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] p-6 text-center space-y-3"
        >
          <AlertCircle className="w-10 h-10 text-amber-500 mx-auto" aria-hidden="true" />
          <p className="text-xs font-medium text-[var(--kc-ink-muted)] tabular-nums">
            Day {resolvedProgramDay} · Week {weekNumber}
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
            className="mt-2 min-h-[44px] px-5 rounded-xl bg-[var(--kc-accent)] hover:bg-[var(--kc-accent-hover)] text-[var(--kc-accent-on)] text-sm font-semibold inline-flex items-center gap-2 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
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
      <div className="max-w-xl mx-auto py-4 sm:py-6 space-y-4 kinetic-screen-enter">
        <div
          className={`rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] border-t-[3px] p-5 sm:p-6 text-center space-y-2.5 ${
            savedWasFullCompletion
              ? 'border-t-[var(--kc-accent)]'
              : 'border-t-amber-500'
          }`}
        >
          <CheckCircle2
            className={`w-12 h-12 mx-auto ${
              savedWasFullCompletion ? 'text-[var(--kc-accent)]' : 'text-amber-500'
            }`}
            aria-hidden="true"
          />
          <p className="text-xs font-semibold text-[var(--kc-accent-text)] tabular-nums">
            Day {resolvedProgramDay} · Week {weekNumber}
          </p>
          <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-[var(--kc-ink)]">
            {savedWasFullCompletion ? 'Workout Complete' : 'Partial Session Saved'}
          </h1>
          <div className="pt-1 flex items-center justify-center gap-4 text-xs sm:text-sm font-mono text-[var(--kc-ink)] tabular-nums">
            <span>{formatClock(elapsedSec)}</span>
            <span aria-hidden="true" className="text-[var(--kc-border-strong)]">|</span>
            <span>{completedSetsTotal}/{totalSetsTarget} sets</span>
          </div>
          <p className="text-xs text-[var(--kc-ink-muted)]">{day.title}</p>
          {!savedWasFullCompletion && (
            <p className="text-xs font-medium text-amber-700 dark:text-amber-300 leading-relaxed pt-1">
              Your logged sets were saved honestly. This day stays open and the next workout remains locked until all planned sets are completed.
            </p>
          )}
          <p className="pt-1 text-xs text-[var(--kc-ink-muted)]">
            {summarySyncState === 'guest'
              ? 'Saved on this device (Guest Mode).'
              : summarySyncState === 'pending'
                ? 'Saved on this device · Pending cloud sync.'
                : summarySyncState === 'error'
                  ? 'Saved on this device · Cloud sync needs retry.'
                  : 'Saved on this device · Synced to cloud.'}
          </p>
        </div>

        {/* Recorded Performance Breakdown (reps vs time vs distance kept strictly separate) */}
        {(sessionRepBest || sessionTimeBest || sessionDistanceBest) && (
          <section className="rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] p-4 sm:p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[var(--kc-ink)]">Session Highlights</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {sessionRepBest && (
                <div className="rounded-xl bg-[var(--kc-surface-muted)] px-3.5 py-2.5">
                  <p className="text-[11px] font-medium text-[var(--kc-ink-muted)]">
                    Best Rep Set
                  </p>
                  <p className="mt-0.5 text-sm font-semibold text-[var(--kc-ink)] tabular-nums">
                    {formatMetricValue(sessionRepBest.value, 'reps', sessionRepBest.unit)} ·{' '}
                    <span className="font-normal text-[var(--kc-ink-muted)]">
                      {sessionRepBest.exerciseName}
                    </span>
                  </p>
                </div>
              )}
              {sessionTimeBest && (
                <div className="rounded-xl bg-[var(--kc-surface-muted)] px-3.5 py-2.5">
                  <p className="text-[11px] font-medium text-[var(--kc-ink-muted)]">
                    Longest Timed Hold
                  </p>
                  <p className="mt-0.5 text-sm font-semibold text-[var(--kc-ink)] tabular-nums">
                    {formatMetricValue(sessionTimeBest.value, 'time', sessionTimeBest.unit)} ·{' '}
                    <span className="font-normal text-[var(--kc-ink-muted)]">
                      {sessionTimeBest.exerciseName}
                    </span>
                  </p>
                </div>
              )}
              {sessionDistanceBest && (
                <div className="rounded-xl bg-[var(--kc-surface-muted)] px-3.5 py-2.5">
                  <p className="text-[11px] font-medium text-[var(--kc-ink-muted)]">
                    Best Distance Set
                  </p>
                  <p className="mt-0.5 text-sm font-semibold text-[var(--kc-ink)] tabular-nums">
                    {formatMetricValue(
                      sessionDistanceBest.value,
                      'distance',
                      sessionDistanceBest.unit,
                    )}{' '}
                    ·{' '}
                    <span className="font-normal text-[var(--kc-ink-muted)]">
                      {sessionDistanceBest.exerciseName}
                    </span>
                  </p>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Honest Exercise Status Breakdown */}
        <section className="rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] p-4 sm:p-5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--kc-ink)]">Exercise Summary</h2>
            <p className="text-xs text-[var(--kc-ink-muted)] tabular-nums">
              {exerciseSummary.completedExercises.length} done
              {exerciseSummary.partialExercises.length > 0
                ? ` · ${exerciseSummary.partialExercises.length} partial`
                : ''}
              {exerciseSummary.skippedExercises.length > 0
                ? ` · ${exerciseSummary.skippedExercises.length} skipped`
                : ''}
              {exerciseSummary.unfinishedExercises.length > 0
                ? ` · ${exerciseSummary.unfinishedExercises.length} unfinished`
                : ''}
            </p>
          </div>
          <div className="divide-y divide-[var(--kc-border)]">
            {exercises.map((ex, idx) => {
              const done = ex.sets.filter((s) => s.completed).length;
              const isFull = done === ex.sets.length && ex.sets.length > 0;
              const isSkipped = Boolean(ex.skipped) && done === 0;
              const statusLabel = isFull
                ? 'Completed'
                : isSkipped
                  ? 'Skipped'
                  : done > 0
                    ? `Partial (${done}/${ex.sets.length})`
                    : 'Not completed';
              return (
                <div
                  key={`${ex.exerciseId}-${idx}`}
                  className="py-2 flex items-center justify-between gap-3 text-xs sm:text-sm"
                >
                  <span className="font-medium text-[var(--kc-ink)] truncate">{ex.name}</span>
                  <span
                    className={`shrink-0 font-medium tabular-nums ${
                      isFull
                        ? 'text-[var(--kc-accent-text)]'
                        : isSkipped
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-[var(--kc-ink-muted)]'
                    }`}
                  >
                    {statusLabel}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[var(--kc-accent-text)]">
              {adaptationResult.recommendedChanges.length > 0 && nextScheduledDay
                ? 'Suggested adjustment (not applied yet)'
                : 'Next-session guidance'}
            </p>
            <span className="text-[11px] text-[var(--kc-ink-muted)]">
              {adaptationResult.source === 'ai' ? 'AI Coach' : 'Local safety engine'}
            </span>
          </div>
          <h2 className="text-base sm:text-lg font-semibold text-[var(--kc-ink)]">
            {adaptationResult.headline}
          </h2>
          <p className="text-sm text-[var(--kc-ink-muted)] leading-relaxed">
            {adaptationResult.explanation}
          </p>
          <p className="pt-2.5 border-t border-[var(--kc-border)] text-xs text-[var(--kc-ink-muted)] leading-relaxed">
            {adaptationResult.nextSessionGuidance}
          </p>

          {adaptationResult.recommendedChanges.length > 0 && nextScheduledDay && (
            <div className="pt-2.5 border-t border-[var(--kc-border)] space-y-2.5">
              <p className="text-xs font-semibold text-[var(--kc-ink)]">
                Proposed changes for {nextScheduledDay.title}
              </p>
              <ul className="space-y-1.5 text-xs text-[var(--kc-ink-muted)]">
                {adaptationResult.recommendedChanges.map((change) => {
                  const baseEx = nextScheduledDay.exercises.find(
                    (e) => e.exerciseId === change.exerciseId,
                  );
                  const name = getExerciseById(change.exerciseId)?.name || change.exerciseId;
                  return (
                    <li
                      key={change.exerciseId}
                      className="rounded-lg bg-[var(--kc-surface-muted)] px-3 py-2 flex flex-col gap-0.5"
                    >
                      <span className="font-medium text-[var(--kc-ink)]">{name}</span>
                      <span className="tabular-nums">
                        {baseEx ? `${baseEx.sets} → ${change.newSets} sets` : `${change.newSets} sets`}
                        {' · '}
                        {change.newReps}
                        {' · '}
                        {change.newRestSeconds}s rest
                      </span>
                      <span className="text-[11px]">{change.reason}</span>
                    </li>
                  );
                })}
              </ul>

              {adaptationDecision === 'pending' ? (
                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <button
                    type="button"
                    disabled={decisionBusy}
                    onClick={async () => {
                      setDecisionBusy(true);
                      const targetWeek = plan.weeks.find((w) =>
                        w.days.some((d) => d.id === nextScheduledDay.id),
                      )?.weekNumber;
                      if (targetWeek) {
                        const ok = await acceptPendingAdaptation(
                          plan.id,
                          targetWeek,
                          nextScheduledDay.id,
                        );
                        if (ok) setAdaptationDecision('accepted');
                      }
                      setDecisionBusy(false);
                    }}
                    className="flex-1 min-h-[44px] px-4 rounded-xl bg-[var(--kc-accent)] hover:bg-[var(--kc-accent-hover)] text-[var(--kc-accent-on)] text-xs font-semibold transition-colors disabled:opacity-60"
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
                      if (targetWeek) {
                        const ok = await declinePendingAdaptation(
                          plan.id,
                          targetWeek,
                          nextScheduledDay.id,
                        );
                        if (ok) setAdaptationDecision('declined');
                      }
                      setDecisionBusy(false);
                    }}
                    className="flex-1 min-h-[44px] px-4 rounded-xl bg-[var(--kc-surface-muted)] border border-[var(--kc-border-strong)] text-[var(--kc-ink)] text-xs font-semibold hover:bg-[var(--kc-border)] transition-colors disabled:opacity-60"
                  >
                    Keep original plan
                  </button>
                </div>
              ) : (
                <p className="text-xs font-medium text-[var(--kc-accent-text)]">
                  {adaptationDecision === 'accepted'
                    ? `Applied to ${nextScheduledDay.title}. Completed logs remain unchanged.`
                    : `Kept original schedule for ${nextScheduledDay.title}.`}
                </p>
              )}
              {adaptationDecision === 'pending' && (
                <p className="text-[11px] text-[var(--kc-ink-muted)]">
                  You can also review and decide later on the Progress screen.
                </p>
              )}
            </div>
          )}

          {adaptationResult.seekProfessionalAdvice && (
            <p className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3 text-xs text-amber-900 dark:text-amber-200">
              Because discomfort or pain was reported, consider consulting a qualified physiotherapist or physician before increasing workload.
            </p>
          )}
        </section>

        {/* Sunday Max Test Result Comparison & Next Week Generation */}
        {isSundayPushupTest && savedTestMaxReps !== null && (() => {
          const deltaVsPrev = savedTestMaxReps - previousTestBaseline;
          const deltaVsInitial = savedTestMaxReps - initialPushupMax;
          const nextWeekNum = weekNumber + 1;
          const hasNextWeek = livePlan.weeks.some((w) => w.weekNumber === nextWeekNum);
          const isFinalWeek =
            weekNumber >= (isPullupOnlyPlan ? PULLUP_TOTAL_WEEKS : PUSHUP_TOTAL_WEEKS);
          const finalSummary = isFinalWeek
            ? isPullupOnlyPlan
              ? getPullupFinalSummary(livePlan)
              : getPushupFinalSummary(livePlan)
            : null;

          const handleGenerateNextWeek = async () => {
            if (genNextWeekBusy || isFinalWeek || hasNextWeek) return;
            setGenNextWeekBusy(true);
            setGenNextWeekError(null);
            try {
              const targetWeekNum = nextWeekNum as 2 | 3 | 4;
              const prevSummary = isPullupOnlyPlan
                ? summarizePreviousPullupWeekForAI(
                    livePlan,
                    workouts,
                    weekNumber,
                    savedTestMaxReps,
                    previousTestBaseline,
                  )
                : summarizePreviousWeekForAI(
                    livePlan,
                    workouts,
                    weekNumber,
                    savedTestMaxReps,
                    previousTestBaseline,
                  );
              const w1Week = livePlan.weeks.find((w) => w.weekNumber === 1);
              const w1Meta = isPullupOnlyPlan
                ? w1Week?.adaptivePullup
                : w1Week?.adaptivePushup;
              const minutesPerDay = w1Meta?.minutesPerDay || 20;
              let nextWeek;
              let genSource: 'ai' | 'local_engine' = 'local_engine';

              const resolvedStartDate =
                livePlan.startDate || livePlan.createdAt.slice(0, 10) || new Date().toISOString().slice(0, 10);
              const buildLocalFallback = () =>
                isPullupOnlyPlan
                  ? buildPullupWeekLocal({
                      weekNumber: targetWeekNum,
                      startDate: resolvedStartDate,
                      initialMaxReps: initialPushupMax,
                      previousMaxReps: previousTestBaseline,
                      latestTestMaxReps: savedTestMaxReps,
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
                    })
                  : buildPushupWeekLocal({
                      weekNumber: targetWeekNum,
                      startDate: resolvedStartDate,
                      initialMaxReps: initialPushupMax,
                      previousMaxReps: previousTestBaseline,
                      latestTestMaxReps: savedTestMaxReps,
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

              const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
              if (!isOffline) {
                try {
                  const aiRes = isPullupOnlyPlan
                    ? await requestPullupWeekAI({
                        weekNumber: targetWeekNum,
                        startDate: resolvedStartDate,
                        initialMaxReps: initialPushupMax,
                        previousMaxReps: previousTestBaseline,
                        latestTestMaxReps: savedTestMaxReps,
                        testSkipped: false,
                        targetReps: originalPushupTarget,
                        minutesPerDay,
                        profile,
                        previousWeekSummary: prevSummary,
                      })
                    : await requestPushupWeekAI({
                        weekNumber: targetWeekNum,
                        startDate: resolvedStartDate,
                        initialMaxReps: initialPushupMax,
                        previousMaxReps: previousTestBaseline,
                        latestTestMaxReps: savedTestMaxReps,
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

              const mergedWeeks = [...livePlan.weeks.filter((w) => w.weekNumber !== targetWeekNum), nextWeek]
                .sort((a, b) => a.weekNumber - b.weekNumber);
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

          return (
            <section
              data-testid="sunday-test-summary-card"
              className="rounded-2xl bg-gradient-to-br from-[#101B3D] to-[#087F73] text-white p-5 space-y-4 shadow-md"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#FFB39F]">
                    Week {weekNumber} Max Test Saved
                  </p>
                  <h2 className="font-display text-2xl font-extrabold tabular-nums mt-0.5">
                    {savedTestMaxReps} Strict {isPullupOnlyPlan ? 'Pull-ups' : 'Push-ups'}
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
                    {deltaVsPrev > 0 ? `+${deltaVsPrev}` : deltaVsPrev === 0 ? '0' : `${deltaVsPrev}`}
                  </p>
                </div>
                <div className="rounded-xl bg-white/10 p-2.5">
                  <p className="text-[10px] uppercase tracking-wider text-white/75">Goal Target</p>
                  <p className="font-mono text-lg font-bold tabular-nums">{originalPushupTarget}</p>
                </div>
              </div>

              <p className="text-xs text-white/85 leading-relaxed">
                Compared with your starting baseline of <strong className="text-white">{initialPushupMax}</strong> reps ({deltaVsInitial >= 0 ? `+${deltaVsInitial}` : `${deltaVsInitial}`} reps). Your original target of <strong className="text-white">{originalPushupTarget} strict {isPullupOnlyPlan ? 'pull-ups' : 'push-ups'}</strong> stays unchanged.
              </p>

              {isFinalWeek && finalSummary ? (
                <div className="rounded-xl bg-white/10 border border-white/15 p-3.5 space-y-1.5 text-xs">
                  <p className="font-bold text-[#FFB39F] uppercase tracking-wider text-[10px]">
                    30-Day Programme Summary
                  </p>
                  <p>
                    Start: <strong>{finalSummary.initialMaxReps}</strong> · Final achieved:{' '}
                    <strong>{finalSummary.finalAchievedMaxReps ?? savedTestMaxReps}</strong> · Original target:{' '}
                    <strong>{finalSummary.originalTargetReps}</strong> · Improvement:{' '}
                    <strong>
                      {deltaVsInitial >= 0 ? `+${deltaVsInitial}` : `${deltaVsInitial}`} reps
                    </strong>
                  </p>
                </div>
              ) : generatedNextWeekInfo ? (
                <div
                  data-testid="next-week-generated-banner"
                  className="rounded-xl bg-white/15 border border-white/20 p-3.5 text-xs space-y-1"
                >
                  <p className="font-bold text-white flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-[#FFB39F]" aria-hidden="true" />
                    Week {generatedNextWeekInfo.weekNumber} Plan Ready!
                  </p>
                  <p className="text-white/85">
                    Built using your real Week {weekNumber} logs and {savedTestMaxReps}-rep test ({generatedNextWeekInfo.source === 'ai' ? 'AI Coach' : 'Local coaching engine — offline fallback'}).
                  </p>
                </div>
              ) : hasNextWeek ? (
                <p className="text-xs font-medium text-[#7EE8DA]">
                  Week {nextWeekNum} is already unlocked in your 30-day calendar.
                </p>
              ) : (
                <div className="space-y-2">
                  {genNextWeekError && (
                    <p className="text-xs text-[#FFD1C7]">{genNextWeekError}</p>
                  )}
                  <button
                    type="button"
                    data-testid="generate-next-week-btn"
                    disabled={genNextWeekBusy}
                    onClick={handleGenerateNextWeek}
                    className="w-full min-h-[48px] rounded-xl bg-white text-[#101B3D] text-sm font-bold inline-flex items-center justify-center gap-2 hover:bg-white/95 transition-colors disabled:opacity-60"
                  >
                    {genNextWeekBusy ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        <span>Building Week {nextWeekNum}…</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4 text-[#087F73]" aria-hidden="true" />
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
          className="w-full min-h-[48px] rounded-xl bg-[var(--kc-accent)] hover:bg-[var(--kc-accent-hover)] text-[var(--kc-accent-on)] text-sm font-semibold transition-colors"
        >
          Back to Programme
        </button>
      </div>
    );
  }

  // ==================== READY PHASE ====================
  if (phase === 'ready') {
    const firstEx = day.exercises[0];
    const firstCatalog = firstEx ? getExerciseById(firstEx.exerciseId) : undefined;
    const firstRest = resolveRestSeconds(firstEx?.restSeconds, appSettings.restTimerSeconds);
    const isPushupPlan =
      plan.goalId === 'pushups' && !/full\s*body/i.test(plan.goalTitle);
    const isRecoverySession = day.sessionType === 'recovery';
    return (
      <div className="max-w-xl mx-auto py-2 sm:py-4 space-y-4 kinetic-screen-enter pb-8">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1 min-h-[44px] px-2 -ml-2 rounded-lg text-sm font-medium text-[var(--kc-ink-muted)] hover:text-[var(--kc-ink)] shrink-0"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back</span>
          </button>

          <p
            data-testid="workout-timer"
            className="font-mono text-sm font-semibold text-[var(--kc-ink-muted)] tabular-nums"
          >
            00:00 · Ready
          </p>

          <button
            type="button"
            onClick={handleToggleSound}
            aria-pressed={soundEnabled}
            aria-label={soundEnabled ? 'Mute rest timer sound' : 'Enable rest timer sound'}
            className="min-h-[44px] min-w-[44px] rounded-xl border border-[var(--kc-border)] bg-[var(--kc-surface)] text-[var(--kc-ink-muted)] hover:text-[var(--kc-ink)] inline-flex items-center justify-center shrink-0"
          >
            {soundEnabled ? (
              <Volume2 className="w-4 h-4" aria-hidden="true" />
            ) : (
              <VolumeX className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>

        <div className="space-y-4">
          {firstEx && (
            <div className="max-w-lg mx-auto">
              <ExerciseDemoPlayer
                visualKey={firstCatalog?.visualKey || (isPullupOnlyPlan ? 'img_pullup' : 'img_pushup')}
                exerciseId={firstEx.exerciseId}
                alt={firstCatalog?.name || firstEx.exerciseId}
                aspectClass="aspect-[4/3] sm:aspect-[16/10]"
                paused={false}
                fallbackText={firstEx.tempoNote}
              />
            </div>
          )}

          <div className="space-y-4 px-0.5">
            {isSundayPushupTest ? (
              <div
                data-testid="sunday-test-ready-card"
                className="rounded-2xl bg-gradient-to-br from-[#101B3D] via-[#132C4E] to-[#087F73] text-white p-4 sm:p-5 space-y-3 shadow-md"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1">
                    <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#FFB39F] tabular-nums">
                      Day {resolvedProgramDay} · Week {weekNumber} · Sunday Max Test
                    </p>
                    <h1 className="font-display text-2xl font-extrabold tracking-tight text-white">
                      {day.title}
                    </h1>
                  </div>
                  <Trophy className="w-6 h-6 text-[#FFB39F] shrink-0 mt-1" aria-hidden="true" />
                </div>
                <div className="grid grid-cols-2 gap-2 text-center">
                  <div className="rounded-xl bg-white/10 px-3 py-2">
                    <p className="text-[10px] uppercase tracking-wider text-white/75">
                      Previous Max
                    </p>
                    <p className="font-mono text-xl font-extrabold tabular-nums">
                      {previousTestBaseline}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white/10 px-3 py-2">
                    <p className="text-[10px] uppercase tracking-wider text-white/75">
                      30-Day Target
                    </p>
                    <p className="font-mono text-xl font-extrabold tabular-nums flex items-center justify-center gap-1">
                      <Target className="w-4 h-4 text-[#7EE8DA]" aria-hidden="true" />
                      {originalPushupTarget}
                    </p>
                  </div>
                </div>
                <p className="text-xs text-white/85 leading-relaxed">
                  Complete the short warm-up, then perform <strong>ONE single maximum strict set</strong>. Count only full-range, clean reps — stop immediately if form breaks or pain appears.
                </p>
              </div>
            ) : isPushupPlan ? (
              <div className="rounded-2xl bg-gradient-to-br from-[#101B3D] to-[#087F73] text-white p-4 space-y-1.5 shadow-sm">
                <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#FFB39F] tabular-nums">
                  Day {resolvedProgramDay} / Week {weekNumber} · {exercises.length} exercises · ~{day.estimatedMinutes} min
                </p>
                <h1 className="font-display text-2xl font-extrabold tracking-tight text-white">
                  {day.title}
                </h1>
                {firstEx && (
                  <p className="text-xs text-white/85 tabular-nums">
                    First up: <strong className="text-white">{firstCatalog?.name || firstEx.exerciseId}</strong> — {firstEx.sets} × {firstEx.reps} · Rest {firstRest}s
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-1">
                <p className="text-xs font-semibold text-[var(--kc-accent-text)] tabular-nums">
                  Day {resolvedProgramDay} · Week {weekNumber} · {exercises.length}{' '}
                  {exercises.length === 1 ? 'exercise' : 'exercises'} · ~{day.estimatedMinutes} min
                </p>
                <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-[var(--kc-ink)]">
                  {day.title}
                </h1>
                {firstEx && (
                  <p className="text-sm text-[var(--kc-ink-muted)] tabular-nums">
                    First up: <strong className="text-[var(--kc-ink)]">{firstCatalog?.name || firstEx.exerciseId}</strong> — {firstEx.sets} × {firstEx.reps} · Rest {firstRest}s
                  </p>
                )}
              </div>
            )}

            {firstCatalog && firstCatalog.instructions.length > 0 && (
              <div className="border-l-2 border-[var(--kc-accent-stroke)] pl-3.5 py-0.5 space-y-1">
                <p className="text-xs font-semibold text-[var(--kc-ink)]">Quick cue</p>
                <ol className="list-decimal list-inside space-y-0.5 text-xs text-[var(--kc-ink-muted)] leading-relaxed">
                  {firstCatalog.instructions.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </div>
            )}

            {prepRemaining > 0 ? (
              <div
                role="timer"
                aria-live="assertive"
                data-testid="prep-countdown"
                className="rounded-2xl bg-gradient-to-br from-[#101B3D] to-[#087F73] text-white p-5 flex items-center justify-between gap-4 shadow-lg"
              >
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#FFB39F]">
                    Get Ready
                  </p>
                  <p className="font-mono text-4xl font-extrabold tabular-nums leading-tight">
                    {prepRemaining}s
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPrepRemaining(0)}
                    className="min-h-[42px] px-3.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={beginActiveSession}
                    className="min-h-[42px] px-4 rounded-xl bg-white text-[#101B3D] text-xs font-bold"
                  >
                    Start Now
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                data-testid="start-workout-btn"
                onClick={handleStartWorkout}
                className="w-full min-h-[52px] rounded-xl bg-[var(--kc-accent)] hover:bg-[var(--kc-accent-hover)] text-[var(--kc-accent-on)] text-base font-semibold inline-flex items-center justify-center gap-2 transition-colors shadow-sm"
              >
                <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                <span>
                  Start Workout
                  {appSettings.prepTimerSeconds > 0 ? ` (${appSettings.prepTimerSeconds}s prep)` : ''}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Clean hairline Session Lineup (grouped into Warm-up / Main Workout / Recovery for Push-ups) */}
        <section className="pt-4 border-t border-[var(--kc-border)] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-[var(--kc-ink)]">Session Lineup</h2>
            <span className="text-xs text-[var(--kc-ink-muted)] tabular-nums">
              {totalSetsTarget} total sets
            </span>
          </div>
          {isPushupPlan ? (
            <div className="space-y-2.5">
              {(() => {
                const indexed = exercises.map((ex, idx) => ({ ex, idx }));
                const isWarmupEx = (ex: (typeof exercises)[number], idx: number) => {
                  if (isSundayPushupTest) return idx < exercises.length - 1;
                  const plannedRest =
                    day.exercises.find((pe) => pe.exerciseId === ex.exerciseId)?.restSeconds ?? 30;
                  return isPushupWarmupDisplayItem(ex.exerciseId, ex.targetSets, plannedRest);
                };
                const warmups = isRecoverySession
                  ? indexed
                  : indexed.filter(({ ex, idx }) => isWarmupEx(ex, idx));
                const mains = isRecoverySession
                  ? []
                  : indexed.filter(({ ex, idx }) => !isWarmupEx(ex, idx));
                return (
                  <>
                    {isRecoverySession ? (
                      <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-800/60 bg-emerald-50/40 dark:bg-emerald-950/20 px-3 py-2 space-y-1">
                        <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-[#087F73] dark:text-[#5EEAD4]">
                          <HeartPulse className="w-3.5 h-3.5" aria-hidden="true" />
                          Recovery &amp; Mobility
                        </p>
                        <ol className="divide-y divide-emerald-200/50 dark:divide-emerald-800/40">
                          {warmups.map(({ ex, idx }) => {
                            const exRest = resolveRestSeconds(day.exercises[idx]?.restSeconds, appSettings.restTimerSeconds);
                            return (
                              <li key={`${ex.exerciseId}-${idx}`} className="py-2 flex items-center justify-between gap-3 text-xs sm:text-sm">
                                <span className="font-medium text-[var(--kc-ink)] truncate">{idx + 1}. {ex.name}</span>
                                <span className="text-[var(--kc-ink-muted)] tabular-nums shrink-0 font-mono text-xs">{ex.targetSets} × {ex.targetReps} · {exRest}s</span>
                              </li>
                            );
                          })}
                        </ol>
                      </div>
                    ) : (
                      <>
                        {warmups.length > 0 && (
                          <div className="rounded-xl border border-[#FF795B]/30 bg-[#FFF7F4] dark:bg-[#2A1D1B]/40 px-3 py-2 space-y-1">
                            <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-[#C84E32] dark:text-[#FFA28C]">
                              <Flame className="w-3.5 h-3.5" aria-hidden="true" />
                              Warm-up
                            </p>
                            <ol className="divide-y divide-[#FF795B]/15">
                              {warmups.map(({ ex, idx }) => {
                                const exRest = resolveRestSeconds(day.exercises[idx]?.restSeconds, appSettings.restTimerSeconds);
                                return (
                                  <li key={`${ex.exerciseId}-${idx}`} className="py-2 flex items-center justify-between gap-3 text-xs sm:text-sm">
                                    <span className="font-medium text-[var(--kc-ink)] truncate">{idx + 1}. {ex.name}</span>
                                    <span className="text-[var(--kc-ink-muted)] tabular-nums shrink-0 font-mono text-xs">{ex.targetSets} × {ex.targetReps} · {exRest}s</span>
                                  </li>
                                );
                              })}
                            </ol>
                          </div>
                        )}
                        {mains.length > 0 && (
                          <div className="rounded-xl border border-[#087F73]/30 bg-[#F2FBF9] dark:bg-[#0B2624]/45 px-3 py-2 space-y-1">
                            <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-[#087F73] dark:text-[#5EEAD4]">
                              {isSundayPushupTest ? (
                                <Trophy className="w-3.5 h-3.5 text-[#FF795B]" aria-hidden="true" />
                              ) : (
                                <Dumbbell className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                              {isSundayPushupTest ? 'Max Strict Test (1 Set Only)' : 'Main Workout'}
                            </p>
                            <ol className="divide-y divide-[#087F73]/15">
                              {mains.map(({ ex, idx }) => {
                                const exRest = resolveRestSeconds(day.exercises[idx]?.restSeconds, appSettings.restTimerSeconds);
                                return (
                                  <li key={`${ex.exerciseId}-${idx}`} className="py-2 flex items-center justify-between gap-3 text-xs sm:text-sm">
                                    <span className="font-medium text-[var(--kc-ink)] truncate">{idx + 1}. {ex.name}</span>
                                    <span className="text-[var(--kc-ink-muted)] tabular-nums shrink-0 font-mono text-xs">
                                      {isSundayPushupTest ? '1 × Max Strict' : `${ex.targetSets} × ${ex.targetReps} · ${exRest}s`}
                                    </span>
                                  </li>
                                );
                              })}
                            </ol>
                          </div>
                        )}
                      </>
                    )}
                  </>
                );
              })()}
            </div>
          ) : (
            <ol className="divide-y divide-[var(--kc-border)]">
              {exercises.map((ex, idx) => {
                const exRest = resolveRestSeconds(day.exercises[idx]?.restSeconds, appSettings.restTimerSeconds);
                return (
                  <li
                    key={`${ex.exerciseId}-${idx}`}
                    className="py-2.5 flex items-center justify-between gap-3 text-xs sm:text-sm"
                  >
                    <span className="font-medium text-[var(--kc-ink)] truncate">
                      {idx + 1}. {ex.name}
                    </span>
                    <span className="text-[var(--kc-ink-muted)] tabular-nums shrink-0 font-mono text-xs">
                      {ex.targetSets} × {ex.targetReps} · {exRest}s
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </div>
    );
  }

  // ==================== FEEDBACK CHECK-IN PHASE ====================
  if (phase === 'feedback') {
    return (
      <div className="max-w-xl mx-auto py-4 space-y-5 kinetic-screen-enter">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs text-[var(--kc-ink-muted)] tabular-nums">
              Day {resolvedProgramDay} · {formatClock(elapsedSec)} · {completedSetsTotal}/{totalSetsTarget} sets
            </p>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-[var(--kc-ink)]">
              Confirm Workout
            </h1>
          </div>
          <button
            type="button"
            onClick={() => {
              const now = Date.now();
              setRunStartedAt(paused ? null : now);
              runStartedAtRef.current = paused ? null : now;
              setPhase('active');
            }}
            className="min-h-[44px] px-3 text-xs font-medium text-[var(--kc-ink-muted)] hover:text-[var(--kc-ink)] shrink-0"
          >
            Back to workout
          </button>
        </div>

        <div className="rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] p-4 sm:p-5 space-y-5">
          <p className="text-xs sm:text-sm text-[var(--kc-ink-muted)] leading-relaxed">
            {exerciseSummary.skippedExercises.length > 0 ||
            exerciseSummary.unfinishedExercises.length > 0 ||
            exerciseSummary.partialExercises.length > 0
              ? 'Only completed sets are recorded. Because this session is partial, your next training day will stay locked until you complete all planned sets.'
              : 'Only completed sets are recorded. Your session is marked complete and the next day unlocks after you confirm below.'}
          </p>

          {(exerciseSummary.skippedExercises.length > 0 ||
            exerciseSummary.unfinishedExercises.length > 0 ||
            exerciseSummary.partialExercises.length > 0) && (
            <div className="rounded-xl bg-[var(--kc-surface-muted)] border border-[var(--kc-border)] px-3.5 py-2.5 text-xs text-[var(--kc-ink-muted)] tabular-nums">
              Recorded: <strong className="text-[var(--kc-ink)]">{completedSetsTotal}/{totalSetsTarget} sets</strong>
              {exerciseSummary.skippedExercises.length > 0
                ? ` · ${exerciseSummary.skippedExercises.length} skipped`
                : ''}
              {exerciseSummary.unfinishedExercises.length > 0
                ? ` · ${exerciseSummary.unfinishedExercises.length} unfinished`
                : ''}
            </div>
          )}

          <div>
            <div className="flex items-center justify-between text-sm">
              <label htmlFor="rpe-range" className="font-medium text-[var(--kc-ink)]">
                Effort level (1–10)
              </label>
              <span className="font-mono font-semibold text-[var(--kc-accent-text)] tabular-nums">
                {difficultyRpe} / 10
              </span>
            </div>
            <input
              id="rpe-range"
              type="range"
              min={1}
              max={10}
              value={difficultyRpe}
              onChange={(e) => setDifficultyRpe(Number(e.target.value))}
              className="mt-2 w-full accent-[var(--kc-accent)]"
            />
            <p className="mt-1 flex justify-between text-[11px] text-[var(--kc-ink-muted)]">
              <span>Easy</span>
              <span>Moderate</span>
              <span>Hard</span>
            </p>
          </div>

          <label className="block">
            <span className="text-sm font-medium text-[var(--kc-ink)]">Form quality</span>
            <select
              value={techniqueQuality}
              onChange={(e) => setTechniqueQuality(e.target.value as TechniqueQuality)}
              className="mt-1.5 w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--kc-surface-muted)] border border-[var(--kc-border-strong)] text-base sm:text-sm text-[var(--kc-ink)]"
            >
              <option value="strict">Strict control on every rep</option>
              <option value="mostly_good">Mostly solid, minor fatigue late</option>
              <option value="fatigued_form">Form slipped near the end</option>
              <option value="struggled">Struggled to finish planned reps</option>
            </select>
          </label>

          <label className="block">
            <span className="text-sm font-medium text-[var(--kc-ink)]">
              Energy &amp; recovery
            </span>
            <select
              value={recoveryState}
              onChange={(e) => setRecoveryState(e.target.value as RecoveryState)}
              className="mt-1.5 w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--kc-surface-muted)] border border-[var(--kc-border-strong)] text-base sm:text-sm text-[var(--kc-ink)]"
            >
              <option value="fresh">Fresh and energized</option>
              <option value="normal">Normal / ready</option>
              <option value="sore">Moderately sore</option>
              <option value="fatigued">Low energy / fatigued</option>
            </select>
          </label>

          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <span className="text-sm text-[var(--kc-ink)]">Completed as planned</span>
            <input
              type="checkbox"
              checked={completedAsPlanned}
              onChange={(e) => setCompletedAsPlanned(e.target.checked)}
              className="w-5 h-5 accent-[var(--kc-accent)] rounded"
            />
          </label>

          <div className="pt-2 border-t border-[var(--kc-border)] space-y-3">
            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <span className="text-sm font-medium text-[var(--kc-ink)]">
                Any pain or discomfort?
              </span>
              <input
                type="checkbox"
                checked={painReported}
                onChange={(e) => setPainReported(e.target.checked)}
                className="w-5 h-5 accent-amber-600 rounded"
              />
            </label>
            {painReported && (
              <textarea
                rows={2}
                value={painNotes}
                onChange={(e) => setPainNotes(e.target.value)}
                placeholder="Where and when did it appear? (Optional)"
                className="w-full p-3 rounded-xl bg-[var(--kc-surface-muted)] border border-[var(--kc-border-strong)] text-base sm:text-sm text-[var(--kc-ink)] placeholder:text-[var(--kc-ink-muted)]"
              />
            )}
          </div>

          {adaptError && (
            <div
              role="alert"
              className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3.5 flex gap-2.5 text-xs text-amber-900 dark:text-amber-200"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <p>{adaptError}</p>
            </div>
          )}

          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleFinishSession()}
            className="w-full min-h-[48px] rounded-xl bg-[var(--kc-accent)] hover:bg-[var(--kc-accent-hover)] text-[var(--kc-accent-on)] text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60 transition-colors"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            <span>
              {submitting ? 'Saving Workout…' : 'Confirm & Complete Workout'}
            </span>
          </button>
        </div>
      </div>
    );
  }

  // ==================== ACTIVE WORKOUT PHASE ====================
  const isCurrentSkipped = Boolean(currentLogged.skipped) && exCompletedCount === 0;
  const inputModeForMetric: 'numeric' | 'decimal' =
    currentMetric.metricType === 'distance' ? 'decimal' : 'numeric';
  const unitLabel = currentMetric.unit || (currentMetric.metricType === 'time' ? 'sec' : 'reps');

  return (
    <div className="space-y-4 pb-8 w-full min-w-0">
      {/* Workout top bar */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            persistDraftNow();
            onExit();
          }}
          className="inline-flex items-center gap-1 min-h-[44px] px-2 -ml-2 rounded-lg text-sm font-medium text-[var(--kc-ink-muted)] hover:text-[var(--kc-ink)] shrink-0"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Exit</span>
        </button>

        <div className="text-center min-w-0">
          <p
            data-testid="workout-timer"
            className="font-mono text-base sm:text-lg font-semibold text-[var(--kc-ink)] tabular-nums"
          >
            {formatClock(elapsedSec)}
          </p>
          <p className="text-[11px] text-[var(--kc-ink-muted)] tabular-nums truncate">
            {completedSetsTotal} done · {remainingSetsTotal} left
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleToggleSound}
            aria-pressed={soundEnabled}
            aria-label={soundEnabled ? 'Mute rest chime' : 'Unmute rest chime'}
            className="min-h-[44px] min-w-[40px] rounded-xl border border-[var(--kc-border)] bg-[var(--kc-surface)] text-[var(--kc-ink-muted)] hover:text-[var(--kc-ink)] inline-flex items-center justify-center"
          >
            {soundEnabled ? (
              <Volume2 className="w-4 h-4" aria-hidden="true" />
            ) : (
              <VolumeX className="w-4 h-4" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            aria-pressed={paused}
            onClick={togglePause}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-xl border border-[var(--kc-border-strong)] bg-[var(--kc-surface)] text-xs font-semibold text-[var(--kc-ink)]"
          >
            {paused ? (
              <>
                <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                <span>Resume</span>
              </>
            ) : (
              <>
                <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Pause</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Paused banner */}
      {paused && (
        <div
          role="status"
          className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200"
        >
          <span>Workout paused — elapsed time and rest timer are frozen.</span>
          <button
            type="button"
            onClick={togglePause}
            className="font-semibold underline underline-offset-2 shrink-0 min-h-[32px] px-1"
          >
            Resume
          </button>
        </div>
      )}

      {/* Exercise switcher strip */}
      <div
        className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
        role="group"
        aria-label="Workout exercises"
      >
        {exercises.map((ex, idx) => {
          const allDone = ex.sets.every((s) => s.completed);
          const skipped = Boolean(ex.skipped) && ex.sets.every((s) => !s.completed);
          const active = idx === currentIdx;
          return (
            <button
              key={`${ex.exerciseId}-${idx}`}
              type="button"
              aria-current={active ? 'step' : undefined}
              onClick={() => goToExercise(idx)}
              className={`min-h-[40px] px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 tabular-nums border transition-colors ${
                active
                  ? 'bg-[var(--kc-accent)] border-[var(--kc-accent)] text-[var(--kc-accent-on)]'
                  : allDone
                    ? 'bg-[var(--kc-accent-soft)] border-[var(--kc-accent-stroke)]/40 text-[var(--kc-accent-text)]'
                    : skipped
                      ? 'bg-amber-50 dark:bg-amber-950/40 border-dashed border-amber-400 dark:border-amber-700 text-amber-900 dark:text-amber-300'
                      : 'bg-[var(--kc-surface)] border-[var(--kc-border)] text-[var(--kc-ink-muted)]'
              }`}
            >
              {idx + 1}. {ex.name.split(' ').slice(0, 2).join(' ')}
              {allDone ? ' ✓' : skipped ? ' (Skipped)' : ''}
            </button>
          );
        })}
      </div>

      {/* Automatic Rest Timer Panel */}
      {restRemaining > 0 && (
        <div
          role="timer"
          aria-live="polite"
          data-testid="rest-panel"
          className="sticky top-2 z-20 rounded-2xl bg-[var(--kc-accent-soft)] border border-[var(--kc-accent-stroke)] p-3.5 sm:p-4 space-y-2.5 shadow-md"
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div>
              <p className="text-xs font-semibold text-[var(--kc-accent-text)]">
                {restLabel}
                {paused ? ' · Paused' : ''}
              </p>
              <p
                data-testid="rest-timer"
                className="font-mono text-3xl sm:text-4xl font-bold text-[var(--kc-ink)] tabular-nums tracking-tight leading-tight"
              >
                {formatClock(restRemaining)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => addRest(15)}
                className="inline-flex items-center gap-1 min-h-[40px] px-2.5 rounded-lg bg-[var(--kc-surface)] border border-[var(--kc-border-strong)] text-xs font-medium text-[var(--kc-ink)]"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>15s</span>
              </button>
              <button
                type="button"
                onClick={() => addRest(30)}
                className="inline-flex items-center gap-1 min-h-[40px] px-2.5 rounded-lg bg-[var(--kc-surface)] border border-[var(--kc-border-strong)] text-xs font-medium text-[var(--kc-ink)]"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>30s</span>
              </button>
              <button
                type="button"
                onClick={skipRest}
                className="min-h-[40px] px-3 rounded-lg bg-[var(--kc-accent)] hover:bg-[var(--kc-accent-hover)] text-[var(--kc-accent-on)] text-xs font-semibold"
              >
                Skip Rest
              </button>
            </div>
          </div>

          {restLabel === 'Rest before next exercise' && !isLastExercise && (
            <button
              type="button"
              onClick={() => {
                skipRest();
                goToExercise(currentIdx + 1);
              }}
              className="w-full min-h-[42px] rounded-xl bg-[var(--kc-surface)] border border-[var(--kc-border-strong)] text-xs font-semibold text-[var(--kc-ink)] inline-flex items-center justify-center gap-1.5"
            >
              <span>Continue to Next Exercise</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {/* Rest Complete Ready Banner */}
      {restRemaining === 0 && restCompletedMessage && (
        <div
          role="status"
          aria-live="assertive"
          data-testid="rest-complete-banner"
          className="rounded-xl bg-[var(--kc-accent-soft)] border border-[var(--kc-accent-stroke)]/60 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--kc-accent-text)]">
            <BellRing className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{restCompletedMessage}</span>
          </div>
          <div className="flex items-center gap-2">
            {exRemainingCount === 0 && !isLastExercise && (
              <button
                type="button"
                onClick={() => {
                  setRestCompletedMessage(null);
                  goToExercise(currentIdx + 1);
                }}
                className="min-h-[34px] px-2.5 rounded-lg bg-[var(--kc-accent)] text-[var(--kc-accent-on)] text-xs font-semibold"
              >
                Next Exercise
              </button>
            )}
            <button
              type="button"
              onClick={() => setRestCompletedMessage(null)}
              className="min-h-[34px] px-2 text-xs font-medium text-[var(--kc-accent-text)] underline underline-offset-2"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Active Exercise Stage (open studio framing, prominent 3D demo) */}
      <div className="space-y-4">
        <div className="max-w-lg mx-auto">
          <ExerciseDemoPlayer
            visualKey={currentCatalog?.visualKey || 'img_pushup'}
            exerciseId={currentLogged.exerciseId}
            alt={currentLogged.name}
            aspectClass="aspect-[4/3] sm:aspect-[16/10]"
            paused={paused}
            fallbackText={currentPlanEx?.tempoNote}
          />
        </div>

        <div className="rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] p-4 sm:p-5 space-y-4">
          <div className="space-y-1">
            {plan.goalId === 'pushups' && !/full\s*body/i.test(plan.goalTitle) && (() => {
              const isRec = day.sessionType === 'recovery';
              const isCurrentWeeklyTestEx =
                isSundayPushupTest && currentIdx === exercises.length - 1;
              const isWarm =
                !isRec &&
                !isCurrentWeeklyTestEx &&
                (isSundayPushupTest ||
                  isPushupWarmupDisplayItem(
                    currentLogged.exerciseId,
                    currentPlanEx?.sets ?? 1,
                    currentPlanEx?.restSeconds ?? 30,
                  ));
              return (
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em]">
                  {isCurrentWeeklyTestEx ? (
                    <span className="inline-flex items-center gap-1 text-[#C84E32] dark:text-[#FFA28C]">
                      <Trophy className="w-3.5 h-3.5" aria-hidden="true" />
                      Weekly Max Strict Test
                    </span>
                  ) : isRec ? (
                    <span className="inline-flex items-center gap-1 text-[#087F73] dark:text-[#5EEAD4]">
                      <HeartPulse className="w-3.5 h-3.5" aria-hidden="true" />
                      Recovery
                    </span>
                  ) : isWarm ? (
                    <span className="inline-flex items-center gap-1 text-[#C84E32] dark:text-[#FFA28C]">
                      <Flame className="w-3.5 h-3.5" aria-hidden="true" />
                      Warm-up
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[#087F73] dark:text-[#5EEAD4]">
                      <Dumbbell className="w-3.5 h-3.5" aria-hidden="true" />
                      Main Workout
                    </span>
                  )}
                </div>
              );
            })()}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-[var(--kc-ink-muted)] tabular-nums">
                Day {resolvedProgramDay} · Exercise {currentIdx + 1} of {exercises.length} · Rest {currentRestSeconds}s
              </p>
              {isCurrentSkipped && (
                <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                  Skipped
                </span>
              )}
            </div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-[var(--kc-ink)]">
              {currentLogged.name}
            </h1>
            <p className="text-xs sm:text-sm font-semibold text-[var(--kc-accent-text)] tabular-nums">
              {activeSetIdx >= 0
                ? `Set ${activeSetIdx + 1} of ${currentLogged.sets.length} · ${currentLogged.targetReps}`
                : `All ${currentLogged.sets.length} sets done`}
              {' · '}
              <span className="font-normal text-[var(--kc-ink-muted)]">
                {exCompletedCount} done, {exRemainingCount} left
              </span>
            </p>
          </div>

          {/* All exercise instructions shown clearly as a clean left-accented cue strip */}
          {currentCatalog && currentCatalog.instructions.length > 0 && (
            <div className="border-l-2 border-[var(--kc-accent-stroke)] pl-3.5 py-0.5 space-y-1">
              <p className="text-[11px] font-semibold text-[var(--kc-ink)]">
                Instructions ({currentCatalog.instructions.length} steps)
              </p>
              <ol className="space-y-0.5 list-decimal list-inside text-xs text-[var(--kc-ink-muted)] leading-relaxed">
                {currentCatalog.instructions.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
            </div>
          )}

          {/* Optional Time Mode Guided Set Timer (driven by Workout Settings -> Workout Mode) */}
          {appSettings.workoutMode === 'time' && (
            <div
              data-testid="time-mode-timer"
              className="rounded-xl bg-[#087F73]/10 dark:bg-[#087F73]/20 border border-[#087F73]/25 p-3 flex flex-wrap items-center justify-between gap-2.5"
            >
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#087F73] dark:text-[#5EEAD4]">
                  Time Mode · Interval Timer
                </p>
                <p className="font-mono text-xl font-extrabold text-[var(--kc-ink)] tabular-nums leading-tight">
                  {formatClock(setWorkRemaining > 0 ? setWorkRemaining : setWorkTimerSec)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {[30, 45, 60].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    aria-pressed={setWorkTimerSec === sec}
                    onClick={() => {
                      setSetWorkRunning(false);
                      setSetWorkTimerSec(sec);
                      setSetWorkRemaining(sec);
                    }}
                    className={`min-h-[34px] px-2.5 rounded-lg text-xs font-semibold tabular-nums transition-colors ${
                      setWorkTimerSec === sec
                        ? 'bg-[#087F73] text-white'
                        : 'bg-[var(--kc-surface)] border border-[var(--kc-border)] text-[var(--kc-ink-muted)]'
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    unlockWorkoutAudio();
                    if (setWorkRunning) {
                      setSetWorkRunning(false);
                    } else {
                      if (setWorkRemaining <= 0) setSetWorkRemaining(setWorkTimerSec);
                      setSetWorkRunning(true);
                    }
                  }}
                  className="min-h-[34px] px-3 rounded-lg bg-[#101B3D] dark:bg-white text-white dark:text-[#101B3D] text-xs font-semibold"
                >
                  {setWorkRunning ? 'Pause' : 'Start'}
                </button>
              </div>
            </div>
          )}

          {/* Subtle active mode indicator when Wake Lock / Voice is active */}
          {(wakeLockActive || appSettings.voiceEnabled) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-[var(--kc-ink-muted)]">
              {wakeLockActive && <span>Screen kept awake</span>}
              {appSettings.voiceEnabled && <span>Voice cues on</span>}
            </div>
          )}

          {/* Sets list (or Single Max Strict Set Counter on Sunday Test Day) */}
          {isSundayPushupTest && currentIdx === exercises.length - 1 ? (
            <div
              data-testid="sunday-max-test-counter"
              className="rounded-2xl bg-gradient-to-br from-[#101B3D] to-[#087F73] text-white p-4 sm:p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#FFB39F]">ONE Max Strict Set Only</span>
                <span className="text-white/80 tabular-nums">
                  Prev: <strong className="text-white">{previousTestBaseline}</strong> · Target:{' '}
                  <strong className="text-white">{originalPushupTarget}</strong>
                </span>
              </div>

              {testCountdown > 0 ? (
                <div className="py-4 text-center space-y-1">
                  <p className="text-[11px] uppercase tracking-[0.14em] text-[#FFB39F] font-bold">
                    {isPullupOnlyPlan ? 'Grip the bar — dead hang ready' : 'Get into strict plank'}
                  </p>
                  <p className="font-mono text-6xl font-extrabold tabular-nums">
                    {testCountdown}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-center gap-4">
                    <button
                      type="button"
                      aria-label="Decrease strict reps"
                      onClick={() => setTestMaxInput((prev) => Math.max(0, prev - 1))}
                      className="min-h-[52px] min-w-[52px] rounded-2xl bg-white/15 hover:bg-white/25 inline-flex items-center justify-center transition-colors"
                    >
                      <Minus className="w-6 h-6" aria-hidden="true" />
                    </button>
                    <div className="text-center">
                      <input
                        type="number"
                        min={0}
                        max={200}
                        inputMode="numeric"
                        data-testid="sunday-max-reps-input"
                        aria-label={
                          isPullupOnlyPlan
                            ? 'Consecutive strict pull-ups achieved'
                            : 'Consecutive strict push-ups achieved'
                        }
                        value={testMaxInput}
                        onChange={(e) => {
                          const v = Math.max(0, Math.min(200, Math.round(Number(e.target.value) || 0)));
                          setTestMaxInput(v);
                        }}
                        className="w-24 text-center bg-white/10 border border-white/25 rounded-2xl font-mono text-4xl font-extrabold tabular-nums py-1.5 text-white focus:outline-none focus:ring-2 focus:ring-white/60"
                      />
                      <p className="text-[11px] text-white/75 mt-1">strict reps</p>
                    </div>
                    <button
                      type="button"
                      aria-label="Increase strict reps"
                      onClick={() => setTestMaxInput((prev) => Math.min(200, prev + 1))}
                      className="min-h-[52px] min-w-[52px] rounded-2xl bg-white/15 hover:bg-white/25 inline-flex items-center justify-center transition-colors"
                    >
                      <Plus className="w-6 h-6" aria-hidden="true" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      unlockWorkoutAudio();
                      setTestCountdown(3);
                    }}
                    className="w-full min-h-[40px] rounded-xl bg-white/15 hover:bg-white/25 text-xs font-semibold text-white transition-colors"
                  >
                    Start 3-Second Countdown
                  </button>

                  <label className="flex items-start gap-2.5 text-xs text-white/90 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={testFormConfirmed}
                      onChange={(e) => setTestFormConfirmed(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-[#FF795B]"
                    />
                    <span>
                      {isPullupOnlyPlan
                        ? 'I counted only consecutive, full-range strict pull-ups from dead hang to chin over bar.'
                        : 'I counted only consecutive, full-range strict push-ups with a straight body line.'}
                    </span>
                  </label>

                  <button
                    type="button"
                    data-testid="confirm-sunday-test-btn"
                    onClick={() => {
                      const cleanVal = Math.max(0, Math.min(200, Math.round(testMaxInput)));
                      setExercises((prev) =>
                        prev.map((ex, ei) =>
                          ei === currentIdx
                            ? {
                                ...ex,
                                skipped: false,
                                sets: ex.sets.map((s, si) =>
                                  si === 0
                                    ? {
                                        ...s,
                                        actualReps: String(cleanVal),
                                        actualValue: cleanVal,
                                        completed: true,
                                        completedAt: new Date().toISOString(),
                                      }
                                    : s,
                                ),
                              }
                            : ex,
                        ),
                      );
                      setTestFormConfirmed(true);
                    }}
                    className="w-full min-h-[48px] rounded-xl bg-white text-[#101B3D] text-sm font-bold inline-flex items-center justify-center gap-2 hover:bg-white/95 transition-colors"
                  >
                    <Check className="w-4 h-4 text-[#087F73]" aria-hidden="true" />
                    <span>
                      {currentLogged.sets[0]?.completed
                        ? `Updated: ${testMaxInput} Strict Reps`
                        : `Confirm ${testMaxInput} Strict Reps`}
                    </span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="divide-y divide-[var(--kc-border)] border-t border-[var(--kc-border)]">
              {currentLogged.sets.map((set, si) => {
                const isNextSet = si === activeSetIdx && !set.completed;
                const errKey = getSetErrorKey(currentIdx, si);
                const errMsg = setErrors[errKey];

                return (
                  <div key={set.setNumber} className="py-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[var(--kc-ink)] tabular-nums">
                          Set {set.setNumber}
                          {isNextSet ? (
                            <span className="ml-2 text-[11px] font-medium text-[var(--kc-accent-text)]">
                              Up next
                            </span>
                          ) : null}
                        </p>
                        <p className="text-xs text-[var(--kc-ink-muted)] tabular-nums">
                          Target: {set.targetReps}
                          {currentMetric.metricType === 'time' ? ' hold' : ''}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="relative">
                          <input
                            type="text"
                            inputMode={inputModeForMetric}
                            aria-label={`Actual ${unitLabel} for set ${set.setNumber}`}
                            aria-invalid={Boolean(errMsg)}
                            value={set.actualReps}
                            onChange={(e) => updateActualReps(currentIdx, si, e.target.value)}
                            placeholder={unitLabel}
                            className={`w-24 sm:w-28 min-h-[44px] pl-2.5 pr-11 rounded-lg bg-[var(--kc-surface-muted)] border text-base sm:text-sm font-mono text-center text-[var(--kc-ink)] tabular-nums ${
                              errMsg ? 'border-red-500' : 'border-[var(--kc-border-strong)]'
                            }`}
                          />
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[11px] font-medium text-[var(--kc-ink-muted)]"
                          >
                            {unitLabel}
                          </span>
                        </div>

                        {!isNextSet && (
                          <button
                            type="button"
                            aria-pressed={set.completed}
                            onClick={() => validateAndCompleteSet(currentIdx, si)}
                            aria-label={
                              set.completed
                                ? `Mark set ${set.setNumber} incomplete`
                                : `Complete set ${set.setNumber}`
                            }
                            className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition-colors ${
                              set.completed
                                ? 'bg-[var(--kc-accent)] text-[var(--kc-accent-on)]'
                                : 'border border-[var(--kc-border-strong)] text-[var(--kc-ink-muted)] hover:bg-[var(--kc-surface-muted)]'
                            }`}
                          >
                            <Check className="w-5 h-5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>

                    {isNextSet && (
                      <button
                        type="button"
                        data-testid={`complete-set-${si + 1}`}
                        onClick={() => validateAndCompleteSet(currentIdx, si)}
                        className="w-full min-h-[46px] rounded-xl bg-[var(--kc-accent)] hover:bg-[var(--kc-accent-hover)] text-[var(--kc-accent-on)] text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Check className="w-4 h-4" aria-hidden="true" />
                        <span>Complete Set {set.setNumber}</span>
                      </button>
                    )}

                    {errMsg && (
                      <p
                        role="alert"
                        className="text-xs text-red-700 dark:text-red-400"
                      >
                        {errMsg}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => startRest(currentRestSeconds, 'Rest between sets')}
              className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 rounded-lg bg-[var(--kc-surface-muted)] border border-[var(--kc-border)] text-xs font-medium text-[var(--kc-ink)]"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Start {currentRestSeconds}s Rest</span>
            </button>

            {exCompletedCount === 0 && (
              <button
                type="button"
                data-testid="skip-exercise-btn"
                onClick={() => handleToggleSkipExercise(currentIdx)}
                className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 rounded-lg border border-[var(--kc-border-strong)] bg-[var(--kc-surface)] text-xs font-medium text-[var(--kc-ink-muted)] hover:text-[var(--kc-ink)]"
              >
                <FastForward className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{isCurrentSkipped ? 'Undo Skip' : 'Skip Exercise'}</span>
              </button>
            )}
          </div>

          {/* Expandable mistakes, technique cues & safety */}
          {currentCatalog && (
            <div className="pt-2 border-t border-[var(--kc-border)]">
              <button
                type="button"
                aria-expanded={showMoreGuidance}
                onClick={() => setShowMoreGuidance((v) => !v)}
                className="w-full min-h-[40px] flex items-center justify-between text-xs font-medium text-[var(--kc-accent-text)]"
              >
                <span>Common mistakes &amp; safety</span>
                {showMoreGuidance ? (
                  <ChevronUp className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-4 h-4" aria-hidden="true" />
                )}
              </button>

              {showMoreGuidance && (
                <div className="mt-2 space-y-2 text-xs text-[var(--kc-ink-muted)] leading-relaxed">
                  {currentCatalog.commonMistakes.length > 0 && (
                    <ul className="list-disc list-inside space-y-0.5">
                      {currentCatalog.commonMistakes.map((m, i) => (
                        <li key={i}>{m}</li>
                      ))}
                    </ul>
                  )}
                  <p className="text-[11px] text-[var(--kc-ink-muted)]">
                    <strong className="text-[var(--kc-ink)]">Safety:</strong>{' '}
                    {currentCatalog.safetyNotes}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* All sets complete reminder */}
      {allSetsDone && (
        <div className="rounded-xl bg-[var(--kc-accent-soft)] border border-[var(--kc-accent-stroke)]/50 px-3.5 py-2.5 text-xs font-medium text-[var(--kc-accent-text)]">
          All sets logged. Tap Finish Workout below to confirm your session.
        </div>
      )}

      {/* Finish Validation Guard (never silently logs an empty workout) */}
      {finishGuard === 'empty' && (
        <div
          role="alertdialog"
          aria-label="No sets completed yet"
          data-testid="empty-finish-guard"
          className="rounded-2xl bg-[var(--kc-surface)] border border-amber-300 dark:border-amber-700 p-4 space-y-3"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-[var(--kc-ink)]">
                No sets completed yet
              </p>
              <p className="text-xs text-[var(--kc-ink-muted)] leading-relaxed">
                Complete at least one set before logging this workout, or exit early without saving a completed session.
              </p>
            </div>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              onClick={() => setFinishGuard(null)}
              className="flex-1 min-h-[44px] rounded-xl bg-[var(--kc-accent)] text-[var(--kc-accent-on)] text-xs font-semibold"
            >
              Keep Training
            </button>
            <button
              type="button"
              onClick={handleDiscardAndExit}
              className="flex-1 min-h-[44px] rounded-xl border border-[var(--kc-border-strong)] bg-[var(--kc-surface-muted)] text-xs font-medium text-[var(--kc-ink)]"
            >
              Exit Without Saving
            </button>
          </div>
        </div>
      )}

      {finishGuard === 'partial' && (
        <div
          role="alertdialog"
          aria-label="Finish workout early"
          data-testid="partial-finish-guard"
          className="rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border-strong)] p-4 space-y-3"
        >
          <div className="space-y-1">
            <p className="text-sm font-semibold text-[var(--kc-ink)]">
              Finish early?
            </p>
            <p className="text-xs text-[var(--kc-ink-muted)] leading-relaxed tabular-nums">
              You have completed <strong className="text-[var(--kc-ink)]">{completedSetsTotal} of {totalSetsTarget} sets</strong>
              {exerciseSummary.skippedExercises.length > 0
                ? `, skipped ${exerciseSummary.skippedExercises.length} exercise${exerciseSummary.skippedExercises.length === 1 ? '' : 's'}`
                : ''}
              {exerciseSummary.unfinishedExercises.length > 0
                ? `, and left ${exerciseSummary.unfinishedExercises.length} unfinished`
                : ''}
              . Only completed work will be recorded.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              onClick={() => setFinishGuard(null)}
              className="flex-1 min-h-[44px] rounded-xl border border-[var(--kc-border-strong)] bg-[var(--kc-surface)] text-xs font-semibold text-[var(--kc-ink)]"
            >
              Keep Training
            </button>
            <button
              type="button"
              onClick={handleProceedPartialToFeedback}
              className="flex-1 min-h-[44px] rounded-xl bg-[var(--kc-accent)] text-[var(--kc-accent-on)] text-xs font-semibold"
            >
              Continue to Check-in
            </button>
          </div>
        </div>
      )}

      {/* Navigation & completion controls */}
      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="flex gap-2 flex-1">
          {currentIdx > 0 && (
            <button
              type="button"
              onClick={() => goToExercise(currentIdx - 1)}
              className="min-h-[48px] px-4 rounded-xl border border-[var(--kc-border-strong)] bg-[var(--kc-surface)] text-[var(--kc-ink)] text-sm font-medium shrink-0"
            >
              Previous
            </button>
          )}
          {!isLastExercise ? (
            <button
              type="button"
              onClick={() => goToExercise(currentIdx + 1)}
              className={`flex-1 min-h-[48px] rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                exRemainingCount === 0 || isCurrentSkipped
                  ? 'bg-[var(--kc-accent)] hover:bg-[var(--kc-accent-hover)] text-[var(--kc-accent-on)]'
                  : 'border border-[var(--kc-border-strong)] bg-[var(--kc-surface)] text-[var(--kc-ink)]'
              }`}
            >
              <span>Next Exercise</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              data-testid="finish-workout-btn"
              onClick={handleOpenFinishFlow}
              className="flex-1 min-h-[48px] rounded-xl bg-[var(--kc-accent)] hover:bg-[var(--kc-accent-hover)] text-[var(--kc-accent-on)] text-sm font-semibold transition-colors"
            >
              Finish Workout
            </button>
          )}
        </div>

        {!isLastExercise && (
          <button
            type="button"
            data-testid="finish-workout-btn"
            onClick={handleOpenFinishFlow}
            className={`min-h-[48px] px-5 rounded-xl text-sm font-medium shrink-0 transition-colors ${
              allSetsDone
                ? 'bg-[var(--kc-accent)] hover:bg-[var(--kc-accent-hover)] text-[var(--kc-accent-on)] font-semibold'
                : 'border border-[var(--kc-border-strong)] bg-[var(--kc-surface)] text-[var(--kc-ink-muted)] hover:text-[var(--kc-ink)]'
            }`}
          >
            Finish Workout
          </button>
        )}
      </div>
    </div>
  );
};
