import type {
  AdaptationDecisionRecord,
  AssessmentRecord,
  CoachingNotification,
  GoalId,
  PlanWeek,
  TrainingPlan,
  UserProfile,
  WorkoutLog,
} from '../types/fitness';
import { isWorkoutLogFullCompletion } from './progressionRules';

export interface DatasetSnapshot {
  profile: UserProfile;
  assessments: AssessmentRecord[];
  plans: TrainingPlan[];
  workouts: WorkoutLog[];
  notifications: CoachingNotification[];
}

export interface MergeResult {
  merged: DatasetSnapshot;
  toUpload: {
    saveProfile: boolean;
    assessments: AssessmentRecord[];
    plans: TrainingPlan[];
    planUpdates: TrainingPlan[];
    workouts: WorkoutLog[];
    notifications: CoachingNotification[];
  };
  stats: {
    migratedAssessments: number;
    migratedPlans: number;
    mergedCompletedDays: number;
    migratedWorkouts: number;
    migratedNotifications: number;
    skippedDuplicates: number;
  };
}

export function sanitizeDocId(raw: string): string {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 120);
  return cleaned.length > 0 ? cleaned : `id-${Date.now()}`;
}

/**
 * Recursively strips `undefined` values so Firestore setDoc/updateDoc never throw
 * "Unsupported field value: undefined". Preserves nulls, numbers, booleans, arrays, plain objects.
 */
export function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

function minuteKey(iso?: string): string {
  if (!iso) return '';
  return iso.slice(0, 16);
}

function stableAnswersKey(answers: AssessmentRecord['answers']): string {
  const sortedKeys = Object.keys(answers || {}).sort();
  const normalized: Record<string, unknown> = {};
  for (const k of sortedKeys) {
    const val = answers[k];
    normalized[k] = Array.isArray(val) ? [...val].map(String).sort() : val;
  }
  return JSON.stringify(normalized);
}

export function assessmentFingerprint(a: AssessmentRecord): string {
  return `${a.goalId}|${a.durationMonths}|${minuteKey(a.createdAt)}|${stableAnswersKey(a.answers)}`;
}

export function planFingerprint(p: TrainingPlan): string {
  return `${p.goalId}|${p.durationMonths}|${p.planTitle.trim().toLowerCase()}|${minuteKey(p.createdAt)}`;
}

export function workoutFingerprint(w: WorkoutLog): string {
  return `${w.goalId}|${sanitizeDocId(w.planId)}|${w.weekNumber}|${w.dayId}|${minuteKey(w.createdAt)}|${Math.round(w.durationSeconds || 0)}`;
}

export function notificationFingerprint(n: CoachingNotification): string {
  return `${n.kind}|${n.goalId || ''}|${n.title.trim().toLowerCase()}|${minuteKey(n.createdAt)}`;
}

function sortByCreatedDesc<T extends { createdAt: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const ta = Date.parse(a.createdAt || '') || 0;
    const tb = Date.parse(b.createdAt || '') || 0;
    return tb - ta;
  });
}

function unionGoals(cloudGoals: GoalId[], guestGoals: GoalId[]): GoalId[] {
  const set = new Set<GoalId>([...cloudGoals, ...guestGoals]);
  return Array.from(set).slice(0, 8);
}

function unionStrings(primary: string[], secondary: string[], max: number): string[] {
  const set = new Set<string>([...primary, ...secondary].filter(Boolean));
  return Array.from(set).slice(0, max);
}

function pushupDayIdentity(w: WorkoutLog): string {
  return `${sanitizeDocId(w.planId)}|w${Math.max(1, Math.round(w.weekNumber || 1))}|${sanitizeDocId(w.dayId)}`;
}

function logTimeMs(w: WorkoutLog): number {
  const raw = w.feedback?.completedAt || w.createdAt || '';
  const t = Date.parse(raw);
  return Number.isFinite(t) && t > 0 ? t : Number.MAX_SAFE_INTEGER;
}

/**
 * Safely deduplicates a local list of records (used for both Guest and signed-in displays).
 * When `pushupOnlyPlanIds` or `pullupOnlyPlanIds` is supplied, completed days for those
 * standalone goals are strictly deduplicated by (planId, weekNumber, dayId), preserving
 * the EARLIEST original full completion report across offline retries, duration drift,
 * and sync replays.
 * All other goals (and Full Body Workout) retain exact existing behavior.
 */
