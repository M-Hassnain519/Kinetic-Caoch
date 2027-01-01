import {
  PULLUP_ADVANCED_MAIN_IDS,
  PULLUP_APPROVED_MAIN_IDS,
  PULLUP_APPROVED_WARMUP_IDS,
  isPullupWarmupExercise,
} from '../data/exercises';
import { addDaysIso } from './programDuration';
import { summarizeWorkoutExercises } from './workoutMetrics';
import { isWorkoutLogFullCompletion } from './progressionRules';
import { deduplicatePullupLogsByDay, normalizePullupDocId } from './pullupSession';
import type {
  PlanWeek,
  PullupWeeklyAnalysis,
  TrainingPlan,
  WorkoutLog,
} from '../types/fitness';

/**
 * Exact 7-day cycle for the Weekly Adaptive Pull-up programme:
 *  - Mon (1): Normal Workout 1
 *  - Tue (2): REAL Rest Day
 *  - Wed (3): Normal Workout 2
 *  - Thu (4): Normal Workout 3
 *  - Fri (5): REAL Rest Day
 *  - Sat (6): Normal Workout 4
 *  - Sun (7): Warm-up + ONE Maximum Strict Pull-up Test
 */
export const PULLUP_TOTAL_WEEKS = 4;
export const PULLUP_TOTAL_CALENDAR_DAYS = 30;
export const PULLUP_WEEKLY_WORKOUT_OFFSETS = [1, 3, 4, 6] as const;
export const PULLUP_WEEKLY_REST_OFFSETS = [2, 5] as const;
export const PULLUP_WEEKLY_TEST_OFFSET = 7;
export const PULLUP_WEEKLY_EVENT_OFFSETS = [1, 3, 4, 6, 7] as const;

/** Minimum verified strict consecutive pull-ups required to unlock explosive-pullup */
export const PULLUP_ADVANCED_MIN_STRICT_REPS = 8;

export const PULLUP_WEEKDAY_LABELS = [
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
  'Sun',
] as const;

export const PULLUP_WARMUP_SET = new Set<string>(PULLUP_APPROVED_WARMUP_IDS);
export const PULLUP_MAIN_SET = new Set<string>(PULLUP_APPROVED_MAIN_IDS);
export const PULLUP_ADVANCED_MAIN_SET = new Set<string>(PULLUP_ADVANCED_MAIN_IDS);

function normalizeDocId(id: string | undefined): string {
  return normalizePullupDocId(id || '');
}

/**
 * Returns programme day numbers (1..28) for a given Pull-up week (1..4).
 * Example: Week 1 -> [1, 3, 4, 6, 7], Week 2 -> [8, 10, 11, 13, 14].
 */
export function getPullupProgramDaysForWeek(weekNumber: number): number[] {
  const startDay = (weekNumber - 1) * 7 + 1;
  return PULLUP_WEEKLY_EVENT_OFFSETS.map((offset) => startDay + offset - 1);
}

export function getPullupRestDaysForWeek(weekNumber: number): number[] {
  const startDay = (weekNumber - 1) * 7 + 1;
  return PULLUP_WEEKLY_REST_OFFSETS.map((offset) => startDay + offset - 1);
}

export function getPullupTestDayForWeek(weekNumber: number): number {
  return weekNumber * 7;
}

export function getPullupDateForProgramDay(
  startDateIso: string | undefined,
  programDay: number,
): string {
  const base = (startDateIso || '').slice(0, 10);
  if (!base) return '';
  return addDaysIso(base, programDay - 1);
}

/**
 * Identifies new Weekly Adaptive Pull-up plans (v2) while keeping legacy
 * Pull-up plans completely untouched.
 */
export function isWeeklyAdaptivePullupPlan(plan: TrainingPlan | null | undefined): boolean {
  if (!plan) return false;
  if (plan.goalId !== 'pullups' || /full\s*body/i.test(plan.goalTitle || '')) return false;
  return (plan.weeks || []).some(
    (w) => w.adaptivePullup?.version === 2 || w.days.some((d) => d.isWeeklyTest === true),
  );
}

