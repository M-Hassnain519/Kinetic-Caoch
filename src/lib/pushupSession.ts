import { isWorkoutLogFullCompletion } from './progressionRules';
import type {
  ActiveWorkoutDraft,
  PlanDay,
  TrainingPlan,
  WorkoutLog,
} from '../types/fitness';

/**
 * Matches standalone Push-up goal plans ONLY.
 * Explicitly excludes "Full Body Workout" (which also stores goalId: 'pushups')
 * and all other five goals.
 */
export function isPushupOnlyPlan(plan: TrainingPlan | null | undefined): boolean {
  if (!plan) return false;
  return plan.goalId === 'pushups' && !/full\s*body/i.test(plan.goalTitle || '');
}

/**
 * Normalizes IDs consistently across progression rules, local store, and Firestore rules.
 * Mirrors sanitizeDocId rules: alphanumeric, underscore, and hyphen only.
 */
export function normalizePushupDocId(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 120);
  return cleaned.length > 0 ? cleaned : `id-${Date.now()}`;
}

export function getPushupOnlyPlanIds(plans: TrainingPlan[] | null | undefined): Set<string> {
  const ids = new Set<string>();
  if (!Array.isArray(plans)) return ids;
  for (const plan of plans) {
    if (isPushupOnlyPlan(plan)) {
      ids.add(normalizePushupDocId(plan.id));
    }
  }
  return ids;
}

/**
 * Produces a deterministic, Firestore-safe attempt ID for a Push-up day.
 * Stays well under the 128-character Firestore document ID limit.
 */
export function getPushupStableAttemptId(
  planId: string,
  weekNumber: number,
  dayId: string,
): string {
  const cleanPlan = normalizePushupDocId(planId).slice(0, 56);
  const cleanDay = normalizePushupDocId(dayId).slice(0, 44);
  const wk = Math.max(1, Math.min(12, Math.round(weekNumber || 1)));
  return normalizePushupDocId(`att-${cleanPlan}-w${wk}-${cleanDay}`).slice(0, 112);
}

/**
 * Deterministic canonical WorkoutLog ID for a FULL completion of a Push-up day.
 * Repeated Complete taps, refreshes, offline retries, and cloud sync all converge on
 * this exact ID so duplicate records can never be created.
 */
export function getPushupStableLogId(
  planId: string,
  weekNumber: number,
  dayId: string,
): string {
  return normalizePushupDocId(`log-${getPushupStableAttemptId(planId, weekNumber, dayId)}`).slice(
    0,
    120,
  );
}

/**
 * Unique ID for partial/incomplete Push-up saves so they save honestly without
 * occupying the immutable deterministic full-completion Firestore document ID.
 */
export function getPushupPartialLogId(
  planId: string,
  weekNumber: number,
  dayId: string,
  attemptSuffix?: string,
): string {
  const cleanPlan = normalizePushupDocId(planId).slice(0, 44);
  const cleanDay = normalizePushupDocId(dayId).slice(0, 32);
  const wk = Math.max(1, Math.min(12, Math.round(weekNumber || 1)));
  const suffix = normalizePushupDocId(attemptSuffix || Date.now().toString(36)).slice(0, 18);
  return normalizePushupDocId(`log-partial-${cleanPlan}-w${wk}-${cleanDay}-${suffix}`).slice(
    0,
    120,
  );
}

export function getPushupDayKey(planId: string, weekNumber: number, dayId: string): string {
  return `${normalizePushupDocId(planId)}|w${Math.max(1, Math.round(weekNumber || 1))}|${normalizePushupDocId(dayId)}`;
}

export function isPushupDayMatch(
  log: WorkoutLog,
  planId: string,
  weekNumber: number,
  dayId: string,
): boolean {
  return (
    normalizePushupDocId(log.planId) === normalizePushupDocId(planId) &&
    Number(log.weekNumber) === Number(weekNumber) &&
    normalizePushupDocId(log.dayId) === normalizePushupDocId(dayId)
  );
}

function logTimestampMs(log: WorkoutLog): number {
  const raw = log.feedback?.completedAt || log.createdAt || '';
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : Number.MAX_SAFE_INTEGER;
}