export function deduplicateWorkouts(
  list: WorkoutLog[],
  pushupOnlyPlanIds?: Set<string>,
  pullupOnlyPlanIds?: Set<string>,
): WorkoutLog[] {
  const seenIds = new Set<string>();
  const seenFp = new Set<string>();
  const canonicalFullByDay = new Map<string, WorkoutLog>();
  const out: WorkoutLog[] = [];

  const isTrackedStandalonePlan = (cleanPlanId: string): boolean =>
    Boolean(pushupOnlyPlanIds?.has(cleanPlanId)) ||
    Boolean(pullupOnlyPlanIds?.has(cleanPlanId));

  // First pass: for Push-up-only and Pull-up-only full completions, lock in the earliest original record per day
  if (
    (pushupOnlyPlanIds && pushupOnlyPlanIds.size > 0) ||
    (pullupOnlyPlanIds && pullupOnlyPlanIds.size > 0)
  ) {
    for (const w of list) {
      const cleanPlanId = sanitizeDocId(w.planId);
      if (!isTrackedStandalonePlan(cleanPlanId)) continue;
      if (!isWorkoutLogFullCompletion(w)) continue;
      const key = pushupDayIdentity(w);
      const prev = canonicalFullByDay.get(key);
      if (!prev) {
        canonicalFullByDay.set(key, { ...w, id: sanitizeDocId(w.id) });
      } else {
        const wT = logTimeMs(w);
        const pT = logTimeMs(prev);
        const wCreated = Date.parse(w.createdAt || '') || Number.MAX_SAFE_INTEGER;
        const pCreated = Date.parse(prev.createdAt || '') || Number.MAX_SAFE_INTEGER;
        const wId = sanitizeDocId(w.id);
        const pId = sanitizeDocId(prev.id);
        if (wT < pT || (wT === pT && (wCreated < pCreated || (wCreated === pCreated && wId < pId)))) {
          canonicalFullByDay.set(key, { ...w, id: wId });
        }
      }
    }
  }

  for (const w of sortByCreatedDesc(list)) {
    const id = sanitizeDocId(w.id);
    const cleanPlanId = sanitizeDocId(w.planId);
    const isTrackedFull =
      isTrackedStandalonePlan(cleanPlanId) && isWorkoutLogFullCompletion(w);

    if (isTrackedFull) {
      const key = pushupDayIdentity(w);
      const canonical = canonicalFullByDay.get(key);
      if (canonical && sanitizeDocId(canonical.id) !== id) {
        // Skip duplicate full completion so original report is preserved
        continue;
      }
    }

    const fp = workoutFingerprint(w);
    if (seenIds.has(id) || seenFp.has(fp)) continue;
    seenIds.add(id);
    seenFp.add(fp);
    out.push({ ...w, id });
  }
  return out;
}

export function deduplicatePlans(list: TrainingPlan[]): TrainingPlan[] {
  const seenIds = new Set<string>();
  const seenFp = new Set<string>();
  const out: TrainingPlan[] = [];
  for (const p of sortByCreatedDesc(list)) {
    const id = sanitizeDocId(p.id);
    const fp = planFingerprint(p);
    if (seenIds.has(id) || seenFp.has(fp)) continue;
    seenIds.add(id);
    seenFp.add(fp);
    out.push({ ...p, id });
  }
  return out;
}

export function deduplicateAssessments(list: AssessmentRecord[]): AssessmentRecord[] {
  const seenIds = new Set<string>();
  const seenFp = new Set<string>();
  const out: AssessmentRecord[] = [];
  for (const a of sortByCreatedDesc(list)) {
    const id = sanitizeDocId(a.id);
    const fp = assessmentFingerprint(a);
    if (seenIds.has(id) || seenFp.has(fp)) continue;
    seenIds.add(id);
    seenFp.add(fp);
    out.push({ ...a, id });
  }
  return out;
}