/**
 * Canonical Warm-up vs Main classification for Pull-up v2 displays:
 * `arm-swings`, `shoulder-shrugs`, and `short-dead-hang` are STRICTLY warm-ups.
 */
export function isPullupWarmupDisplayItem(exerciseId: string): boolean {
  return isPullupWarmupExercise(exerciseId);
}

/**
 * Returns the latest known real Pull-up baseline going into the next week.
 * Never fabricates a number: uses the latest recorded Sunday test result if present,
 * otherwise falls back to the most recent prior baseline / initial assessment max.
 */
export function getLatestRecordedPullupMax(plan: TrainingPlan): number {
  const sorted = [...(plan.weeks || [])].sort((a, b) => b.weekNumber - a.weekNumber);
  for (const w of sorted) {
    const testDay = w.days.find((d) => d.isWeeklyTest);
    if (
      typeof testDay?.recordedTestMaxReps === 'number' &&
      Number.isFinite(testDay.recordedTestMaxReps)
    ) {
      return testDay.recordedTestMaxReps;
    }
    if (
      typeof w.adaptivePullup?.achievedMaxReps === 'number' &&
      Number.isFinite(w.adaptivePullup.achievedMaxReps)
    ) {
      return w.adaptivePullup.achievedMaxReps;
    }
  }
  const w1 = (plan.weeks || []).find((w) => w.weekNumber === 1);
  return w1?.adaptivePullup?.initialMaxReps ?? w1?.adaptivePullup?.previousMaxReps ?? 0;
}

export function getPullupOriginalTarget(plan: TrainingPlan): number {
  const w1 = (plan.weeks || []).find((w) => w.weekNumber === 1);
  if (typeof w1?.adaptivePullup?.targetReps === 'number' && w1.adaptivePullup.targetReps > 0) {
    return w1.adaptivePullup.targetReps;
  }
  for (const w of plan.weeks || []) {
    const t = w.days.find(
      (d) => d.isWeeklyTest && typeof d.testTargetReps === 'number',
    )?.testTargetReps;
    if (typeof t === 'number' && t > 0) return t;
  }
  const match = (plan.targetFocus || '').match(/(\d+)/);
  return match ? Number(match[1]) : 8;
}

export function getPullupInitialMax(plan: TrainingPlan): number {
  const w1 = (plan.weeks || []).find((w) => w.weekNumber === 1);
  if (typeof w1?.adaptivePullup?.initialMaxReps === 'number') {
    return w1.adaptivePullup.initialMaxReps;
  }
  return w1?.adaptivePullup?.previousMaxReps ?? 0;
}

/**
 * Finds the next week number (2, 3, or 4) ready to be generated, or null if either:
 * - all 4 weeks already exist, OR
 * - the latest existing week's Sunday test has not been completed or explicitly continued.
 */
export function getReadyNextPullupWeekNumber(plan: TrainingPlan): 2 | 3 | 4 | null {
  if (!isWeeklyAdaptivePullupPlan(plan)) return null;
  const maxWeek = Math.max(...plan.weeks.map((w) => w.weekNumber), 0);
  if (maxWeek < 1 || maxWeek >= PULLUP_TOTAL_WEEKS) return null;
  const latestWeek = plan.weeks.find((w) => w.weekNumber === maxWeek);
  if (!latestWeek) return null;
  const testDay = latestWeek.days.find((d) => d.isWeeklyTest);
  const testResolved =
    Boolean(testDay?.completed) ||
    Boolean(testDay?.testSkipped) ||
    latestWeek.adaptivePullup?.testStatus === 'completed' ||
    latestWeek.adaptivePullup?.testStatus === 'missed_continued';
  if (!testResolved) return null;
  return (maxWeek + 1) as 2 | 3 | 4;
}

export function isPullupWeekTestPendingAndReady(week: PlanWeek | undefined): boolean {
  if (!week) return false;
  const testDay = week.days.find((d) => d.isWeeklyTest);
  if (!testDay) return false;
  if (testDay.completed || testDay.testSkipped) return false;
  return week.days.filter((d) => !d.isWeeklyTest).every((d) => Boolean(d.completed));
}

