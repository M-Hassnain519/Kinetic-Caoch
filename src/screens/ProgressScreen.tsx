import React, { useMemo, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  Award,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Flag,
  Flame,
  History,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { findAssessmentForProgram, GOAL_ASSESSMENT_FLOWS } from '../data/assessments';
import { getExerciseById } from '../data/exercises';
import { GOAL_CATALOG, GOAL_CATALOG_BY_KEY } from '../data/goalVisuals';
import { GoalCard } from '../components/GoalCard';
import { ActivityCalendar } from '../components/ActivityCalendar';
import {
  classifyWorkoutStatus,
  computeExercisePerformanceComparisons,
  computeExercisePersonalBests,
  computeGoalConsistency,
  computeWorkoutBestRepsOnly,
  formatMetricValue,
  inferExerciseMetric,
  parseStrictActualValue,
  resolveWorkoutAdaptationDecision,
  summarizeWorkoutExercises,
} from '../lib/workoutMetrics';
import {
  buildReassessmentRecord,
  compareReassessmentToBaseline,
  extractBaselineMetricValue,
  extractReassessmentHistory,
  getReassessmentConfig,
  getReassessmentDueStatus,
  REASSESSMENT_COMFORT_OPTIONS,
} from '../lib/reassessment';
import { resolveRecordSyncStatus } from '../lib/progressionRules';
import type {
  AssessmentProgramKey,
  AssessmentRecord,
  PlanDay,
  TrainingPlan,
  WorkoutLog,
} from '../types/fitness';

type ActivityPeriod = 'weekly' | 'monthly';

function matchesProgramPlan(plan: TrainingPlan, key: AssessmentProgramKey): boolean {
  if (key === 'full_body') return plan.goalTitle === 'Full Body Workout';
  if (key === 'knee_support') return plan.goalId === 'knee_alignment';
  if (key === 'carrying_angle') return plan.goalId === 'carrying_angle';
  if (key === 'flat_feet') return plan.goalId === 'flat_feet';
  return plan.goalId === key && plan.goalTitle !== 'Full Body Workout';
}

function matchesProgramWorkout(
  workout: WorkoutLog,
  key: AssessmentProgramKey,
  plansById: Map<string, TrainingPlan>,
): boolean {
  const parentPlan = plansById.get(workout.planId);
  if (parentPlan) {
    return matchesProgramPlan(parentPlan, key);
  }
  if (key === 'full_body') return workout.goalId === 'lower_body';
  if (key === 'knee_support') return workout.goalId === 'knee_alignment';
  if (key === 'carrying_angle') return workout.goalId === 'carrying_angle';
  if (key === 'flat_feet') return workout.goalId === 'flat_feet';
  return workout.goalId === key;
}

function extractFirstNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string') return null;
  const match = value.match(/\d+(?:\.\d+)?/);
  if (!match) return null;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) ? parsed : null;
}

function resolveOptionLabel(programKey: AssessmentProgramKey, fieldId: string, raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const flow = GOAL_ASSESSMENT_FLOWS[programKey];
  if (!flow) return String(raw);
  for (const step of flow.steps) {
    const field = step.fields.find((f) => f.id === fieldId);
    if (field?.options) {
      const opt = field.options.find((o) => o.value === String(raw));
      if (opt) return opt.label;
    }
  }
  return String(raw);
}

function formatStartingSummary(
  key: AssessmentProgramKey,
  assessment?: AssessmentRecord,
): { display: string; numericStart: number | null } {
  if (!assessment) return { display: 'Not assessed', numericStart: null };
  const a = assessment.answers;
  if (key === 'pushups' || key === 'pullups') {
    const n = extractFirstNumber(a.currentMaxReps);
    return {
      display: n !== null ? `${n} reps` : 'Not recorded',
      numericStart: n,
    };
  }
  if (key === 'full_body') {
    const parts: string[] = [];
    const push = extractFirstNumber(a.currentPushups);
    const squat = extractFirstNumber(a.currentSquats);
    const plank = extractFirstNumber(a.plankSeconds);
    if (push !== null) parts.push(`${push} push-ups`);
    if (squat !== null) parts.push(`${squat} squats`);
    if (plank !== null) parts.push(`${plank}s plank`);
    return {
      display: parts.length > 0 ? parts.join(' · ') : 'Baseline saved',
      numericStart: null,
    };
  }
  if (key === 'knee_support') {
    const label = resolveOptionLabel(
      key,
      'dailyComfort',
      a.dailyComfort || a.kneeComfort || a.comfortLevel,
    );
    return { display: label || 'Baseline saved', numericStart: null };
  }
  if (key === 'carrying_angle') {
    const label = resolveOptionLabel(key, 'elbowComfort', a.elbowComfort);
    return { display: label || 'Baseline saved', numericStart: null };
  }
  if (key === 'flat_feet') {
    const label = resolveOptionLabel(key, 'footComfort', a.footComfort || a.archComfort);
    return { display: label || 'Baseline saved', numericStart: null };
  }
  return { display: 'Baseline saved', numericStart: null };
}

/**
 * Extracts best completed repetition count strictly from rep-based, non-skipped exercises.
 * Timed holds (e.g. plank seconds) and distance sets are never mixed into rep charts/PBs.
 */
function extractBestRepFromWorkout(w: WorkoutLog): number | null {
  const repBest = computeWorkoutBestRepsOnly(w.exercises || []);
  if (typeof repBest === 'number' && Number.isFinite(repBest)) {
    return repBest;
  }
  const allRepBased =
    Array.isArray(w.exercises) &&
    w.exercises.length > 0 &&
    w.exercises.every((ex) => inferExerciseMetric(ex).metricType === 'reps');
  if (allRepBased && typeof w.bestNumericRep === 'number' && Number.isFinite(w.bestNumericRep)) {
    return w.bestNumericRep;
  }
  return null;
}

function getWorkoutStatusLabel(w: WorkoutLog): { label: string; isFull: boolean } {
  const summary = summarizeWorkoutExercises(w.exercises || []);
  if (w.feedback.painReported) return { label: 'Modified (pain noted)', isFull: false };
  if (summary.skippedExercises.length > 0) {
    return {
      label: `Partial (${summary.completedSets}/${summary.totalSets} sets · ${summary.skippedExercises.length} skipped)`,
      isFull: false,
    };
  }
  if (
    w.feedback.completedAsPlanned &&
    summary.totalSets > 0 &&
    summary.completedSets >= summary.totalSets
  ) {
    return { label: 'Completed', isFull: true };
  }
  if (summary.completedSets > 0 && summary.completedSets < summary.totalSets) {
    return { label: `Partial (${summary.completedSets}/${summary.totalSets} sets)`, isFull: false };
  }
  return { label: 'Completed', isFull: true };
}

const ChartTooltip: React.FC<{
  active?: boolean;
  label?: string;
  payload?: { name?: string; value?: number | string; color?: string }[];
}> = ({ active, label, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-xl bg-[#101B3D] text-white border border-white/15 px-3 py-2 shadow-lg text-xs">
      <p className="font-semibold text-white mb-1">{label}</p>
      {payload.map((entry, idx) => (
        <p key={idx} className="text-white/80 tabular-nums flex items-center gap-1.5">
          {entry.color && (
            <span
              aria-hidden="true"
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: entry.color }}
            />
          )}
          <span>{entry.name}: </span>
          <span className="font-mono font-bold text-white">{entry.value}</span>
        </p>
      ))}
    </div>
  );
};