/**
 * Safe merge strategy for Guest-to-Account migration:
 * - Cloud data is ALWAYS preserved as the source of truth (never silently overwritten).
 * - Guest records that don't already exist in cloud (by ID or semantic fingerprint) are queued for upload.
 * - If a guest and cloud share the same plan ID and guest marked additional days completed,
 *   completion flags are safely unioned (unless the cloud plan is already completed).
 * - If guest has a unique active plan for a goal that already has an active cloud plan,
 *   the migrated guest plan is stored as 'paused' so both plans are preserved cleanly.
 */
export interface PlanWeeksMergeResult {
  weeks: PlanWeek[];
  changed: boolean;
  mergedCompletedDays: number;
}

/**
 * Safely merges a local/incoming plan's week/day progress into a base/remote plan.
 * - Completed day flags are strictly monotonic (completed: true never regresses to false).
 * - Recorded Phase 4 adaptation decisions are unioned by sourceWorkoutId so stale
 *   snapshots never revert accepted/declined decisions back to pending.
 */
export function mergePlanWeeksSafely(
  baseWeeks: PlanWeek[],
  incomingWeeks: PlanWeek[],
): PlanWeeksMergeResult {
  let changed = false;
  let mergedCompletedDays = 0;

  const weeks = baseWeeks.map((baseWeek) => {
    const incomingWeek = incomingWeeks.find((w) => w.weekNumber === baseWeek.weekNumber);
    if (!incomingWeek) return baseWeek;

    const days = baseWeek.days.map((baseDay) => {
      const incomingDay = incomingWeek.days.find((d) => d.id === baseDay.id);
      if (!incomingDay) return baseDay;

      let dayChanged = false;
      let nextDay = { ...baseDay };

      if (!baseDay.completed && incomingDay.completed) {
        nextDay = {
          ...nextDay,
          completed: true,
          completedAt: incomingDay.completedAt || new Date().toISOString(),
        };
        dayChanged = true;
        mergedCompletedDays += 1;
      }

      if (!nextDay.adaptationNote && incomingDay.adaptationNote) {
        nextDay.adaptationNote = incomingDay.adaptationNote;
        dayChanged = true;
      }

      const baseDecisions = Array.isArray(baseDay.adaptationDecisions)
        ? baseDay.adaptationDecisions
        : [];
      const incomingDecisions = Array.isArray(incomingDay.adaptationDecisions)
        ? incomingDay.adaptationDecisions
        : [];
      if (incomingDecisions.length > 0) {
        const seen = new Set(baseDecisions.map((d) => d.sourceWorkoutId || `${d.status}:${d.decidedAt}`));
        const added: AdaptationDecisionRecord[] = [];
        for (const dec of incomingDecisions) {
          const key = dec.sourceWorkoutId || `${dec.status}:${dec.decidedAt}`;
          if (!seen.has(key)) {
            seen.add(key);
            added.push(dec);
          }
        }
        if (added.length > 0) {
          nextDay.adaptationDecisions = [...baseDecisions, ...added];
          dayChanged = true;
        }
      }

      if (!nextDay.appliedAdaptation && incomingDay.appliedAdaptation) {
        nextDay.appliedAdaptation = incomingDay.appliedAdaptation;
        dayChanged = true;
      }
      if (!nextDay.declinedAdaptation && incomingDay.declinedAdaptation) {
        nextDay.declinedAdaptation = incomingDay.declinedAdaptation;
        dayChanged = true;
      }

      const allDecisions = nextDay.adaptationDecisions || [];
      const pendingSrc = nextDay.pendingAdaptationSourceWorkoutId;
      if (
        nextDay.pendingAdaptation &&
        pendingSrc &&
        allDecisions.some((dec) => dec.sourceWorkoutId === pendingSrc)
      ) {
        nextDay.pendingAdaptation = null;
        nextDay.pendingAdaptationSourceWorkoutId = undefined;
        dayChanged = true;
      } else if (!nextDay.pendingAdaptation && incomingDay.pendingAdaptation) {
        const inSrc = incomingDay.pendingAdaptationSourceWorkoutId;
        const alreadyDecided =
          Boolean(inSrc) && allDecisions.some((dec) => dec.sourceWorkoutId === inSrc);
        if (!alreadyDecided) {
          nextDay.pendingAdaptation = incomingDay.pendingAdaptation;
          nextDay.pendingAdaptationSourceWorkoutId = inSrc;
          dayChanged = true;
        }
      }

      if (nextDay.recordedTestMaxReps === undefined && typeof incomingDay.recordedTestMaxReps === 'number') {
        nextDay.recordedTestMaxReps = incomingDay.recordedTestMaxReps;
        nextDay.recordedTestAt = incomingDay.recordedTestAt || new Date().toISOString();
        nextDay.testSkipped = false;
        dayChanged = true;
      } else if (
        !nextDay.testSkipped &&
        incomingDay.testSkipped &&
        !nextDay.completed &&
        nextDay.recordedTestMaxReps === undefined
      ) {
        nextDay.testSkipped = true;
        nextDay.testSkippedReason = incomingDay.testSkippedReason;
        dayChanged = true;
      }

      if (dayChanged) changed = true;
      return dayChanged ? nextDay : baseDay;
    });

    let nextWeek: PlanWeek = days.some((d, i) => d !== baseWeek.days[i]) ? { ...baseWeek, days } : baseWeek;

    if (incomingWeek.adaptivePushup) {
      const baseMeta = baseWeek.adaptivePushup;
      const inMeta = incomingWeek.adaptivePushup;
      if (!baseMeta) {
        nextWeek = { ...nextWeek, adaptivePushup: inMeta };
        changed = true;
      } else {
        let metaChanged = false;
        const mergedMeta = { ...baseMeta };
        if (typeof mergedMeta.achievedMaxReps !== 'number' && typeof inMeta.achievedMaxReps === 'number') {
          mergedMeta.achievedMaxReps = inMeta.achievedMaxReps;
          mergedMeta.testStatus = 'completed';
          metaChanged = true;
        } else if (mergedMeta.testStatus === 'pending' && inMeta.testStatus !== 'pending') {
          mergedMeta.testStatus = inMeta.testStatus;
          metaChanged = true;
        }
        if (metaChanged) {
          nextWeek = { ...nextWeek, adaptivePushup: mergedMeta };
          changed = true;
        }
      }
    }

    if (incomingWeek.adaptivePullup) {
      const baseMeta = baseWeek.adaptivePullup;
      const inMeta = incomingWeek.adaptivePullup;
      if (!baseMeta) {
        nextWeek = { ...nextWeek, adaptivePullup: inMeta };
        changed = true;
      } else {
        let metaChanged = false;
        const mergedMeta = { ...baseMeta };
        if (typeof mergedMeta.achievedMaxReps !== 'number' && typeof inMeta.achievedMaxReps === 'number') {
          mergedMeta.achievedMaxReps = inMeta.achievedMaxReps;
          mergedMeta.testStatus = 'completed';
          metaChanged = true;
        } else if (mergedMeta.testStatus === 'pending' && inMeta.testStatus !== 'pending') {
          mergedMeta.testStatus = inMeta.testStatus;
          metaChanged = true;
        }
        if (metaChanged) {
          nextWeek = { ...nextWeek, adaptivePullup: mergedMeta };
          changed = true;
        }
      }
    }

    return nextWeek;
  });

  // Preserve newly generated adaptive weeks (e.g. Week 2, Week 3, Week 4) present in incomingWeeks
  const existingWeekNums = new Set(weeks.map((w) => w.weekNumber));
  const extraWeeks = incomingWeeks
    .filter((w) => !existingWeekNums.has(w.weekNumber))
    .sort((a, b) => a.weekNumber - b.weekNumber);
  if (extraWeeks.length > 0) {
    weeks.push(...extraWeeks);
    weeks.sort((a, b) => a.weekNumber - b.weekNumber);
    changed = true;
  }

  return { weeks, changed, mergedCompletedDays };
}