export interface PullupPreviousWeekContextPayload {
  completedWorkouts: number;
  plannedWorkouts: number;
  skippedExercises: number;
  prescribedSetsTotal: number;
  completedSetsTotal: number;
  avgRpe?: number;
  painReported: boolean;
  fatigueReported: boolean;
  recoveryNotes: string[];
  exerciseBestReps: { exerciseId: string; name: string; bestReps: number; targetReps: string }[];
  repDeltaVsPrevious: number | null;
  analysis: PullupWeeklyAnalysis;
}

/**
 * Computes factual performance & feedback telemetry for a completed Pull-up week
 * strictly from real WorkoutLog records and PlanDay flags. Never fabricates data.
 */
export function summarizePreviousPullupWeekForAI(
  plan: TrainingPlan,
  workouts: WorkoutLog[],
  weekNumber: number,
  latestTestMaxReps: number | null,
  previousMaxReps: number,
): PullupPreviousWeekContextPayload {
  const week = plan.weeks.find((w) => w.weekNumber === weekNumber);
  const normalDays = (week?.days || []).filter((d) => !d.isWeeklyTest);
  const plannedWorkouts = normalDays.length || 4;

  const cleanPlanId = normalizeDocId(plan.id);
  const weekLogs = workouts.filter(
    (w) => normalizeDocId(w.planId) === cleanPlanId && Number(w.weekNumber) === Number(weekNumber),
  );
  const normalDayIds = new Set(normalDays.map((d) => normalizeDocId(d.id)));
  const normalLogs = deduplicatePullupLogsByDay(
    weekLogs.filter((w) => normalDayIds.has(normalizeDocId(w.dayId))),
  );
  const completedLogDayIds = new Set(
    normalLogs
      .filter((w) => isWorkoutLogFullCompletion(w))
      .map((w) => normalizeDocId(w.dayId)),
  );
  const completedWorkouts = normalDays.filter(
    (d) => Boolean(d.completed) || completedLogDayIds.has(normalizeDocId(d.id)),
  ).length;

  let skippedExercises = 0;
  let prescribedSetsTotal = 0;
  let completedSetsTotal = 0;
  let rpeSum = 0;
  let rpeCount = 0;
  let painReported = false;
  let fatigueReported = false;
  const recoveryNotes: string[] = [];
  const bestByEx = new Map<string, { name: string; bestReps: number; targetReps: string }>();

  for (const log of normalLogs) {
    const summary = summarizeWorkoutExercises(log.exercises || []);
    skippedExercises += summary.skippedExercises.length;
    prescribedSetsTotal += summary.totalSets;
    completedSetsTotal += summary.completedSets;

    if (
      typeof log.feedback?.difficultyRpe === 'number' &&
      Number.isFinite(log.feedback.difficultyRpe)
    ) {
      rpeSum += log.feedback.difficultyRpe;
      rpeCount += 1;
    }
    if (log.feedback?.painReported) {
      painReported = true;
      if (log.feedback.painNotes?.trim()) {
        recoveryNotes.push(`Discomfort noted: ${log.feedback.painNotes.trim().slice(0, 80)}`);
      }
    }
    if (log.feedback?.recoveryState === 'fatigued' || log.feedback?.recoveryState === 'sore') {
      fatigueReported = true;
      recoveryNotes.push(`Recovery state: ${log.feedback.recoveryState}`);
    }

    for (const ex of log.exercises || []) {
      if (ex.metricType === 'time' || ex.metricType === 'distance') continue;
      for (const s of ex.sets || []) {
        if (!s.completed) continue;
        const val =
          typeof s.actualValue === 'number' && Number.isFinite(s.actualValue)
            ? s.actualValue
            : (() => {
                const m = String(s.actualReps || '').match(/(\d+)/);
                return m ? Number(m[1]) : 0;
              })();
        if (val > 0) {
          const prev = bestByEx.get(ex.exerciseId);
          if (!prev || val > prev.bestReps) {
            bestByEx.set(ex.exerciseId, {
              name: ex.name,
              bestReps: val,
              targetReps: ex.targetReps,
            });
          }
        }
      }
    }
  }

  const avgRpe = rpeCount > 0 ? Math.round((rpeSum / rpeCount) * 10) / 10 : undefined;
  const repDeltaVsPrevious =
    typeof latestTestMaxReps === 'number' && Number.isFinite(latestTestMaxReps)
      ? latestTestMaxReps - previousMaxReps
      : null;

  return {
    completedWorkouts,
    plannedWorkouts,
    skippedExercises,
    prescribedSetsTotal,
    completedSetsTotal,
    ...(avgRpe !== undefined ? { avgRpe } : {}),
    painReported,
    fatigueReported,
    recoveryNotes: Array.from(new Set(recoveryNotes)).slice(0, 4),
    exerciseBestReps: Array.from(bestByEx.entries()).map(([exerciseId, info]) => ({
      exerciseId,
      ...info,
    })),
    repDeltaVsPrevious,
    analysis: {
      completedWorkouts,
      plannedWorkouts,
      skippedExercises,
      ...(avgRpe !== undefined ? { avgRpe } : {}),
      painReported,
      fatigueReported,
      repDeltaVsPrevious,
    },
  };
}

