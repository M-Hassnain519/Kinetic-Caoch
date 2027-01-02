import { classifyWorkoutStatus, summarizeWorkoutExercises } from './workoutMetrics';
import { getProgramDayForSession } from './programDuration';
import type {
  ActiveWorkoutDraft,
  PlanDay,
  TrainingPlan,
  WorkoutLog,
} from '../types/fitness';

export type SequentialDayStatus =
  | 'completed'
  | 'available'
  | 'in_progress'
  | 'locked'
  | 'rest'
  | 'missed';

export type RecordSyncStatus = 'guest' | 'pending' | 'synced' | 'error';

export interface PlanDaySequenceEntry {
  key: string;
  weekNumber: number;
  day: PlanDay;
  dayId: string;
  programDay: number;
  dateIso: string;
}

export interface PlanDayState {
  key: string;
  weekNumber: number;
  dayId: string;
  programDay: number;
  dateIso: string;
  status: SequentialDayStatus;
  isUnlocked: boolean;
  isNextRequired: boolean;
  isMissed: boolean;
  hasDraft: boolean;
  lockReason: string | null;
}

export interface PlanProgressionSnapshot {
  planId: string;
  orderedDays: PlanDaySequenceEntry[];
  dayStateByKey: Record<string, PlanDayState>;
  dayStateByDayId: Record<string, PlanDayState>;
  nextRequiredDay: PlanDaySequenceEntry | null;
  missedDays: PlanDaySequenceEntry[];
  completedCount: number;
  totalRequiredCount: number;
  progressPercent: number;
  isPlanComplete: boolean;
  getCalendarDayStatus: (
    programDay: number,
    session: PlanDay | null,
    dateIso?: string,
  ) => PlanDayState;
}

export interface LaunchPermissionResult {
  allowed: boolean;
  status: SequentialDayStatus;
  reason: string;
  blockingDay?: PlanDaySequenceEntry;
}