function countCompletedSetsInLog(log: WorkoutLog): number {
  let total = 0;
  for (const ex of log.exercises || []) {
    for (const s of ex.sets || []) {
      if (s.completed) total += 1;
    }
  }
  return total;
}

/**
 * Picks the authoritative original record when duplicate Push-up logs exist for the
 * same day:
 *   1. Full completion strictly beats partial/legacy-incomplete logs.
 *   2. Between full completions, preserves the EARLIEST valid report so a later
 *      retry or duplicate tap can never overwrite the original completed report.
 *   3. Tie-breaks by richer completed-set/feedback data, then stable ID.
 */
export function pickCanonicalPushupDayLog(a: WorkoutLog, b: WorkoutLog): WorkoutLog {
  const aFull = isWorkoutLogFullCompletion(a);
  const bFull = isWorkoutLogFullCompletion(b);
  if (aFull !== bFull) return aFull ? a : b;

  const aSets = countCompletedSetsInLog(a);
  const bSets = countCompletedSetsInLog(b);
  const aTime = logTimestampMs(a);
  const bTime = logTimestampMs(b);

  if (aFull && bFull) {
    // Preserve the earliest full completion report (never overwrite the original!)
    if (aTime !== bTime) return aTime < bTime ? a : b;
    if (aSets !== bSets) return aSets > bSets ? a : b;
    return a.id.localeCompare(b.id) <= 0 ? a : b;
  }

  // For partial/incomplete attempts, prefer the most complete or most recent attempt
  if (aSets !== bSets) return aSets > bSets ? a : b;
  if (aTime !== bTime) return aTime > bTime ? a : b;
  return a.id.localeCompare(b.id) <= 0 ? a : b;
}

/**
 * Finds the authoritative full-completion WorkoutLog for a Push-up day, if one exists.
 * Returns null if the day only has partial/incomplete logs or no logs.
 */
export function findCompletedPushupSessionLog(
  workouts: WorkoutLog[],
  planId: string,
  weekNumber: number,
  dayId: string,
): WorkoutLog | null {
  let winner: WorkoutLog | null = null;
  for (const log of workouts || []) {
    if (!isPushupDayMatch(log, planId, weekNumber, dayId)) continue;
    if (!isWorkoutLogFullCompletion(log)) continue;
    winner = winner ? pickCanonicalPushupDayLog(winner, log) : log;
  }
  return winner;
}

/**
 * Returns true if a Push-up day is already completed — either marked on the plan day
 * OR backed by a verified full-completion WorkoutLog (protects against stale plan state
 * after refresh, restart, offline sync, or auth transitions).
 */
export function isPushupDayCompleted(
  plan: TrainingPlan | null | undefined,
  weekNumber: number,
  dayId: string,
  workouts: WorkoutLog[] = [],
): boolean {
  if (!isPushupOnlyPlan(plan)) return false;
  const week = plan?.weeks?.find((w) => w.weekNumber === weekNumber);
  const day = week?.days?.find((d) => d.id === dayId);
  if (day?.completed) return true;
  return findCompletedPushupSessionLog(workouts, plan!.id, weekNumber, dayId) !== null;
}

/**
 * Deduplicates a list of Push-up logs for a single week into at most ONE canonical log
 * per `dayId` so weekly stats and AI coaching summaries never double-count a session.
 */
export function deduplicatePushupLogsByDay(logs: WorkoutLog[]): WorkoutLog[] {
  const byDay = new Map<string, WorkoutLog>();
  for (const log of logs || []) {
    const key = normalizePushupDocId(log.dayId);
    const prev = byDay.get(key);
    byDay.set(key, prev ? pickCanonicalPushupDayLog(prev, log) : log);
  }
  return Array.from(byDay.values());
}

/**
 * Extracts a recorded Sunday Max Test rep count from a verified completed test log
 * when reconciling a stale plan snapshot. Never fabricates a number.
 */