export const ProgressScreen: React.FC = () => {
  const {
    user,
    syncStatus,
    pendingSyncWorkoutIds,
    workouts,
    plans,
    assessments,
    saveAssessment,
    acceptPendingAdaptation,
    declinePendingAdaptation,
  } = useApp();

  const [activityPeriod, setActivityPeriod] = useState<ActivityPeriod>('weekly');
  const [goalFilter, setGoalFilter] = useState<'all' | 'active'>('all');
  const [selectedExerciseSeriesKey, setSelectedExerciseSeriesKey] = useState<string | null>(null);
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [decisionFeedback, setDecisionFeedback] = useState<string | null>(null);
  const [showReassessForm, setShowReassessForm] = useState(false);
  const [reassessPrimary, setReassessPrimary] = useState('');
  const [reassessSecondary, setReassessSecondary] = useState('');
  const [reassessComfort, setReassessComfort] = useState('no_discomfort');
  const [reassessNotes, setReassessNotes] = useState('');
  const [reassessError, setReassessError] = useState<string | null>(null);
  const [reassessSaving, setReassessSaving] = useState(false);
  const [reassessSavedMsg, setReassessSavedMsg] = useState<string | null>(null);
  const [detailThumbFailed, setDetailThumbFailed] = useState<Record<string, boolean>>({});
  const detailRef = useRef<HTMLElement | null>(null);

  const plansById = useMemo(() => {
    const map = new Map<string, TrainingPlan>();
    for (const p of plans) map.set(p.id, p);
    return map;
  }, [plans]);

  // Default to the user's first active goal (preferring one with logged workouts)
  const initialGoalKey = useMemo<AssessmentProgramKey>(() => {
    const activePlans = plans.filter((p) => p.status === 'active');
    const activeWithLogs = activePlans.find((p) =>
      workouts.some((w) => matchesProgramWorkout(w, GOAL_CATALOG.find((g) => matchesProgramPlan(p, g.key))?.key || 'pushups', plansById)),
    );
    const chosen = activeWithLogs || activePlans[0];
    if (chosen) {
      const match = GOAL_CATALOG.find((g) => matchesProgramPlan(chosen, g.key));
      if (match) return match.key;
    }
    return 'pushups';
  }, [plans, workouts, plansById]);

  const [selectedGoalKey, setSelectedGoalKey] = useState<AssessmentProgramKey>(initialGoalKey);

  // Totals across the app (100% real data)
  const totalMinutes = useMemo(
    () => Math.round(workouts.reduce((sum, w) => sum + (w.durationSeconds || 0), 0) / 60),
    [workouts],
  );

  const sessionsThisWeek = useMemo(() => {
    const now = new Date();
    const start = new Date(now);
    start.setDate(now.getDate() - 6);
    start.setHours(0, 0, 0, 0);
    return workouts.filter((w) => new Date(w.createdAt) >= start).length;
  }, [workouts]);

  const sessionsThisMonth = useMemo(() => {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    return workouts.filter((w) => new Date(w.createdAt) >= start).length;
  }, [workouts]);

  const activeDaysTotal = useMemo(() => {
    const set = new Set<string>();
    for (const w of workouts) {
      const dt = new Date(w.createdAt);
      if (Number.isNaN(dt.getTime())) continue;
      set.add(
        `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`,
      );
    }
    return set.size;
  }, [workouts]);

  // Weekly (last 6 weeks) & Monthly (last 6 months) activity buckets
  const activityBuckets = useMemo(() => {
    const now = new Date();
    if (activityPeriod === 'weekly') {
      const buckets: { label: string; sessions: number }[] = [];
      for (let i = 5; i >= 0; i--) {
        const start = new Date(now);
        start.setDate(now.getDate() - (i * 7 + 6));
        start.setHours(0, 0, 0, 0);
        const end = new Date(start);
        end.setDate(start.getDate() + 7);
        const label = start.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
        const count = workouts.filter((w) => {
          const t = new Date(w.createdAt);
          return t >= start && t < end;
        }).length;
        buckets.push({ label, sessions: count });
      }
      return buckets;
    }

    const buckets: { label: string; sessions: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const start = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const end = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
      const label = start.toLocaleDateString(undefined, { month: 'short' });
      const count = workouts.filter((w) => {
        const t = new Date(w.createdAt);
        return t >= start && t < end;
      }).length;
      buckets.push({ label, sessions: count });
    }
    return buckets;
  }, [workouts, activityPeriod]);

  const maxActivityCount = useMemo(
    () => Math.max(0, ...activityBuckets.map((b) => b.sessions)),
    [activityBuckets],
  );
  const activeBucketCount = useMemo(
    () => activityBuckets.filter((b) => b.sessions > 0).length,
    [activityBuckets],
  );

  // Per-goal summary across all 6 approved goals (using exact shared GOAL_CATALOG)
  const perGoalCards = useMemo(() => {
    return GOAL_CATALOG.map((item) => {
      const matchingPlans = plans.filter((p) => matchesProgramPlan(p, item.key));
      const activePlan =
        matchingPlans.find((p) => p.status === 'active') || matchingPlans[0] || null;
      const goalLogs = workouts.filter((w) => matchesProgramWorkout(w, item.key, plansById));
      const totalSessions = activePlan
        ? activePlan.weeks.reduce((s, w) => s + w.days.length, 0)
        : 0;
      const doneSessions = activePlan
        ? activePlan.weeks.reduce((s, w) => s + w.days.filter((d) => d.completed).length, 0)
        : 0;
      const planPct = totalSessions > 0 ? Math.round((doneSessions / totalSessions) * 100) : 0;

      const statusBadge = activePlan
        ? activePlan.status === 'completed' || (totalSessions > 0 && doneSessions >= totalSessions)
          ? 'Complete'
          : activePlan.status === 'active'
            ? 'Active'
            : 'Saved'
        : goalLogs.length > 0
          ? 'Logged'
          : 'Not started';

      return {
        item,
        activePlan,
        sessionsLogged: goalLogs.length,
        doneSessions,
        totalSessions,
        planPct,
        statusBadge,
      };
    });
  }, [plans, workouts, plansById]);

  const activeGoalCardsCount = useMemo(
    () => perGoalCards.filter((c) => c.activePlan?.status === 'active').length,
    [perGoalCards],
  );

  const visibleGoalCards = useMemo(() => {
    if (goalFilter === 'active' && activeGoalCardsCount > 0) {
      return perGoalCards.filter((c) => c.activePlan?.status === 'active');
    }
    return perGoalCards;
  }, [perGoalCards, goalFilter, activeGoalCardsCount]);

  // Selected goal detailed analytics
  const selectedGoal = GOAL_CATALOG_BY_KEY[selectedGoalKey] || GOAL_CATALOG[0];

  const selectedPlans = useMemo(
    () => plans.filter((p) => matchesProgramPlan(p, selectedGoal.key)),
    [plans, selectedGoal.key],
  );
  const selectedActivePlan = useMemo(
    () => selectedPlans.find((p) => p.status === 'active') || selectedPlans[0] || null,
    [selectedPlans],
  );
  const selectedAssessment = useMemo(
    () => findAssessmentForProgram(assessments, selectedGoal.key),
    [assessments, selectedGoal.key],
  );
  const selectedWorkoutsAsc = useMemo(
    () =>
      workouts
        .filter((w) => matchesProgramWorkout(w, selectedGoal.key, plansById))
        .slice()
        .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)),
    [workouts, selectedGoal.key, plansById],
  );

  const startingPerf = useMemo(
    () => formatStartingSummary(selectedGoal.key, selectedAssessment ?? undefined),
    [selectedGoal.key, selectedAssessment],
  );

  const bestLoggedNumeric = useMemo(() => {
    const vals = selectedWorkoutsAsc
      .map(extractBestRepFromWorkout)
      .filter((v): v is number => typeof v === 'number');
    return vals.length > 0 ? Math.max(...vals) : null;
  }, [selectedWorkoutsAsc]);

  const exercisePersonalBests = useMemo(
    () => computeExercisePersonalBests(selectedWorkoutsAsc),
    [selectedWorkoutsAsc],
  );

  const exerciseComparisons = useMemo(
    () => computeExercisePerformanceComparisons(selectedWorkoutsAsc),
    [selectedWorkoutsAsc],
  );

  // Unit-separated chronological series per exercise for interactive performance chart
  const exerciseSeriesList = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        exerciseId: string;
        name: string;
        metricType: 'reps' | 'time' | 'distance';
        unit: string;
        points: { date: string; fullDate: string; value: number; rpe: number }[];
        best: number;
      }
    >();

    for (const w of selectedWorkoutsAsc) {
      const shortDate = new Date(w.createdAt).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      });
      const fullDate = new Date(w.createdAt).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
      for (const ex of w.exercises || []) {
        if (ex.skipped) continue;
        const { metricType, unit } = inferExerciseMetric(ex);
        if (metricType === 'unknown') continue;

        let sessionBest: number | null = null;
        let resolvedUnit = unit;
        for (const s of ex.sets || []) {
          if (!s.completed) continue;
          const val = parseStrictActualValue(s.actualReps, s.actualValue);
          if (val === null) continue;
          if (metricType === 'reps' && !Number.isInteger(val)) continue;
          if (sessionBest === null || val > sessionBest) {
            sessionBest = val;
            resolvedUnit = s.unit || unit;
          }
        }
        if (sessionBest === null) continue;
        const key = `${ex.exerciseId}::${metricType}`;
        const existing = map.get(key);
        if (!existing) {
          map.set(key, {
            key,
            exerciseId: ex.exerciseId,
            name: ex.name,
            metricType,
            unit: resolvedUnit,
            points: [{ date: shortDate, fullDate, value: sessionBest, rpe: w.feedback.difficultyRpe }],
            best: sessionBest,
          });
        } else {
          existing.points.push({
            date: shortDate,
            fullDate,
            value: sessionBest,
            rpe: w.feedback.difficultyRpe,
          });
          if (sessionBest > existing.best) existing.best = sessionBest;
        }
      }
    }

    return Array.from(map.values()).sort(
      (a, b) => b.points.length - a.points.length || a.name.localeCompare(b.name),
    );
  }, [selectedWorkoutsAsc]);

  const activeExerciseSeries = useMemo(() => {
    if (exerciseSeriesList.length === 0) return null;
    if (selectedExerciseSeriesKey) {
      const match = exerciseSeriesList.find((s) => s.key === selectedExerciseSeriesKey);
      if (match) return match;
    }
    return exerciseSeriesList[0];
  }, [exerciseSeriesList, selectedExerciseSeriesKey]);

  const goalConsistency = useMemo(
    () => computeGoalConsistency(selectedWorkoutsAsc, selectedActivePlan),
    [selectedWorkoutsAsc, selectedActivePlan],
  );

  const pendingAdaptationEntry = useMemo<{
    planId: string;
    weekNumber: number;
    day: PlanDay;
  } | null>(() => {
    if (!selectedActivePlan) return null;
    for (const wk of selectedActivePlan.weeks) {
      for (const d of wk.days) {
        if (!d.completed && d.pendingAdaptation && d.pendingAdaptation.recommendedChanges.length > 0) {
          return { planId: selectedActivePlan.id, weekNumber: wk.weekNumber, day: d };
        }
      }
    }
    return null;
  }, [selectedActivePlan]);

  const reassessmentConfig = useMemo(
    () => getReassessmentConfig(selectedGoal.key),
    [selectedGoal.key],
  );

  const reassessmentHistory = useMemo(
    () => extractReassessmentHistory(assessments, selectedGoal.key),
    [assessments, selectedGoal.key],
  );

  const baselineMetric = useMemo(
    () => extractBaselineMetricValue(selectedGoal.key, selectedAssessment),
    [selectedGoal.key, selectedAssessment],
  );

  const reassessmentDue = useMemo(
    () =>
      getReassessmentDueStatus({
        plan: selectedActivePlan,
        history: reassessmentHistory,
      }),
    [selectedActivePlan, reassessmentHistory],
  );

  const reassessmentComparison = useMemo(
    () =>
      compareReassessmentToBaseline({
        latest: reassessmentHistory[0] ?? null,
        previous: reassessmentHistory[1] ?? null,
        baselineValue: baselineMetric.value,
        unit: reassessmentConfig.unit,
      }),
    [reassessmentHistory, baselineMetric.value, reassessmentConfig.unit],
  );

  const handleSaveReassessment = async (e: React.FormEvent) => {
    e.preventDefault();
    setReassessError(null);
    setReassessSavedMsg(null);

    const parsedPrimary = Number(reassessPrimary.trim());
    if (
      reassessPrimary.trim() === '' ||
      !Number.isFinite(parsedPrimary) ||
      (reassessmentConfig.unit === 'reps' && !Number.isInteger(parsedPrimary)) ||
      parsedPrimary < reassessmentConfig.min ||
      parsedPrimary > reassessmentConfig.max
    ) {
      setReassessError(
        `Enter a valid ${reassessmentConfig.unit === 'reps' ? 'whole ' : ''}number between ${reassessmentConfig.min} and ${reassessmentConfig.max} ${reassessmentConfig.unit}.`,
      );
      return;
    }

    let parsedSecondary: number | undefined;
    if (reassessmentConfig.secondaryLabel && reassessSecondary.trim() !== '') {
      const n = Number(reassessSecondary.trim());
      const min = reassessmentConfig.secondaryMin ?? 0;
      const max = reassessmentConfig.secondaryMax ?? 600;
      if (!Number.isFinite(n) || n < min || n > max) {
        setReassessError(
          `Enter a valid ${reassessmentConfig.secondaryLabel.toLowerCase()} between ${min} and ${max} ${reassessmentConfig.secondaryUnit || ''}.`,
        );
        return;
      }
      parsedSecondary = n;
    }

    setReassessSaving(true);
    try {
      const record = buildReassessmentRecord({
        programKey: selectedGoal.key,
        durationMonths: selectedActivePlan?.durationMonths ?? 1,
        actualValue: parsedPrimary,
        secondaryValue: parsedSecondary,
        functionalComfort: reassessmentConfig.isFunctionalSupport ? reassessComfort : undefined,
        notes: reassessNotes,
        baselineAssessmentId: selectedAssessment?.id,
        recordSource: 'local',
      });
      const result = await saveAssessment(record);
      setReassessPrimary('');
      setReassessSecondary('');
      setReassessNotes('');
      setShowReassessForm(false);
      setReassessSavedMsg(
        user
          ? result.syncedToCloud
            ? 'Check-in saved and synced.'
            : 'Check-in saved on this device and queued to sync.'
          : 'Check-in saved on this device.',
      );
    } catch {
      setReassessError('Could not save your check-in. Please try again.');
    } finally {
      setReassessSaving(false);
    }
  };

  const latestPerfDisplay = useMemo(() => {
    if (selectedWorkoutsAsc.length === 0) return '—';
    const latest = selectedWorkoutsAsc[selectedWorkoutsAsc.length - 1];
    if (selectedGoal.isNumeric) {
      const latestRep = extractBestRepFromWorkout(latest);
      if (latestRep !== null) return `${latestRep} ${selectedGoal.unit || 'reps'}`;
    }
    const avgRpe =
      Math.round(
        (selectedWorkoutsAsc.reduce((s, w) => s + (w.feedback.difficultyRpe || 0), 0) /
          selectedWorkoutsAsc.length) *
          10,
      ) / 10;
    return `RPE ${avgRpe} avg`;
  }, [selectedGoal, selectedWorkoutsAsc]);

  const personalBestSummary = useMemo(() => {
    if (selectedGoal.isNumeric && bestLoggedNumeric !== null) {
      return {
        value: `${bestLoggedNumeric} ${selectedGoal.unit || 'reps'}`,
        sub: 'Best rep set',
      };
    }
    if (exercisePersonalBests.length > 0) {
      const top = exercisePersonalBests[0];
      return {
        value: formatMetricValue(top.bestValue, top.metricType, top.unit),
        sub: top.name,
      };
    }
    return { value: '—', sub: 'No logs yet' };
  }, [selectedGoal, bestLoggedNumeric, exercisePersonalBests]);

  const targetText = useMemo(() => {
    const rawTarget = selectedAssessment?.answers?.targetPerformance;
    if (rawTarget) {
      const label = resolveOptionLabel(selectedGoal.key, 'targetPerformance', rawTarget);
      if (label) return label;
    }
    if (selectedActivePlan?.targetFocus) return selectedActivePlan.targetFocus;
    return null;
  }, [selectedAssessment, selectedGoal.key, selectedActivePlan]);

  // Honest target progress percentage
  const targetProgress = useMemo(() => {
    const planTotal = selectedActivePlan
      ? selectedActivePlan.weeks.reduce((s, w) => s + w.days.length, 0)
      : 0;
    const planDone = selectedActivePlan
      ? selectedActivePlan.weeks.reduce((s, w) => s + w.days.filter((d) => d.completed).length, 0)
      : 0;
    const planPct = planTotal > 0 ? Math.round((planDone / planTotal) * 100) : 0;

    if (selectedGoal.isNumeric && startingPerf.numericStart !== null && targetText) {
      const targetNum = extractFirstNumber(targetText);
      const currentNum = bestLoggedNumeric ?? startingPerf.numericStart;
      if (targetNum !== null && targetNum > startingPerf.numericStart) {
        const rawPct =
          ((currentNum - startingPerf.numericStart) / (targetNum - startingPerf.numericStart)) *
          100;
        const pct = Math.max(0, Math.min(100, Math.round(rawPct)));
        return {
          pct,
          caption: `${currentNum} of ${targetNum} ${selectedGoal.unit || 'reps'} (started at ${startingPerf.numericStart})`,
          mode: 'numeric' as const,
        };
      }
    }

    if (planTotal > 0) {
      return {
        pct: planPct,
        caption: `${planDone} of ${planTotal} planned sessions completed`,
        mode: 'plan' as const,
      };
    }

    return null;
  }, [selectedActivePlan, selectedGoal, startingPerf.numericStart, targetText, bestLoggedNumeric]);

  const trendData = useMemo(
    () =>
      selectedWorkoutsAsc.map((w) => ({
        date: new Date(w.createdAt).toLocaleDateString(undefined, {
          month: 'short',
          day: 'numeric',
        }),
        rpe: w.feedback.difficultyRpe,
        bestRep: extractBestRepFromWorkout(w),
      })),
    [selectedWorkoutsAsc],
  );

  const handleSelectGoal = (key: AssessmentProgramKey) => {
    setSelectedGoalKey(key);
    setSelectedExerciseSeriesKey(null);
    setDecisionFeedback(null);
    setReassessSavedMsg(null);
    setReassessError(null);
    setShowReassessForm(false);
    // Gentle scroll on mobile only if detail card is below the fold
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      window.setTimeout(() => {
        detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6 min-w-0 -mx-4 px-4 -mt-5 pt-3 pb-4 sm:mx-0 sm:px-0 sm:mt-0 sm:pt-0 sm:pb-0 bg-gradient-to-b from-[#101B3D]/[0.07] via-[#087F73]/[0.03] to-transparent dark:from-[#101B3D]/65 dark:via-[#087F73]/14 dark:to-transparent sm:bg-none w-[calc(100%+2rem)] sm:w-full">
      {/* Section 1: Deep Navy -> Emerald Performance Overview Hero + Compact KPI Cards */}
      <section
        aria-labelledby="progress-overview-heading"
        className="rounded-[22px] sm:rounded-[26px] bg-gradient-to-br from-[#101B3D] via-[#13294B] to-[#087F73] text-white p-4 sm:p-6 shadow-[0_14px_30px_-14px_rgba(16,27,61,0.5)] dark:shadow-[0_16px_34px_-14px_rgba(0,0,0,0.7)] space-y-4"
      >
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="w-2 h-2 rounded-full bg-[#FF795B]" />
              <span className="text-[10.5px] sm:text-xs font-bold uppercase tracking-[0.12em] text-[#FFB39F]">
                Performance Overview
              </span>
            </div>
            <h1
              id="progress-overview-heading"
              className="font-display text-2xl sm:text-[28px] font-extrabold tracking-tight text-white leading-tight"
            >
              Progress
            </h1>
          </div>
          <p className="text-xs font-semibold text-white/85 tabular-nums inline-flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-[#5EEAD4]" aria-hidden="true" />
            <span>
              {totalMinutes} min trained
              {activeDaysTotal > 0 ? ` · ${activeDaysTotal} active ${activeDaysTotal === 1 ? 'day' : 'days'}` : ''}
            </span>
          </p>
        </div>

        {/* 3 Compact, Visually Distinctive KPI Cards */}
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <div className="rounded-2xl bg-white/10 backdrop-blur-sm border border-white/15 p-2.5 sm:p-4 flex flex-col justify-between gap-2 min-w-0">
            <div className="flex items-center justify-between gap-1.5">
              <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-[#0B927A]/35 text-[#6EE7B7] flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
              </span>
              <p className="font-mono text-2xl sm:text-3xl font-extrabold text-white tabular-nums leading-none">
                {workouts.length}
              </p>
            </div>
            <span className="text-[11px] sm:text-xs font-semibold text-white/85 leading-tight">
              Completed
            </span>
          </div>

          <div className="rounded-2xl bg-white/10 backdrop-blur-sm border border-white/15 p-2.5 sm:p-4 flex flex-col justify-between gap-2 min-w-0">
            <div className="flex items-center justify-between gap-1.5">
              <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-[#FF795B]/30 text-[#FFB39F] flex items-center justify-center shrink-0">
                <Flame className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
              </span>
              <p className="font-mono text-2xl sm:text-3xl font-extrabold text-white tabular-nums leading-none">
                {sessionsThisWeek}
              </p>
            </div>
            <span className="text-[11px] sm:text-xs font-semibold text-white/85 leading-tight">
              Last 7 Days
            </span>
          </div>

          <div className="rounded-2xl bg-white/10 backdrop-blur-sm border border-white/15 p-2.5 sm:p-4 flex flex-col justify-between gap-2 min-w-0">
            <div className="flex items-center justify-between gap-1.5">
              <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-[#3867F5]/35 text-[#93B4FF] flex items-center justify-center shrink-0">
                <CalendarDays className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
              </span>
              <p className="font-mono text-2xl sm:text-3xl font-extrabold text-white tabular-nums leading-none">
                {sessionsThisMonth}
              </p>
            </div>
            <span className="text-[11px] sm:text-xs font-semibold text-white/85 leading-tight">
              This Month
            </span>
          </div>
        </div>
      </section>

      {/* Section 2: Weekly / Monthly Activity Chart */}
      <section
        aria-labelledby="activity-chart-heading"
        className="rounded-[22px] bg-white dark:bg-[#111C33] border border-[#101B3D]/10 dark:border-white/10 p-4 sm:p-5 space-y-4 shadow-[0_6px_20px_-10px_rgba(16,27,61,0.18)] dark:shadow-[0_8px_24px_-10px_rgba(0,0,0,0.5)] overflow-hidden"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-[#087F73]/12 dark:bg-[#087F73]/25 text-[#087F73] dark:text-[#5EEAD4] flex items-center justify-center shrink-0">
              <Activity className="w-4 h-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id="activity-chart-heading"
                className="font-display text-base sm:text-lg font-bold text-[#101B3D] dark:text-white leading-tight"
              >
                {activityPeriod === 'weekly' ? 'Weekly Activity' : 'Monthly Activity'}
              </h2>
              <p className="text-[11px] sm:text-xs text-[#4A5A78] dark:text-slate-300 tabular-nums">
                {workouts.length === 0
                  ? 'Last 6 ' + (activityPeriod === 'weekly' ? 'weeks' : 'months')
                  : `${activeBucketCount} active ${activityPeriod === 'weekly' ? (activeBucketCount === 1 ? 'week' : 'weeks') : activeBucketCount === 1 ? 'month' : 'months'} · Peak ${maxActivityCount}`}
              </p>
            </div>
          </div>

          <div
            role="group"
            aria-label="Activity timeframe"
            className="inline-flex p-1 rounded-full bg-[#E9EEF2] dark:bg-[#192845]"
          >
            {(['weekly', 'monthly'] as ActivityPeriod[]).map((period) => {
              const active = activityPeriod === period;
              return (
                <button
                  key={period}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setActivityPeriod(period)}
                  className={`min-h-[34px] px-3.5 rounded-full text-xs font-semibold capitalize transition-all cursor-pointer ${
                    active
                      ? 'bg-[#087F73] text-white shadow-sm shadow-[#087F73]/30'
                      : 'text-[#334361] dark:text-slate-300 hover:text-[#101B3D] dark:hover:text-white'
                  }`}
                >
                  {period}
                </button>
              );
            })}
          </div>
        </div>

        <div
          className="w-full min-w-0"
          role="img"
          aria-label={`${activityPeriod === 'weekly' ? 'Weekly' : 'Monthly'} activity chart: ${activityBuckets.map((b) => `${b.label}: ${b.sessions}`).join(', ')}`}
        >
          {workouts.length === 0 ? (
            <div className="rounded-2xl bg-gradient-to-br from-[#101B3D]/[0.05] via-[#087F73]/[0.05] to-[#16A6A0]/[0.06] dark:from-[#16233D] dark:via-[#12263F] dark:to-[#0C2E31] border border-[#101B3D]/8 dark:border-white/10 p-4 sm:p-5 flex flex-col items-center text-center gap-3">
              {/* Honest zero-baseline axis guide with real bucket labels (never fake data) */}
              <div className="w-full max-w-md pt-1">
                <div className="grid grid-cols-6 gap-2 sm:gap-3 items-end h-14 border-b border-dashed border-[#101B3D]/20 dark:border-white/15 pb-1.5">
                  {activityBuckets.map((bucket) => (
                    <div key={bucket.label} className="flex flex-col items-center justify-end gap-1">
                      <span className="h-1.5 w-6 sm:w-8 rounded-full bg-[#101B3D]/12 dark:bg-white/15" />
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-6 gap-2 sm:gap-3 pt-1.5">
                  {activityBuckets.map((bucket) => (
                    <span
                      key={bucket.label}
                      className="text-[10px] font-medium text-[#52627E] dark:text-slate-400 truncate text-center"
                    >
                      {bucket.label}
                    </span>
                  ))}
                </div>
              </div>

              <div className="space-y-1 max-w-sm">
                <p className="font-display text-sm sm:text-[15px] font-bold text-[#101B3D] dark:text-white">
                  No workouts logged yet
                </p>
                <p className="text-xs text-[#4A5A78] dark:text-slate-300 leading-relaxed">
                  Complete your first session to light up your {activityPeriod} activity chart.
                </p>
              </div>
            </div>
          ) : (
            <div className="h-48 sm:h-56 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={activityBuckets} margin={{ left: -16, right: 8, top: 10, bottom: 0 }}>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="rgba(16, 27, 61, 0.12)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: 'var(--kc-chart-axis)' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    domain={[0, Math.max(2, maxActivityCount)]}
                    tick={{ fontSize: 11, fill: 'var(--kc-chart-axis)' }}
                    axisLine={false}
                    tickLine={false}
                    width={32}
                  />
                  <Tooltip
                    content={<ChartTooltip />}
                    cursor={{ fill: 'rgba(8, 127, 115, 0.10)', radius: 8 }}
                  />
                  <Bar dataKey="sessions" name="Workouts" radius={[8, 8, 2, 2]} maxBarSize={42} isAnimationActive={false}>
                    {activityBuckets.map((entry) => (
                      <Cell
                        key={entry.label}
                        fill={
                          entry.sessions === 0
                            ? 'rgba(148, 163, 184, 0.28)'
                            : entry.sessions === maxActivityCount
                              ? '#FF795B'
                              : '#087F73'
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {workouts.length > 0 && (
          <details className="pt-2 border-t border-slate-200/80 dark:border-white/10 text-xs">
            <summary className="cursor-pointer py-1.5 font-semibold text-[#087F73] dark:text-[#5EEAD4]">
              View {activityPeriod} breakdown
            </summary>
            <div className="mt-2 grid grid-cols-2 sm:grid-cols-3 gap-2 tabular-nums">
              {activityBuckets.map((b) => (
                <div
                  key={b.label}
                  className={`flex items-center justify-between rounded-xl px-3 py-2 border ${
                    b.sessions > 0
                      ? 'bg-[#087F73]/10 dark:bg-[#087F73]/20 border-[#087F73]/25 text-[#101B3D] dark:text-white'
                      : 'bg-slate-100/80 dark:bg-[#16233D] border-transparent text-[#52627E] dark:text-slate-400'
                  }`}
                >
                  <span>{b.label}</span>
                  <span className="font-mono font-bold">{b.sessions}</span>
                </div>
              ))}
            </div>
          </details>
        )}
      </section>

      {/* Section 2B: Interactive Monthly Activity Calendar */}
      <ActivityCalendar workouts={workouts} plans={plans} />

      {/* Section 3: Individual Goal Progress — SAME GoalCard Visual Language as Home */}
      <section aria-labelledby="individual-goal-progress-heading" className="space-y-3 sm:space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-baseline gap-2.5 min-w-0">
            <h2
              id="individual-goal-progress-heading"
              className="font-display text-lg sm:text-2xl font-bold tracking-tight text-[#101B3D] dark:text-white"
            >
              Goal Progress
            </h2>
            <span className="text-xs font-semibold text-[#4A5A78] dark:text-[#9DB2CE] tabular-nums shrink-0">
              {visibleGoalCards.length} {visibleGoalCards.length === 1 ? 'goal' : 'goals'}
            </span>
          </div>

          {activeGoalCardsCount > 0 && (
            <div
              role="group"
              aria-label="Filter goals"
              className="inline-flex p-1 rounded-full bg-[#E9EEF2] dark:bg-[#192845]"
            >
              {(
                [
                  { id: 'all', label: `All (${GOAL_CATALOG.length})` },
                  { id: 'active', label: `Active (${activeGoalCardsCount})` },
                ] as const
              ).map((opt) => {
                const active = goalFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setGoalFilter(opt.id)}
                    className={`min-h-[32px] px-3 rounded-full text-[11px] font-semibold transition-all cursor-pointer tabular-nums ${
                      active
                        ? 'bg-[#087F73] text-white shadow-sm'
                        : 'text-[#334361] dark:text-slate-300 hover:text-[#101B3D] dark:hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div
          className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-4"
          role="group"
          aria-label="Choose goal to inspect progress"
        >
          {visibleGoalCards.map(
            ({ item, activePlan, sessionsLogged, doneSessions, totalSessions, planPct, statusBadge }) => {
              const selected = item.key === selectedGoalKey;
              const footerLabel = activePlan
                ? `${doneSessions}/${totalSessions} planned`
                : sessionsLogged > 0
                  ? `${sessionsLogged} logged`
                  : '0 sessions';
              const description = activePlan
                ? `${sessionsLogged} session${sessionsLogged === 1 ? '' : 's'} logged`
                : item.subtitle;

              return (
                <GoalCard
                  key={item.key}
                  item={item}
                  badgeLabel={statusBadge}
                  description={description}
                  footerLabel={footerLabel}
                  highlighted={selected}
                  progressPercent={activePlan ? planPct : undefined}
                  ariaPressed={selected}
                  onClick={() => handleSelectGoal(item.key)}
                />
              );
            },
          )}
        </div>
      </section>

      {/* Section 4: Selected Goal Detail Dashboard */}
      <section
        ref={detailRef}
        aria-label={`${selectedGoal.title} detailed progress`}
        className="rounded-[22px] bg-white dark:bg-[#111C33] border border-[#101B3D]/10 dark:border-white/10 shadow-[0_8px_24px_-12px_rgba(16,27,61,0.22)] dark:shadow-[0_10px_28px_-12px_rgba(0,0,0,0.6)] overflow-hidden scroll-mt-20"
      >
        {/* Goal-colored photographic detail header */}
        <div
          className="relative px-4 py-4 sm:px-5 sm:py-5 flex items-center gap-3.5 bg-[#101B3D] text-white"
        >
          <div
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-[3px]"
            style={{ backgroundColor: selectedGoal.theme.accentHex }}
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 opacity-30 pointer-events-none"
            style={{
              background: `linear-gradient(120deg, ${selectedGoal.theme.accentHex} 0%, transparent 65%)`,
            }}
          />
          <div
            className={`relative w-12 h-12 sm:w-14 sm:h-14 rounded-xl overflow-hidden shrink-0 ring-2 ring-white/20 ${selectedGoal.theme.fallbackBgClass}`}
          >
            {!detailThumbFailed[selectedGoal.key] && (
              <img
                src={selectedGoal.theme.image}
                alt={`${selectedGoal.title} preview`}
                referrerPolicy="no-referrer"
                onError={() =>
                  setDetailThumbFailed((prev) => ({ ...prev, [selectedGoal.key]: true }))
                }
                className={`w-full h-full object-cover ${selectedGoal.imagePosition || 'object-center'}`}
              />
            )}
          </div>
          <div className="relative min-w-0 flex-1">
            <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-white/75">
              Goal Details
            </p>
            <h3 className="font-display text-lg sm:text-xl font-extrabold text-white leading-tight truncate">
              {selectedGoal.title}
            </h3>
            <p className="text-xs text-white/80 tabular-nums mt-0.5">
              {selectedWorkoutsAsc.length} completed{' '}
              {selectedWorkoutsAsc.length === 1 ? 'workout' : 'workouts'}
              {selectedActivePlan ? ` · ${selectedActivePlan.durationMonths} mo plan` : ''}
            </p>
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-5">
          {/* Pending AI / Safety Recommendation (user-controlled Accept/Decline) */}
          {pendingAdaptationEntry && pendingAdaptationEntry.day.pendingAdaptation && (
            <div className="rounded-2xl border border-[#087F73]/35 bg-gradient-to-br from-[#087F73]/10 to-[#101B3D]/[0.04] dark:from-[#087F73]/20 dark:to-[#101B3D]/50 p-3.5 sm:p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Sparkles className="w-4 h-4 text-[#087F73] dark:text-[#5EEAD4] shrink-0" aria-hidden="true" />
                  <p className="text-xs font-bold text-[#101B3D] dark:text-white truncate">
                    Suggested update for {pendingAdaptationEntry.day.title}
                  </p>
                </div>
                <span className="text-[11px] font-semibold text-[#087F73] dark:text-[#5EEAD4] shrink-0">
                  {pendingAdaptationEntry.day.pendingAdaptation.source === 'ai'
                    ? 'AI Coach'
                    : 'Safety Engine'}
                </span>
              </div>
              <p className="text-sm font-bold text-[#101B3D] dark:text-white">
                {pendingAdaptationEntry.day.pendingAdaptation.headline}
              </p>
              <p className="text-xs text-[#4A5A78] dark:text-slate-300 leading-relaxed">
                {pendingAdaptationEntry.day.pendingAdaptation.explanation}
              </p>
              <ul className="space-y-1.5 text-xs text-[#101B3D] dark:text-slate-100">
                {pendingAdaptationEntry.day.pendingAdaptation.recommendedChanges.map((change) => {
                  const base = pendingAdaptationEntry.day.exercises.find(
                    (ex) => ex.exerciseId === change.exerciseId,
                  );
                  const exName = getExerciseById(change.exerciseId)?.name || change.exerciseId;
                  return (
                    <li
                      key={change.exerciseId}
                      className="rounded-xl bg-white/85 dark:bg-[#0D172B]/80 border border-[#101B3D]/8 dark:border-white/10 px-3 py-2 tabular-nums"
                    >
                      <span className="font-semibold">{exName}:</span>{' '}
                      {base ? `${base.sets} → ${change.newSets} sets` : `${change.newSets} sets`} ·{' '}
                      {change.newReps} · {change.newRestSeconds}s rest
                    </li>
                  );
                })}
              </ul>
              {pendingAdaptationEntry.day.pendingAdaptation.seekProfessionalAdvice && (
                <p className="text-[11px] text-amber-800 dark:text-amber-300 font-medium">
                  Pain was noted — consider consulting a qualified professional before raising workload.
                </p>
              )}
              <div className="flex flex-col sm:flex-row gap-2 pt-1">
                <button
                  type="button"
                  disabled={decisionBusy}
                  onClick={async () => {
                    setDecisionBusy(true);
                    setDecisionFeedback(null);
                    const ok = await acceptPendingAdaptation(
                      pendingAdaptationEntry.planId,
                      pendingAdaptationEntry.weekNumber,
                      pendingAdaptationEntry.day.id,
                    );
                    if (ok) {
                      setDecisionFeedback(
                        `Applied update to ${pendingAdaptationEntry.day.title}. Completed logs remain unchanged.`,
                      );
                    }
                    setDecisionBusy(false);
                  }}
                  className="flex-1 min-h-[42px] px-4 rounded-xl bg-[#087F73] hover:bg-[#0A9688] text-white text-xs font-semibold transition-colors disabled:opacity-60 cursor-pointer"
                >
                  Accept change
                </button>
                <button
                  type="button"
                  disabled={decisionBusy}
                  onClick={async () => {
                    setDecisionBusy(true);
                    setDecisionFeedback(null);
                    const ok = await declinePendingAdaptation(
                      pendingAdaptationEntry.planId,
                      pendingAdaptationEntry.weekNumber,
                      pendingAdaptationEntry.day.id,
                    );
                    if (ok) {
                      setDecisionFeedback(
                        `Kept the original plan for ${pendingAdaptationEntry.day.title}.`,
                      );
                    }
                    setDecisionBusy(false);
                  }}
                  className="flex-1 min-h-[42px] px-4 rounded-xl bg-white dark:bg-[#16233D] border border-[#101B3D]/15 dark:border-white/15 text-[#101B3D] dark:text-white text-xs font-semibold hover:bg-slate-50 dark:hover:bg-[#1E2F52] transition-colors disabled:opacity-60 cursor-pointer"
                >
                  Decline
                </button>
              </div>
            </div>
          )}

          {decisionFeedback && (
            <p className="rounded-xl bg-[#087F73]/10 dark:bg-[#087F73]/20 border border-[#087F73]/25 px-3.5 py-2.5 text-xs font-semibold text-[#087F73] dark:text-[#5EEAD4]">
              {decisionFeedback}
            </p>
          )}

          {/* 4-Metric Goal Snapshot: Starting / Latest / Target / Personal Best */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="rounded-2xl bg-[#F4F7FA] dark:bg-[#16233D] border border-[#101B3D]/8 dark:border-white/10 p-3 flex flex-col justify-between gap-2 min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="w-7 h-7 rounded-lg bg-[#101B3D]/10 dark:bg-white/10 text-[#101B3D] dark:text-white flex items-center justify-center shrink-0">
                  <Flag className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <span className="text-[10.5px] font-bold uppercase tracking-wide text-[#52627E] dark:text-slate-400">
                  Starting
                </span>
              </div>
              <p className="font-display text-sm sm:text-base font-bold text-[#101B3D] dark:text-white tabular-nums leading-snug break-words">
                {startingPerf.display}
              </p>
            </div>

            <div className="rounded-2xl bg-[#F4F7FA] dark:bg-[#16233D] border border-[#101B3D]/8 dark:border-white/10 p-3 flex flex-col justify-between gap-2 min-w-0">
              <div className="flex items-center gap-1.5">
                <span
                  className="w-7 h-7 rounded-lg text-white flex items-center justify-center shrink-0"
                  style={{ backgroundColor: selectedGoal.theme.accentHex }}
                >
                  <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <span className="text-[10.5px] font-bold uppercase tracking-wide text-[#52627E] dark:text-slate-400">
                  Latest
                </span>
              </div>
              <p
                className={`font-display text-sm sm:text-base font-bold tabular-nums leading-snug ${selectedGoal.theme.accentTextClass}`}
              >
                {latestPerfDisplay}
              </p>
            </div>

            <div className="rounded-2xl bg-[#F4F7FA] dark:bg-[#16233D] border border-[#101B3D]/8 dark:border-white/10 p-3 flex flex-col justify-between gap-2 min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="w-7 h-7 rounded-lg bg-[#087F73]/15 dark:bg-[#087F73]/30 text-[#087F73] dark:text-[#5EEAD4] flex items-center justify-center shrink-0">
                  <Target className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <span className="text-[10.5px] font-bold uppercase tracking-wide text-[#52627E] dark:text-slate-400">
                  Target
                </span>
              </div>
              <p className="font-display text-xs sm:text-sm font-bold text-[#101B3D] dark:text-white leading-snug line-clamp-2">
                {targetText || 'Not set yet'}
              </p>
            </div>

            <div className="rounded-2xl bg-[#E5A52B]/12 dark:bg-[#E5A52B]/18 border border-[#E5A52B]/35 p-3 flex flex-col justify-between gap-2 min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="w-7 h-7 rounded-lg bg-[#E5A52B]/25 text-[#9A6700] dark:text-[#FCD06B] flex items-center justify-center shrink-0">
                  <Award className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <span className="text-[10.5px] font-bold uppercase tracking-wide text-[#9A6700] dark:text-[#FCD06B]">
                  Personal Best
                </span>
              </div>
              <div className="min-w-0">
                <p className="font-display text-sm sm:text-base font-extrabold text-[#7A5100] dark:text-[#FDE68A] tabular-nums leading-snug">
                  {personalBestSummary.value}
                </p>
                {personalBestSummary.sub && (
                  <p className="text-[10.5px] text-[#7A5100]/80 dark:text-[#FCD06B]/80 truncate">
                    {personalBestSummary.sub}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Target Progress Bar (when honest percentage exists) */}
          {targetProgress && (
            <div className="rounded-2xl bg-[#F4F7FA] dark:bg-[#16233D] border border-[#101B3D]/8 dark:border-white/10 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="font-semibold text-[#101B3D] dark:text-white">
                  {targetProgress.mode === 'numeric' ? 'Progress to target' : 'Programme completion'}
                </span>
                <span
                  className={`font-mono font-bold tabular-nums shrink-0 ${selectedGoal.theme.accentTextClass}`}
                >
                  {targetProgress.pct}%
                </span>
              </div>
              <div
                role="progressbar"
                aria-valuenow={targetProgress.pct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`${selectedGoal.title} target progress`}
                className="h-2 w-full rounded-full bg-[#101B3D]/10 dark:bg-white/10 overflow-hidden"
              >
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${targetProgress.pct}%`,
                    backgroundColor: selectedGoal.theme.accentHex,
                  }}
                />
              </div>
              <p className="text-[11px] text-[#52627E] dark:text-slate-400 tabular-nums">
                {targetProgress.caption}
              </p>
            </div>
          )}

          {/* Exercise-Specific Performance Graph */}
          {exerciseSeriesList.length > 0 && activeExerciseSeries && (
            <div className="space-y-3 pt-2 border-t border-slate-200/80 dark:border-white/10">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wide text-[#3A4A6B] dark:text-[#9DB2CE]">
                  Exercise Performance Trend
                </h4>
                <span className="text-[11px] font-semibold text-[#087F73] dark:text-[#5EEAD4] tabular-nums">
                  Best: {formatMetricValue(activeExerciseSeries.best, activeExerciseSeries.metricType, activeExerciseSeries.unit)}
                </span>
              </div>

              <div
                className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1"
                role="group"
                aria-label="Choose exercise performance chart"
              >
                {exerciseSeriesList.map((series) => {
                  const selected = series.key === activeExerciseSeries.key;
                  return (
                    <button
                      key={series.key}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setSelectedExerciseSeriesKey(series.key)}
                      className={`min-h-[32px] px-3 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer border ${
                        selected
                          ? 'bg-[#101B3D] text-white border-[#101B3D]'
                          : 'bg-[#F4F7FA] dark:bg-[#16233D] text-[#334361] dark:text-slate-300 border-[#101B3D]/10 dark:border-white/10 hover:border-[#087F73]/50'
                      }`}
                    >
                      {series.name}
                    </button>
                  );
                })}
              </div>

              {activeExerciseSeries.points.length >= 2 ? (
                <div
                  className="h-44 sm:h-48 w-full min-w-0"
                  role="img"
                  aria-label={`${activeExerciseSeries.name} trend across ${activeExerciseSeries.points.length} logged sessions (${activeExerciseSeries.unit})`}
                >
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={activeExerciseSeries.points}
                      margin={{ left: 0, right: 14, top: 8, bottom: 0 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="rgba(16, 27, 61, 0.12)"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="date"
                        padding={{ left: 16, right: 16 }}
                        tick={{ fontSize: 11, fill: 'var(--kc-chart-axis)' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fontSize: 11, fill: 'var(--kc-chart-axis)' }}
                        axisLine={false}
                        tickLine={false}
                        width={36}
                        allowDecimals={activeExerciseSeries.metricType === 'distance'}
                      />
                      <Tooltip content={<ChartTooltip />} />
                      <Line
                        type="monotone"
                        dataKey="value"
                        name={`${activeExerciseSeries.name} (${activeExerciseSeries.unit})`}
                        stroke={selectedGoal.theme.accentHex}
                        strokeWidth={2.5}
                        dot={{ r: 3.5, fill: selectedGoal.theme.accentHex }}
                        activeDot={{ r: 5.5, fill: '#FF795B' }}
                        isAnimationActive={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="rounded-xl bg-[#F4F7FA] dark:bg-[#16233D] border border-dashed border-[#101B3D]/15 dark:border-white/15 px-3.5 py-3 text-xs text-[#4A5A78] dark:text-slate-300">
                  Logged once ({formatMetricValue(activeExerciseSeries.points[0].value, activeExerciseSeries.metricType, activeExerciseSeries.unit)} on{' '}
                  {activeExerciseSeries.points[0].fullDate}). Log one more session to chart your trend.
                </div>
              )}
            </div>
          )}

          {/* Effort Trend Chart (when 2+ sessions are logged) */}
          {trendData.length >= 2 && (
            <div className="space-y-2 pt-2 border-t border-slate-200/80 dark:border-white/10">
              <h4 className="text-xs font-bold uppercase tracking-wide text-[#3A4A6B] dark:text-[#9DB2CE]">
                Session Effort Trend (RPE)
              </h4>
              <div
                className="h-36 w-full min-w-0"
                role="img"
                aria-label={`${selectedGoal.title} session effort trend across ${trendData.length} workouts`}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trendData} margin={{ left: 0, right: 14, top: 8, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(16, 27, 61, 0.12)" vertical={false} />
                    <XAxis
                      dataKey="date"
                      padding={{ left: 16, right: 16 }}
                      tick={{ fontSize: 11, fill: 'var(--kc-chart-axis)' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[1, 10]}
                      tick={{ fontSize: 11, fill: 'var(--kc-chart-axis)' }}
                      axisLine={false}
                      tickLine={false}
                      width={36}
                    />
                    <Tooltip content={<ChartTooltip />} />
                    <Line
                      type="monotone"
                      dataKey="rpe"
                      name="Effort (RPE)"
                      stroke="#087F73"
                      strokeWidth={2.2}
                      dot={{ r: 3, fill: '#087F73' }}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Recent Consistency Summary */}
          {(selectedWorkoutsAsc.length > 0 || selectedActivePlan) && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#4A5A78] dark:text-slate-300 tabular-nums border-t border-slate-200/80 dark:border-white/10 pt-3.5">
              <span>
                Last 14d:{' '}
                <strong className="text-[#101B3D] dark:text-white">
                  {goalConsistency.last14DaysLogged}
                </strong>
              </span>
              <span>
                Full:{' '}
                <strong className="text-[#087F73] dark:text-[#5EEAD4]">
                  {goalConsistency.fullCompletedCount}
                </strong>
              </span>
              {goalConsistency.partialCount > 0 && (
                <span>
                  Partial:{' '}
                  <strong className="text-amber-700 dark:text-amber-400">
                    {goalConsistency.partialCount}
                  </strong>
                </span>
              )}
              {goalConsistency.modifiedPainCount > 0 && (
                <span>
                  Pain noted:{' '}
                  <strong className="text-amber-700 dark:text-amber-400">
                    {goalConsistency.modifiedPainCount}
                  </strong>
                </span>
              )}
              {goalConsistency.estimatedMissedSessions > 0 && (
                <span>
                  Missed planned:{' '}
                  <strong className="text-[#101B3D] dark:text-white">
                    {goalConsistency.estimatedMissedSessions}
                  </strong>
                </span>
              )}
            </div>
          )}

          {/* Exercise-specific Previous vs Latest Comparisons */}
          {exerciseComparisons.length > 0 && (
            <div className="space-y-2.5 pt-3 border-t border-slate-200/80 dark:border-white/10">
              <h4 className="text-xs font-bold uppercase tracking-wide text-[#3A4A6B] dark:text-[#9DB2CE]">
                Exercise progress (previous vs. latest)
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 tabular-nums">
                {exerciseComparisons.map((cmp) => {
                  const sign = cmp.delta > 0 ? '+' : '';
                  return (
                    <div
                      key={`${cmp.exerciseId}::${cmp.metricType}`}
                      className="rounded-xl bg-[#F4F7FA] dark:bg-[#16233D] border border-[#101B3D]/8 dark:border-white/10 px-3 py-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-[#101B3D] dark:text-white truncate">
                          {cmp.name}
                        </p>
                        <p className="text-[11px] text-[#52627E] dark:text-slate-400">
                          {formatMetricValue(cmp.previousValue, cmp.metricType, cmp.unit)} →{' '}
                          {formatMetricValue(cmp.latestValue, cmp.metricType, cmp.unit)}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <span
                          className={`font-mono font-bold ${
                            cmp.delta > 0
                              ? 'text-[#087F73] dark:text-[#5EEAD4]'
                              : cmp.delta < 0
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-[#52627E] dark:text-slate-400'
                          }`}
                        >
                          {cmp.delta === 0 ? '0' : `${sign}${cmp.delta}`} {cmp.unit}
                        </span>
                        {cmp.isPersonalBest && (
                          <p className="text-[10px] font-bold text-[#9A6700] dark:text-[#FCD06B]">
                            PB
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Additional Unit-separated Exercise Personal Bests (shown only when >1 record so we don't duplicate the top PB card) */}
          {exercisePersonalBests.length > 1 && (
            <details className="pt-3 border-t border-slate-200/80 dark:border-white/10 text-xs">
              <summary className="cursor-pointer py-1.5 font-bold text-[#101B3D] dark:text-white inline-flex items-center gap-1.5">
                <Award className="w-4 h-4 text-[#E5A52B]" aria-hidden="true" />
                <span>All exercise records ({exercisePersonalBests.length})</span>
              </summary>
              <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2 tabular-nums">
                {exercisePersonalBests.map((pb) => (
                  <div
                    key={`${pb.exerciseId}::${pb.metricType}`}
                    className="flex items-center justify-between gap-2 rounded-xl bg-[#E5A52B]/10 dark:bg-[#E5A52B]/15 border border-[#E5A52B]/25 px-3 py-2"
                  >
                    <span className="text-[#101B3D] dark:text-slate-100 font-medium truncate">
                      {pb.name}
                    </span>
                    <span className="font-mono font-bold text-[#9A6700] dark:text-[#FCD06B] shrink-0">
                      {formatMetricValue(pb.bestValue, pb.metricType, pb.unit)}
                    </span>
                  </div>
                ))}
              </div>
            </details>
          )}

          {/* Periodic Reassessment Check-in */}
          <div className="rounded-2xl bg-[#F4F7FA] dark:bg-[#16233D] border border-[#101B3D]/10 dark:border-white/10 p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-start gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-[#3867F5]/12 dark:bg-[#3867F5]/25 text-[#2451DB] dark:text-[#86A4FF] flex items-center justify-center shrink-0">
                  <ClipboardCheck className="w-4 h-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#101B3D] dark:text-white">
                    {reassessmentConfig.title}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#52627E] dark:text-slate-400">
                    {reassessmentDue.message}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowReassessForm((prev) => !prev);
                  setReassessError(null);
                  setReassessSavedMsg(null);
                }}
                className="min-h-[36px] px-3.5 rounded-full bg-[#087F73] hover:bg-[#0A9688] text-white text-xs font-semibold transition-colors shrink-0 cursor-pointer"
              >
                {showReassessForm ? 'Cancel' : 'Log check-in'}
              </button>
            </div>

            {reassessmentConfig.nonDiagnosticNote && (
              <p className="text-[11px] text-[#52627E] dark:text-slate-400 leading-relaxed">
                {reassessmentConfig.nonDiagnosticNote}
              </p>
            )}

            {reassessmentComparison && (
              <p className="text-xs font-semibold text-[#101B3D] dark:text-white tabular-nums">
                {reassessmentComparison.label}
              </p>
            )}

            {reassessSavedMsg && (
              <p className="text-xs font-semibold text-[#087F73] dark:text-[#5EEAD4]">
                {reassessSavedMsg}
              </p>
            )}

            {showReassessForm && (
              <form onSubmit={handleSaveReassessment} className="space-y-3 pt-2 border-t border-slate-200 dark:border-white/10">
                <p className="text-xs text-[#4A5A78] dark:text-slate-300">
                  {reassessmentConfig.promptCopy}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="block">
                    <span className="text-[11px] font-semibold text-[#101B3D] dark:text-white">
                      {reassessmentConfig.inputLabel} ({reassessmentConfig.unit})
                    </span>
                    <input
                      type="number"
                      min={reassessmentConfig.min}
                      max={reassessmentConfig.max}
                      value={reassessPrimary}
                      onChange={(e) => setReassessPrimary(e.target.value)}
                      placeholder={reassessmentConfig.placeholder}
                      className="mt-1 w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#0E182D] border border-[#101B3D]/15 dark:border-white/15 text-sm text-[#101B3D] dark:text-white"
                      required
                    />
                  </label>

                  {reassessmentConfig.secondaryLabel && (
                    <label className="block">
                      <span className="text-[11px] font-semibold text-[#101B3D] dark:text-white">
                        {reassessmentConfig.secondaryLabel} ({reassessmentConfig.secondaryUnit}) — optional
                      </span>
                      <input
                        type="number"
                        min={reassessmentConfig.secondaryMin ?? 0}
                        max={reassessmentConfig.secondaryMax ?? 600}
                        value={reassessSecondary}
                        onChange={(e) => setReassessSecondary(e.target.value)}
                        placeholder={reassessmentConfig.secondaryPlaceholder}
                        className="mt-1 w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#0E182D] border border-[#101B3D]/15 dark:border-white/15 text-sm text-[#101B3D] dark:text-white"
                      />
                    </label>
                  )}
                </div>

                {reassessmentConfig.isFunctionalSupport && (
                  <label className="block">
                    <span className="text-[11px] font-semibold text-[#101B3D] dark:text-white">
                      How did it feel?
                    </span>
                    <select
                      value={reassessComfort}
                      onChange={(e) => setReassessComfort(e.target.value)}
                      className="mt-1 w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#0E182D] border border-[#101B3D]/15 dark:border-white/15 text-sm text-[#101B3D] dark:text-white"
                    >
                      {REASSESSMENT_COMFORT_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <label className="block">
                  <span className="text-[11px] font-semibold text-[#101B3D] dark:text-white">
                    Notes (optional)
                  </span>
                  <input
                    type="text"
                    maxLength={240}
                    value={reassessNotes}
                    onChange={(e) => setReassessNotes(e.target.value)}
                    placeholder="Energy, tempo, or anything worth noting"
                    className="mt-1 w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#0E182D] border border-[#101B3D]/15 dark:border-white/15 text-sm text-[#101B3D] dark:text-white"
                  />
                </label>

                {reassessError && (
                  <p role="alert" className="text-xs text-amber-700 dark:text-amber-400">
                    {reassessError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={reassessSaving}
                  className="min-h-[42px] px-5 rounded-full bg-[#087F73] hover:bg-[#0A9688] text-white text-xs font-semibold transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {reassessSaving ? 'Saving…' : 'Save check-in'}
                </button>
              </form>
            )}

            {reassessmentHistory.length > 0 && (
              <div className="pt-2 border-t border-slate-200 dark:border-white/10 space-y-1.5">
                {reassessmentHistory.slice(0, 5).map((entry) => (
                  <div
                    key={entry.id}
                    className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums"
                  >
                    <div className="min-w-0">
                      <span className="text-[#4A5A78] dark:text-slate-300">
                        {new Date(entry.createdAt).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })}
                      </span>
                      {entry.comfortLabel && (
                        <span className="text-[11px] text-[#52627E] dark:text-slate-400">
                          {' · '}
                          {entry.comfortLabel}
                        </span>
                      )}
                    </div>
                    <span className="font-mono font-bold text-[#101B3D] dark:text-white shrink-0">
                      {entry.primaryValue !== null ? `${entry.primaryValue} ${entry.unit}` : '—'}
                      {entry.secondaryValue !== null && entry.secondaryUnit
                        ? ` · ${entry.secondaryValue} ${entry.secondaryUnit}`
                        : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Workout History for Selected Goal */}
          <div className="space-y-2.5 pt-3 border-t border-slate-200/80 dark:border-white/10">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-[#087F73] dark:text-[#5EEAD4]" aria-hidden="true" />
              <h4 className="font-display text-sm font-bold text-[#101B3D] dark:text-white">
                Workout History
              </h4>
            </div>

            {selectedWorkoutsAsc.length === 0 ? (
              <div className="rounded-2xl bg-[#F4F7FA] dark:bg-[#16233D] border border-dashed border-[#101B3D]/15 dark:border-white/15 py-6 px-4 text-center space-y-1">
                <p className="text-sm font-semibold text-[#101B3D] dark:text-white">
                  No workouts logged for {selectedGoal.title} yet
                </p>
                <p className="text-xs text-[#52627E] dark:text-slate-400">
                  Your completed sessions, effort ratings, and adaptation notes will appear here.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200/80 dark:divide-white/10">
                {selectedWorkoutsAsc
                  .slice()
                  .reverse()
                  .map((w) => {
                    const status = getWorkoutStatusLabel(w);
                    const statusKey = classifyWorkoutStatus(w);
                    const bestRep = extractBestRepFromWorkout(w);
                    const adaptationDecision = resolveWorkoutAdaptationDecision(w, plans);
                    const adaptationLabel =
                      adaptationDecision.status === 'accepted'
                        ? 'Change accepted'
                        : adaptationDecision.status === 'declined'
                          ? 'Change declined'
                          : adaptationDecision.status === 'pending'
                            ? 'Pending review'
                            : adaptationDecision.status === 'superseded'
                              ? 'Superseded'
                              : null;
                    const recordSync = resolveRecordSyncStatus({
                      isSignedIn: Boolean(user),
                      entityId: w.id,
                      pendingIds: pendingSyncWorkoutIds,
                      overallSyncStatus: syncStatus,
                    });
                    const originTag =
                      w.feedback?.recordSource === 'local'
                        ? 'Device'
                        : w.feedback?.recordSource === 'cloud'
                          ? 'Cloud'
                          : null;
                    const syncTag =
                      recordSync === 'pending'
                        ? 'Pending sync'
                        : recordSync === 'error'
                          ? 'Sync error'
                          : recordSync === 'synced'
                            ? 'Synced'
                            : 'Saved on device';
                    const sourceTag =
                      recordSync === 'guest'
                        ? originTag === 'Cloud'
                          ? 'Cloud (imported)'
                          : 'Saved on device'
                        : syncTag;
                    return (
                      <div
                        key={w.id}
                        className="py-3 flex items-center justify-between gap-3 min-w-0"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#101B3D] dark:text-white truncate">
                            {w.dayTitle}
                          </p>
                          <p className="mt-0.5 text-xs text-[#4A5A78] dark:text-slate-300 tabular-nums leading-snug">
                            {new Date(w.createdAt).toLocaleDateString(undefined, {
                              month: 'short',
                              day: 'numeric',
                              year: 'numeric',
                            })}
                            {' · '}
                            <span
                              className={
                                statusKey === 'completed'
                                  ? 'text-[#087F73] dark:text-[#5EEAD4] font-semibold'
                                  : 'text-amber-700 dark:text-amber-400 font-semibold'
                              }
                            >
                              {status.label}
                            </span>
                            {' · '}W{w.weekNumber}
                            {bestRep !== null ? ` · Best ${bestRep} reps` : ''}
                            {adaptationLabel ? ` · ${adaptationLabel}` : ''}
                            {sourceTag ? ` · ${sourceTag}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 text-xs font-mono font-semibold text-[#4A5A78] dark:text-slate-300 tabular-nums shrink-0">
                          {statusKey === 'completed' ? (
                            <CheckCircle2
                              className="w-3.5 h-3.5 text-[#087F73] dark:text-[#5EEAD4]"
                              aria-hidden="true"
                            />
                          ) : (
                            <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                          )}
                          <span>{Math.max(1, Math.round(w.durationSeconds / 60))}m</span>
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