export function getLocalTodayIso(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getPlanDayKey(weekNumber: number, dayId: string): string {
  return `w${weekNumber}:${dayId}`;
}

function normalizeIdForCompare(raw: string): string {
  return (raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 128);
}

/**
 * Deterministic ordering of all required training/recovery/mobility/skill days
 * in a training plan. Rest days are calendar gaps and never appear in this list.
 */
export function getOrderedPlanDays(plan: TrainingPlan): PlanDaySequenceEntry[] {
  const entries: PlanDaySequenceEntry[] = [];
  for (const week of plan.weeks || []) {
    for (const day of week.days || []) {
      const programDay = getProgramDayForSession(week.weekNumber, day);
      const dateIso = (day.scheduledDate || '').slice(0, 10);
      entries.push({
        key: getPlanDayKey(week.weekNumber, day.id),
        weekNumber: week.weekNumber,
        day,
        dayId: day.id,
        programDay,
        dateIso,
      });
    }
  }

  entries.sort((a, b) => {
    if (a.programDay !== b.programDay) return a.programDay - b.programDay;
    if (a.weekNumber !== b.weekNumber) return a.weekNumber - b.weekNumber;
    const aDayNum = typeof a.day.dayNumber === 'number' ? a.day.dayNumber : 0;
    const bDayNum = typeof b.day.dayNumber === 'number' ? b.day.dayNumber : 0;
    if (aDayNum !== bDayNum) return aDayNum - bDayNum;
    return a.dayId.localeCompare(b.dayId);
  });

  return entries;
}

/**
 * Reuses Phase 2 completion validation rules to decide whether a WorkoutLog
 * represents a genuine full completion eligible to unlock the next training day.
 * Partial, skipped, or abandoned sessions MUST return false.
 *
 * Note on pain/modified sessions:
 * - If the user completed 100% of planned sets with zero skipped/unfinished exercises
 *   and reported pain/discomfort (status 'modified'), the session still satisfies the
 *   required work and Phase 4 recommends a recovery adjustment for the next day.
 * - If the user stopped early due to pain (fewer sets or skipped exercises), this
 *   returns false so the day remains incomplete and future days stay locked.
 */
export function isWorkoutLogFullCompletion(log: WorkoutLog): boolean {
  if (!log) return false;
  if (log.feedback?.completionStatus === 'partial') return false;

  const exercises = Array.isArray(log.exercises) ? log.exercises : [];
  if (exercises.length === 0) return false;

  const summary = summarizeWorkoutExercises(exercises);
  if (summary.totalSets <= 0) return false;
  if (summary.completedSets < summary.totalSets) return false;
  if (summary.skippedExercises.length > 0) return false;
  if (summary.unfinishedExercises.length > 0) return false;
  if (summary.partialExercises.length > 0) return false;

  const status = classifyWorkoutStatus(log);
  if (status === 'partial') return false;

  return true;
}

/**
 * Computes the authoritative sequential progression snapshot for a single plan.
 * Strictly isolated per plan: completion in one programme never affects another.
 * Calendar dates never override completion-based unlocking.
 */
export function computePlanProgression(
  plan: TrainingPlan,
  _workouts: WorkoutLog[] = [],
  activeDraft?: ActiveWorkoutDraft | null,
  todayIso: string = getLocalTodayIso(),
): PlanProgressionSnapshot {
  const orderedDays = getOrderedPlanDays(plan);
  const dayStateByKey: Record<string, PlanDayState> = {};
  const dayStateByDayId: Record<string, PlanDayState> = {};
  const missedDays: PlanDaySequenceEntry[] = [];

  let completedCount = 0;
  let nextRequiredDay: PlanDaySequenceEntry | null = null;

  const isPushupOnly =
    plan.goalId === 'pushups' && !/full\s*body/i.test(plan.goalTitle || '');
  const isKnockKnees = plan.goalId === 'knee_alignment';

  const hasVerifiedPushupFullLog = (weekNumber: number, dayId: string): boolean => {
    if (!isPushupOnly || !_workouts || _workouts.length === 0) return false;
    const normPlanId = normalizeIdForCompare(plan.id);
    const normDayId = normalizeIdForCompare(dayId);
    return _workouts.some(
      (w) =>
        normalizeIdForCompare(w.planId) === normPlanId &&
        Number(w.weekNumber) === Number(weekNumber) &&
        normalizeIdForCompare(w.dayId) === normDayId &&
        isWorkoutLogFullCompletion(w),
    );
  };

  for (const entry of orderedDays) {
    if (entry.day.completed || hasVerifiedPushupFullLog(entry.weekNumber, entry.dayId)) {
      completedCount += 1;
    } else if (entry.day.isWeeklyTest && entry.day.testSkipped) {
      // Explicitly continued after missed Sunday test: never counted as completed or fabricated,
      // but stops blocking the newly generated next week.
      continue;
    } else if (!nextRequiredDay) {
      nextRequiredDay = entry;
    }
  }

  for (const entry of orderedDays) {
    const rawHasDraft = Boolean(
      activeDraft &&
        normalizeIdForCompare(activeDraft.planId) === normalizeIdForCompare(plan.id) &&
        activeDraft.weekNumber === entry.weekNumber &&
        activeDraft.dayId === entry.dayId,
    );
    const isEntryCompleted =
      Boolean(entry.day.completed) || hasVerifiedPushupFullLog(entry.weekNumber, entry.dayId);

    if (isKnockKnees) {
      // Repeatable weekly Knock Knees routine: no locked days or artificial barriers
      const state: PlanDayState = {
        key: entry.key,
        weekNumber: entry.weekNumber,
        dayId: entry.dayId,
        programDay: entry.programDay,
        dateIso: entry.dateIso,
        status: rawHasDraft ? 'in_progress' : isEntryCompleted ? 'completed' : 'available',
        isUnlocked: true,
        isNextRequired: nextRequiredDay?.key === entry.key,
        isMissed: false,
        hasDraft: rawHasDraft,
        lockReason: null,
      };
      dayStateByKey[entry.key] = state;
      dayStateByDayId[entry.dayId] = state;
      continue;
    }

    if (isEntryCompleted) {
      // Completed Push-up days are immutable — never flip back to 'in_progress' from a stale draft
      const effectiveHasDraft = isPushupOnly ? false : rawHasDraft;
      const state: PlanDayState = {
        key: entry.key,
        weekNumber: entry.weekNumber,
        dayId: entry.dayId,
        programDay: entry.programDay,
        dateIso: entry.dateIso,
        status: effectiveHasDraft ? 'in_progress' : 'completed',
        isUnlocked: true,
        isNextRequired: false,
        isMissed: false,
        hasDraft: effectiveHasDraft,
        lockReason: null,
      };
      dayStateByKey[entry.key] = state;
      dayStateByDayId[entry.dayId] = state;
      continue;
    }

    const hasDraft = rawHasDraft;

    if (entry.day.isWeeklyTest && entry.day.testSkipped) {
      const state: PlanDayState = {
        key: entry.key,
        weekNumber: entry.weekNumber,
        dayId: entry.dayId,
        programDay: entry.programDay,
        dateIso: entry.dateIso,
        status: 'missed',
        isUnlocked: true,
        isNextRequired: false,
        isMissed: true,
        hasDraft,
        lockReason: null,
      };
      dayStateByKey[entry.key] = state;
      dayStateByDayId[entry.dayId] = state;
      continue;
    }

    const isScheduledPast = Boolean(entry.dateIso && entry.dateIso < todayIso);
    const isNextRequired = Boolean(nextRequiredDay && nextRequiredDay.key === entry.key);

    if (isNextRequired) {
      const status: SequentialDayStatus = hasDraft
        ? 'in_progress'
        : isScheduledPast
          ? 'missed'
          : 'available';
      if (isScheduledPast) missedDays.push(entry);

      const state: PlanDayState = {
        key: entry.key,
        weekNumber: entry.weekNumber,
        dayId: entry.dayId,
        programDay: entry.programDay,
        dateIso: entry.dateIso,
        status,
        isUnlocked: true,
        isNextRequired: true,
        isMissed: isScheduledPast,
        hasDraft,
        lockReason: null,
      };
      dayStateByKey[entry.key] = state;
      dayStateByDayId[entry.dayId] = state;
    } else {
      const blockerLabel = nextRequiredDay
        ? `Complete Day ${nextRequiredDay.programDay} (${nextRequiredDay.day.title}) first to unlock this workout.`
        : 'Complete the previous required workout first to unlock this session.';
      const state: PlanDayState = {
        key: entry.key,
        weekNumber: entry.weekNumber,
        dayId: entry.dayId,
        programDay: entry.programDay,
        dateIso: entry.dateIso,
        status: 'locked',
        isUnlocked: false,
        isNextRequired: false,
        isMissed: false,
        hasDraft: false,
        lockReason: blockerLabel,
      };
      dayStateByKey[entry.key] = state;
      dayStateByDayId[entry.dayId] = state;
    }
  }

  const totalRequiredCount = orderedDays.length;
  const progressPercent =
    totalRequiredCount > 0 ? Math.round((completedCount / totalRequiredCount) * 100) : 0;
  const isPlanComplete = totalRequiredCount > 0 && completedCount === totalRequiredCount;

  const getCalendarDayStatus = (
    programDay: number,
    session: PlanDay | null,
    dateIso?: string,
  ): PlanDayState => {
    if (!session) {
      return {
        key: `rest-d${programDay}`,
        weekNumber: Math.max(1, Math.ceil(programDay / 7)),
        dayId: `rest-d${programDay}`,
        programDay,
        dateIso: (dateIso || '').slice(0, 10),
        status: 'rest',
        isUnlocked: false,
        isNextRequired: false,
        isMissed: false,
        hasDraft: false,
        lockReason: 'Scheduled rest day. Rest days cannot be logged as workouts.',
      };
    }

    const byId = dayStateByDayId[session.id];
    if (byId) return byId;

    return {
      key: `d${programDay}`,
      weekNumber: Math.max(1, Math.ceil(programDay / 7)),
      dayId: session.id,
      programDay,
      dateIso: (dateIso || session.scheduledDate || '').slice(0, 10),
      status: session.completed ? 'completed' : 'locked',
      isUnlocked: Boolean(session.completed),
      isNextRequired: false,
      isMissed: false,
      hasDraft: false,
      lockReason: session.completed ? null : 'This day is locked until earlier sessions are completed.',
    };
  };

  return {
    planId: plan.id,
    orderedDays,
    dayStateByKey,
    dayStateByDayId,
    nextRequiredDay,
    missedDays,
    completedCount,
    totalRequiredCount,
    progressPercent,
    isPlanComplete,
    getCalendarDayStatus,
  };
}

/**
 * Authoritative access check enforced by AppShell, PlansScreen, WorkoutScreen,
 * draft resume, and AppContext. Hiding a Play button is never the sole guard.
 */
export function canLaunchPlanDay(
  plan: TrainingPlan | null | undefined,
  weekNumber: number,
  dayId: string,
  workouts: WorkoutLog[] = [],
  activeDraft?: ActiveWorkoutDraft | null,
  todayIso: string = getLocalTodayIso(),
): LaunchPermissionResult {
  if (!plan) {
    return {
      allowed: false,
      status: 'locked',
      reason: 'Programme not found.',
    };
  }

  const week = (plan.weeks || []).find((w) => w.weekNumber === weekNumber);
  const day = week?.days?.find((d) => d.id === dayId);
  if (!week || !day) {
    return {
      allowed: false,
      status: 'rest',
      reason: 'Rest days and unscheduled slots cannot be launched as workouts.',
    };
  }

  const snapshot = computePlanProgression(plan, workouts, activeDraft, todayIso);
  const state = snapshot.dayStateByKey[getPlanDayKey(weekNumber, dayId)];
  if (!state) {
    return {
      allowed: false,
      status: 'locked',
      reason: 'This workout day could not be verified.',
    };
  }

  if (state.isUnlocked) {
    return {
      allowed: true,
      status: state.status,
      reason: '',
    };
  }

  return {
    allowed: false,
    status: state.status,
    reason:
      state.lockReason ||
      'Complete the previous required workout first to unlock this session.',
    blockingDay: snapshot.nextRequiredDay || undefined,
  };
}

/**
 * Prevents duplicate completion logs for the same normalized attempt/log ID.
 */
export function isDuplicateWorkoutLog(workouts: WorkoutLog[], candidate: WorkoutLog): boolean {
  const candidateId = normalizeIdForCompare(candidate.id);
  if (!candidateId) return false;
  return workouts.some((w) => normalizeIdForCompare(w.id) === candidateId);
}

/**
 * Produces a stable attempt ID for the first attempt on an incomplete day so
 * rapid double-taps, refreshes, and offline retries remain idempotent.
 * If a prior workout log already occupies the base ID (for instance after a
 * partial attempt or when repeating a completed day), generates a fresh attempt
 * ID so the new completion record is NEVER silently swallowed.
 */
export function getNextWorkoutAttemptId(
  planId: string,
  weekNumber: number,
  dayId: string,
  dayAlreadyCompleted: boolean,
  existingWorkouts: WorkoutLog[],
): string {
  const cleanPlan = normalizeIdForCompare(planId);
  const cleanDay = normalizeIdForCompare(dayId);
  const baseAttemptId = `att-${cleanPlan}-w${weekNumber}-${cleanDay}`;
  const baseLogId = normalizeIdForCompare(`log-${baseAttemptId}`);

  if (dayAlreadyCompleted) {
    const priorForDay = existingWorkouts.filter(
      (w) =>
        normalizeIdForCompare(w.planId) === cleanPlan &&
        w.weekNumber === weekNumber &&
        w.dayId === dayId,
    ).length;
    return `${baseAttemptId}-r${priorForDay + 1}-${Date.now().toString(36)}`;
  }

  const baseExists = existingWorkouts.some((w) => normalizeIdForCompare(w.id) === baseLogId);
  if (!baseExists) {
    return baseAttemptId;
  }

  const priorCount = existingWorkouts.filter(
    (w) =>
      normalizeIdForCompare(w.planId) === cleanPlan &&
      w.weekNumber === weekNumber &&
      w.dayId === dayId,
  ).length;
  return `${baseAttemptId}-r${priorCount + 1}-${Date.now().toString(36)}`;
}

/**
 * Resolves the authoritative cloud sync state for a record independently of its
 * original `recordSource` ('local' vs 'cloud').
 */
export function resolveRecordSyncStatus(params: {
  isSignedIn: boolean;
  entityId: string;
  pendingIds: string[];
  overallSyncStatus: 'guest' | 'syncing' | 'synced' | 'pending' | 'error';
}): RecordSyncStatus {
  if (!params.isSignedIn) return 'guest';
  const cleanId = normalizeIdForCompare(params.entityId);
  const isPending = params.pendingIds.some((id) => normalizeIdForCompare(id) === cleanId);
  if (isPending) {
    return params.overallSyncStatus === 'error' ? 'error' : 'pending';
  }
  return 'synced';
}