/**
 * Merges a newer local or pending plan update onto an existing cloud plan without
 * losing newer completions or violating completed-plan immutability.
 */
export function mergePlanProgressSafely(
  baseCloudPlan: TrainingPlan,
  incomingLocalPlan: TrainingPlan,
): { merged: TrainingPlan; changed: boolean; mergedCompletedDays: number } {
  if (baseCloudPlan.status === 'completed') {
    return { merged: baseCloudPlan, changed: false, mergedCompletedDays: 0 };
  }

  const weekMerge = mergePlanWeeksSafely(baseCloudPlan.weeks, incomingLocalPlan.weeks);
  const isWeeklyPushup =
    baseCloudPlan.goalId === 'pushups' &&
    weekMerge.weeks.some((w) => w.adaptivePushup?.version === 2 || w.days.some((d) => d.isWeeklyTest));
  const isWeeklyPullup =
    baseCloudPlan.goalId === 'pullups' &&
    weekMerge.weeks.some((w) => w.adaptivePullup?.version === 2 || w.days.some((d) => d.isWeeklyTest));
  const isWeeklyAdaptive = isWeeklyPushup || isWeeklyPullup;
  const allDone =
    weekMerge.weeks.length > 0 &&
    (!isWeeklyAdaptive || weekMerge.weeks.length >= 4) &&
    weekMerge.weeks.every((w) => w.days.every((d) => d.completed || d.testSkipped));
  const nextStatus: TrainingPlan['status'] = allDone ? 'completed' : baseCloudPlan.status;
  const statusChanged = nextStatus !== baseCloudPlan.status;

  if (!weekMerge.changed && !statusChanged) {
    return { merged: baseCloudPlan, changed: false, mergedCompletedDays: 0 };
  }

  return {
    merged: {
      ...baseCloudPlan,
      weeks: weekMerge.weeks,
      status: nextStatus,
      updatedAt:
        incomingLocalPlan.updatedAt && incomingLocalPlan.updatedAt > baseCloudPlan.updatedAt
          ? incomingLocalPlan.updatedAt
          : new Date().toISOString(),
    },
    changed: true,
    mergedCompletedDays: weekMerge.mergedCompletedDays,
  };
}