function extractRecordedMaxFromLog(log: WorkoutLog): number | null {
  const exList = Array.isArray(log.exercises) ? log.exercises : [];
  if (exList.length === 0) return null;
  const lastEx = exList[exList.length - 1];
  const firstDone = lastEx?.sets?.find((s) => s.completed);
  if (!firstDone) return null;
  if (typeof firstDone.actualValue === 'number' && Number.isFinite(firstDone.actualValue)) {
    return Math.max(0, Math.round(firstDone.actualValue));
  }
  const m = String(firstDone.actualReps || '').match(/(\d+)/);
  if (m) return Math.max(0, Math.round(Number(m[1])));
  return null;
}

/**
 * Monotonically reconciles a Push-up-only plan's completed day flags against verified
 * full-completion WorkoutLog records.
 * - Never regresses `completed: true` back to `false`.
 * - Never modifies non-Push-up plans (returns the same reference).
 * - Never deletes or overwrites legacy records or existing `completedAt` timestamps.
 */
export function reconcilePushupPlanCompletion(
  plan: TrainingPlan,
  workouts: WorkoutLog[],
): { plan: TrainingPlan; changed: boolean } {
  if (!isPushupOnlyPlan(plan) || !Array.isArray(workouts) || workouts.length === 0) {
    return { plan, changed: false };
  }

  let changed = false;
  const nextWeeks = (plan.weeks || []).map((week) => {
    let weekChanged = false;
    let weekTestMax: number | null = null;

    const nextDays: PlanDay[] = (week.days || []).map((day) => {
      const completedLog = findCompletedPushupSessionLog(workouts, plan.id, week.weekNumber, day.id);
      if (!completedLog) return day;

      let dayChanged = false;
      let nextDay = day;

      if (!day.completed) {
        nextDay = {
          ...nextDay,
          completed: true,
          completedAt:
            day.completedAt ||
            completedLog.feedback?.completedAt ||
            completedLog.createdAt,
        };
        dayChanged = true;
      }

      if (day.isWeeklyTest && day.recordedTestMaxReps === undefined) {
        const extracted = extractRecordedMaxFromLog(completedLog);
        if (extracted !== null) {
          nextDay = {
            ...nextDay,
            recordedTestMaxReps: extracted,
            recordedTestAt:
              completedLog.feedback?.completedAt || completedLog.createdAt,
            testSkipped: false,
            testSkippedReason: undefined,
          };
          weekTestMax = extracted;
          dayChanged = true;
        }
      }

      if (dayChanged) {
        weekChanged = true;
        return nextDay;
      }
      return day;
    });

    if (!weekChanged) return week;
    changed = true;

    if (weekTestMax !== null && week.adaptivePushup) {
      return {
        ...week,
        adaptivePushup: {
          ...week.adaptivePushup,
          achievedMaxReps:
            typeof week.adaptivePushup.achievedMaxReps === 'number'
              ? week.adaptivePushup.achievedMaxReps
              : weekTestMax,
          testStatus: 'completed' as const,
        },
        days: nextDays,
      };
    }

    return { ...week, days: nextDays };
  });

  if (!changed) return { plan, changed: false };

  const isAdaptivePushup = nextWeeks.some(
    (w) => w.adaptivePushup?.version === 2 || w.days.some((d) => d.isWeeklyTest === true),
  );
  const allDone =
    nextWeeks.length > 0 &&
    (!isAdaptivePushup || nextWeeks.length >= 4) &&
    nextWeeks.every((w) =>
      w.days.every((d) => d.completed || (isAdaptivePushup && Boolean(d.testSkipped))),
    );

  return {
    plan: {
      ...plan,
      weeks: nextWeeks,
      status: allDone ? 'completed' : plan.status,
    },
    changed: true,
  };
}

/**
 * Returns true when a saved ActiveWorkoutDraft points at an already-completed Push-up day
 * so callers can discard the stale draft instead of reopening a completed day as active.
 */
export function isDraftForCompletedPushupDay(
  draft: ActiveWorkoutDraft | null | undefined,
  plans: TrainingPlan[],
  workouts: WorkoutLog[],
): boolean {
  if (!draft) return false;
  const cleanPlanId = normalizePushupDocId(draft.planId);
  const plan = plans.find((p) => normalizePushupDocId(p.id) === cleanPlanId);
  if (!isPushupOnlyPlan(plan)) return false;
  return isPushupDayCompleted(plan, draft.weekNumber, draft.dayId, workouts);
}