export interface PullupFinalComparisonSummary {
  initialMaxReps: number;
  latestWeeklyMaxReps: number | null;
  finalAchievedMaxReps: number | null;
  originalTargetReps: number;
  actualImprovementReps: number | null;
  targetAchieved: boolean;
  weeklyRecords: {
    weekNumber: number;
    status: 'pending' | 'completed' | 'missed_continued';
    maxReps: number | null;
    previousMaxReps: number;
  }[];
  isFinalWeekComplete: boolean;
}

/**
 * Honest comparison summary using ONLY recorded test numbers — never fabricates results.
 */
export function getPullupFinalSummary(plan: TrainingPlan): PullupFinalComparisonSummary {
  const initialMaxReps = getPullupInitialMax(plan);
  const originalTargetReps = getPullupOriginalTarget(plan);
  const weeksSorted = [...(plan.weeks || [])].sort((a, b) => a.weekNumber - b.weekNumber);

  const weeklyRecords = [1, 2, 3, 4].map((wn) => {
    const w = weeksSorted.find((item) => item.weekNumber === wn);
    const testDay = w?.days.find((d) => d.isWeeklyTest);
    const maxReps =
      typeof testDay?.recordedTestMaxReps === 'number'
        ? testDay.recordedTestMaxReps
        : typeof w?.adaptivePullup?.achievedMaxReps === 'number'
          ? w.adaptivePullup.achievedMaxReps
          : null;
    const status: 'pending' | 'completed' | 'missed_continued' =
      testDay?.testSkipped || w?.adaptivePullup?.testStatus === 'missed_continued'
        ? 'missed_continued'
        : maxReps !== null || testDay?.completed
          ? 'completed'
          : 'pending';
    return {
      weekNumber: wn,
      status,
      maxReps,
      previousMaxReps: w?.adaptivePullup?.previousMaxReps ?? initialMaxReps,
    };
  });

  const recordedList = weeklyRecords.filter((r) => r.maxReps !== null);
  const latestWeeklyMaxReps =
    recordedList.length > 0 ? recordedList[recordedList.length - 1].maxReps : null;
  const week4Record = weeklyRecords.find((r) => r.weekNumber === 4);
  const finalAchievedMaxReps = week4Record?.maxReps ?? null;
  const compareVal = finalAchievedMaxReps ?? latestWeeklyMaxReps;
  const actualImprovementReps = compareVal !== null ? compareVal - initialMaxReps : null;

  const isFinalWeekComplete =
    week4Record !== undefined &&
    (week4Record.status === 'completed' || week4Record.status === 'missed_continued');

  return {
    initialMaxReps,
    latestWeeklyMaxReps,
    finalAchievedMaxReps,
    originalTargetReps,
    actualImprovementReps,
    targetAchieved: compareVal !== null && compareVal >= originalTargetReps,
    weeklyRecords,
    isFinalWeekComplete,
  };
}