export function mergeGuestIntoCloud(
  cloud: DatasetSnapshot,
  cloudHasProfile: boolean,
  guest: DatasetSnapshot,
  authEmail: string,
  authDisplayName: string,
  guestHasModifiedProfile: boolean,
): MergeResult {
  const stats = {
    migratedAssessments: 0,
    migratedPlans: 0,
    mergedCompletedDays: 0,
    migratedWorkouts: 0,
    migratedNotifications: 0,
    skippedDuplicates: 0,
  };

  // 1. Profile merge: cloud always wins on scalar conflicts; union activeGoals & equipment safely
  let mergedProfile: UserProfile;
  let saveProfile = false;
  if (!cloudHasProfile) {
    mergedProfile = {
      ...guest.profile,
      displayName: (guest.profile.displayName && guest.profile.displayName !== 'Athlete'
        ? guest.profile.displayName
        : authDisplayName || guest.profile.displayName || 'Athlete').slice(0, 100),
      email: authEmail || guest.profile.email || '',
      activeGoals: unionGoals(guest.profile.activeGoals, []),
      equipment: unionStrings(guest.profile.equipment, ['none'], 12),
      updatedAt: new Date().toISOString(),
    };
    saveProfile = true;
  } else {
    const combinedGoals = unionGoals(cloud.profile.activeGoals, guestHasModifiedProfile ? guest.profile.activeGoals : []);
    const combinedEquipment = unionStrings(
      cloud.profile.equipment,
      guestHasModifiedProfile ? guest.profile.equipment : [],
      12,
    );
    const goalsChanged = combinedGoals.length !== cloud.profile.activeGoals.length;
    const eqChanged = combinedEquipment.length !== cloud.profile.equipment.length;
    const nextWeight =
      cloud.profile.weightKg ?? (guestHasModifiedProfile ? guest.profile.weightKg : undefined);
    const nextHeight =
      cloud.profile.heightCm ?? (guestHasModifiedProfile ? guest.profile.heightCm : undefined);
    const nextGender =
      cloud.profile.gender ?? (guestHasModifiedProfile ? guest.profile.gender : undefined);
    const nextOnboarding =
      cloud.profile.onboardingCompleted ??
      (guestHasModifiedProfile ? guest.profile.onboardingCompleted : undefined);
    const metricsChanged =
      nextWeight !== cloud.profile.weightKg ||
      nextHeight !== cloud.profile.heightCm ||
      nextGender !== cloud.profile.gender ||
      nextOnboarding !== cloud.profile.onboardingCompleted;

    mergedProfile = {
      ...cloud.profile,
      email: authEmail || cloud.profile.email,
      weightKg: nextWeight,
      heightCm: nextHeight,
      gender: nextGender,
      onboardingCompleted: nextOnboarding,
      activeGoals: combinedGoals,
      equipment: combinedEquipment,
    };
    saveProfile = goalsChanged || eqChanged || metricsChanged;
  }

  // 2. Assessments merge (cloud kept intact; unique guest assessments uploaded)
  const cloudAssessIds = new Set(cloud.assessments.map((a) => sanitizeDocId(a.id)));
  const cloudAssessFps = new Set(cloud.assessments.map(assessmentFingerprint));
  const assessmentsToUpload: AssessmentRecord[] = [];
  for (const ga of deduplicateAssessments(guest.assessments)) {
    const id = sanitizeDocId(ga.id);
    const fp = assessmentFingerprint(ga);
    if (cloudAssessIds.has(id) || cloudAssessFps.has(fp)) {
      stats.skippedDuplicates += 1;
      continue;
    }
    const clean = { ...ga, id };
    assessmentsToUpload.push(clean);
    cloudAssessIds.add(id);
    cloudAssessFps.add(fp);
    stats.migratedAssessments += 1;
  }
  const mergedAssessments = sortByCreatedDesc([...cloud.assessments, ...assessmentsToUpload]);

  // 3. Plans merge (cloud wins; union completed day flags on matching ID; unique guest plans preserved)
  const cloudPlanById = new Map(cloud.plans.map((p) => [sanitizeDocId(p.id), p]));
  const cloudPlanFps = new Set(cloud.plans.map(planFingerprint));
  const activeGoalsInCloud = new Set<GoalId>(
    cloud.plans.filter((p) => p.status === 'active').map((p) => p.goalId),
  );
  const plansToCreate: TrainingPlan[] = [];
  const planUpdates: TrainingPlan[] = [];
  const updatedCloudPlans = new Map(cloudPlanById);

  for (const gp of deduplicatePlans(guest.plans)) {
    const id = sanitizeDocId(gp.id);
    const existingCloud = cloudPlanById.get(id);
    if (existingCloud) {
      stats.skippedDuplicates += 1;
      const mergedResult = mergePlanProgressSafely(existingCloud, gp);
      stats.mergedCompletedDays += mergedResult.mergedCompletedDays;
      if (mergedResult.changed) {
        updatedCloudPlans.set(id, mergedResult.merged);
        planUpdates.push(mergedResult.merged);
      }
      continue;
    }

    const fp = planFingerprint(gp);
    if (cloudPlanFps.has(fp)) {
      stats.skippedDuplicates += 1;
      continue;
    }

    // Preserve both datasets: if cloud already has an active plan for the same goal,
    // migrate the guest plan as 'paused' so neither plan is overwritten or conflicted.
    const safeStatus: TrainingPlan['status'] =
      gp.status === 'active' && activeGoalsInCloud.has(gp.goalId) ? 'paused' : gp.status;
    if (safeStatus === 'active') activeGoalsInCloud.add(gp.goalId);

    const toCreate: TrainingPlan = {
      ...gp,
      id,
      status: safeStatus,
    };
    plansToCreate.push(toCreate);
    cloudPlanFps.add(fp);
    stats.migratedPlans += 1;
  }

  const mergedPlans = sortByCreatedDesc([
    ...Array.from(updatedCloudPlans.values()),
    ...plansToCreate,
  ]);

  // 4. Workouts merge (cloud kept intact; zero duplicate workouts by ID, fingerprint, or completed Push-up / Pull-up day)
  const pushupOnlyPlanIds = new Set<string>();
  const pullupOnlyPlanIds = new Set<string>();
  for (const p of [...cloud.plans, ...guest.plans]) {
    if (p.goalId === 'pushups' && !/full\s*body/i.test(p.goalTitle || '')) {
      pushupOnlyPlanIds.add(sanitizeDocId(p.id));
    }
    if (p.goalId === 'pullups' && !/full\s*body/i.test(p.goalTitle || '')) {
      pullupOnlyPlanIds.add(sanitizeDocId(p.id));
    }
  }
  const cloudWorkoutIds = new Set(cloud.workouts.map((w) => sanitizeDocId(w.id)));
  const cloudWorkoutFps = new Set(cloud.workouts.map(workoutFingerprint));
  const cloudCompletedStandaloneDays = new Set<string>();
  for (const cw of cloud.workouts) {
    const cleanP = sanitizeDocId(cw.planId);
    if ((pushupOnlyPlanIds.has(cleanP) || pullupOnlyPlanIds.has(cleanP)) && isWorkoutLogFullCompletion(cw)) {
      cloudCompletedStandaloneDays.add(pushupDayIdentity(cw));
    }
  }
  const workoutsToUpload: WorkoutLog[] = [];
  for (const gw of deduplicateWorkouts(guest.workouts, pushupOnlyPlanIds, pullupOnlyPlanIds)) {
    const id = sanitizeDocId(gw.id);
    const fp = workoutFingerprint(gw);
    const cleanP = sanitizeDocId(gw.planId);
    const isStandaloneFull =
      (pushupOnlyPlanIds.has(cleanP) || pullupOnlyPlanIds.has(cleanP)) &&
      isWorkoutLogFullCompletion(gw);
    const dayKey = isStandaloneFull ? pushupDayIdentity(gw) : '';
    if (
      cloudWorkoutIds.has(id) ||
      cloudWorkoutFps.has(fp) ||
      (isStandaloneFull && cloudCompletedStandaloneDays.has(dayKey))
    ) {
      stats.skippedDuplicates += 1;
      continue;
    }
    const clean = { ...gw, id };
    workoutsToUpload.push(clean);
    cloudWorkoutIds.add(id);
    cloudWorkoutFps.add(fp);
    if (isStandaloneFull) cloudCompletedStandaloneDays.add(dayKey);
    stats.migratedWorkouts += 1;
  }
  const mergedWorkouts = deduplicateWorkouts(
    sortByCreatedDesc([...cloud.workouts, ...workoutsToUpload]),
    pushupOnlyPlanIds,
    pullupOnlyPlanIds,
  );

  // 5. Notifications merge (capped at 30)
  const cloudNotifIds = new Set(cloud.notifications.map((n) => sanitizeDocId(n.id)));
  const cloudNotifFps = new Set(cloud.notifications.map(notificationFingerprint));
  const notificationsToUpload: CoachingNotification[] = [];
  for (const gn of sortByCreatedDesc(guest.notifications)) {
    const id = sanitizeDocId(gn.id);
    const fp = notificationFingerprint(gn);
    if (cloudNotifIds.has(id) || cloudNotifFps.has(fp)) {
      stats.skippedDuplicates += 1;
      continue;
    }
    const clean = { ...gn, id };
    notificationsToUpload.push(clean);
    cloudNotifIds.add(id);
    cloudNotifFps.add(fp);
    stats.migratedNotifications += 1;
  }
  const mergedNotifications = sortByCreatedDesc([
    ...cloud.notifications,
    ...notificationsToUpload,
  ]).slice(0, 30);

  return {
    merged: {
      profile: mergedProfile,
      assessments: mergedAssessments,
      plans: mergedPlans,
      workouts: mergedWorkouts,
      notifications: mergedNotifications,
    },
    toUpload: {
      saveProfile,
      assessments: assessmentsToUpload,
      plans: plansToCreate,
      planUpdates,
      workouts: workoutsToUpload,
      notifications: notificationsToUpload,
    },
    stats,
  };
}

export function isRetryableSyncError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  if (
    msg.includes('permission_denied') ||
    msg.includes('permission-denied') ||
    msg.includes('missing or insufficient permissions') ||
    msg.includes('invalid-argument') ||
    msg.includes('invalid argument') ||
    msg.includes('quota exceeded') ||
    msg.includes('resource-exhausted')
  ) {
    return false;
  }
  return true;
}

export function computeBackoffMs(attempts: number): number {
  const schedule = [2_000, 5_000, 15_000, 30_000, 60_000, 120_000];
  const idx = Math.min(Math.max(0, attempts - 1), schedule.length - 1);
  return schedule[idx];
}
