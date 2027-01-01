import type {
  AdaptationResult,
  ExperienceLevel,
  GoalId,
  PlanDay,
  PlanDurationMonths,
  PlanWeek,
  PostWorkoutFeedback,
  ProgramDifficulty,
  PullupWeekMeta,
  PushupWeekMeta,
  TrainingPlan,
  UserProfile,
} from '../types/fitness';
import {
  FUNCTIONAL_SUPPORT_EDUCATIONAL_NOTES,
  getExerciseById,
  isFunctionalSupportGoal,
  resolveAvailableExercisesForPlan,
  resolveFunctionalSupportGoalId,
} from '../data/exercises';
import { getGoalById } from '../data/goals';
import {
  getProgramDaysForWeekBucket,
  getStorageWeekCountForDuration,
  getTargetDaysForDuration,
} from './programDuration';
import {
  getPushupProgramDaysForWeek,
  PUSHUP_ADVANCED_MAIN_SET,
  PUSHUP_MAIN_SET,
  PUSHUP_WARMUP_SET,
  PUSHUP_WEEKLY_EVENT_OFFSETS,
  type PreviousWeekContextPayload,
} from './pushupWeekly';
import {
  getPullupProgramDaysForWeek,
  PULLUP_ADVANCED_MAIN_SET,
  PULLUP_ADVANCED_MIN_STRICT_REPS,
  PULLUP_MAIN_SET,
  PULLUP_WARMUP_SET,
  PULLUP_WEEKLY_EVENT_OFFSETS,
  type PullupPreviousWeekContextPayload,
} from './pullupWeekly';

export interface ServerHealth {
  ok: boolean;
  version: string;
  aiConfigured: boolean;
}

export async function fetchServerHealth(): Promise<ServerHealth | null> {
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()) as ServerHealth;
  } catch {
    return null;
  }
}

interface RawPlanDayPayload {
  dayNumber: number;
  programDay?: number;
  weekDay?: number;
  scheduledDate?: string;
  title: string;
  sessionType: PlanDay['sessionType'];
  estimatedMinutes: number;
  coachingNote: string;
  isWeeklyTest?: boolean;
  testTargetReps?: number;
  previousMaxReps?: number;
  exercises: {
    exerciseId: string;
    sets: number;
    reps: string;
    restSeconds: number;
    tempoNote: string;
  }[];
}

interface RawPlanWeekPayload {
  weekNumber: number;
  focus: string;
  progressionFocus?: string;
  recoveryGuidance?: string;
  adaptivePushup?: PushupWeekMeta;
  adaptivePullup?: PullupWeekMeta;
  days: RawPlanDayPayload[];
}

interface RawPlanPayload {
  plan?: {
    planTitle?: string;
    summary?: string;
    objectives?: string[];
    recoveryConsiderations?: string[];
    progressionCriteria?: string[];
    safetyCaveat?: string;
    startDate?: string;
    totalDays?: number;
    daysPerWeek?: number;
    difficulty?: ProgramDifficulty;
    checkpoints?: { week: number; label: string; guidance: string }[];
    weeks?: RawPlanWeekPayload[];
  };
  source?: string;
  error?: string;
  code?: string;
}

export async function requestAIPlan(params: {
  goalId: GoalId;
  durationMonths: PlanDurationMonths;
  difficulty?: ProgramDifficulty;
  startDate: string;
  profile: UserProfile;
  assessment: Record<string, string | number | boolean | string[]>;
  goalTitleOverride?: string;
  fullBody?: boolean;
}): Promise<TrainingPlan> {
  const goal = getGoalById(params.goalId);
  if (!goal) throw new Error('Unknown goal selected.');

  const resolvedGoalTitle = params.goalTitleOverride || goal.title;
  const programKey =
    typeof params.assessment.programKey === 'string'
      ? params.assessment.programKey
      : params.fullBody
        ? 'full_body'
        : undefined;
  const functionalSupportGoalId = resolveFunctionalSupportGoalId(params.goalId, programKey);
  const isFunctionalSupport = isFunctionalSupportGoal(params.goalId, programKey);
  const resolvedDifficulty: ProgramDifficulty =
    params.difficulty ||
    (params.assessment.difficulty === 'beginner' ||
    params.assessment.difficulty === 'normal' ||
    params.assessment.difficulty === 'challenging'
      ? params.assessment.difficulty
      : params.profile.experience === 'beginner'
        ? 'beginner'
        : params.profile.experience === 'advanced'
          ? 'challenging'
          : 'normal');

  const isPushupGoal = params.goalId === 'pushups' && !params.fullBody && programKey !== 'full_body';
  const isPullupGoal = params.goalId === 'pullups' && !params.fullBody && programKey !== 'full_body';
  const isAdaptiveWeeklyGoal = isPushupGoal || isPullupGoal;
  const effectiveDuration: PlanDurationMonths = isAdaptiveWeeklyGoal ? 1 : params.durationMonths;
  const targetDays = getTargetDaysForDuration(effectiveDuration);
  const expectedWeeks = getStorageWeekCountForDuration(effectiveDuration);

  // Filter exercise library strictly against user's selected equipment BEFORE sending to AI
  const exercisePool = resolveAvailableExercisesForPlan({
    goalId: params.goalId,
    programKey,
    fullBody: params.fullBody,
    selectedEquipment: params.profile.equipment,
  });

  if (exercisePool.length === 0) {
    throw new Error('No matching exercises were found for your selected equipment.');
  }

  const availableExercises = exercisePool.map((ex) => ({
    id: ex.id,
    name: ex.name,
    equipment: ex.equipmentLabel,
    requiredEquipment: ex.requiredEquipment || [],
    difficulty: ex.difficulty,
    category: ex.category || 'support',
    movementPattern: ex.movementPattern || 'mobility_flow',
    prescriptionMode: ex.prescriptionMode || (ex.isTimeBased ? 'time' : 'reps'),
    recommendedRestSeconds: ex.recommendedRestSeconds || 60,
  }));

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 180_000);

  let res: Response;
  try {
    res = await fetch('/api/ai/generate-plan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        goalId: params.goalId,
        goalTitle: resolvedGoalTitle,
        durationMonths: effectiveDuration,
        totalDays: targetDays,
        difficulty: resolvedDifficulty,
        startDate: params.startDate,
        profile: {
          age: params.profile.age,
          experience: params.profile.experience,
          equipment: params.profile.equipment,
          units: params.profile.units,
          ...(typeof params.profile.weightKg === 'number'
            ? { weightKg: params.profile.weightKg }
            : {}),
          ...(typeof params.profile.heightCm === 'number'
            ? { heightCm: params.profile.heightCm }
            : {}),
          ...(params.profile.gender ? { gender: params.profile.gender } : {}),
        },
        assessment: {
          ...params.assessment,
          durationMonths: effectiveDuration,
          ...(isAdaptiveWeeklyGoal ? { daysPerWeek: 5 } : {}),
          difficulty: resolvedDifficulty,
        },
        availableExercises,
      }),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Creating your programme took too long. Please try again.');
    }
    throw new Error(
      'Unable to connect right now. Check your internet connection and try again.',
    );
  } finally {
    window.clearTimeout(timeoutId);
  }

  const data = (await res.json().catch(() => ({}))) as RawPlanPayload;

  if (!res.ok || !data.plan) {
    throw new Error(data.error || 'Could not build your programme right now. Please try again.');
  }

  if (data.source !== 'ai') {
    throw new Error('Could not verify programme source. Please try again.');
  }

  const expectedDaysPerWeek = isAdaptiveWeeklyGoal ? 5 : Number(params.assessment.daysPerWeek);
  const expectedWeekCountForResponse = isAdaptiveWeeklyGoal ? 1 : expectedWeeks;
  const rawWeeks = Array.isArray(data.plan.weeks) ? data.plan.weeks : [];

  // Strictly validate complete storage week count (Push-up/Pull-up v2 return ONLY Week 1; others return 5 / 9 / 12)
  if (rawWeeks.length !== expectedWeekCountForResponse) {
    throw new Error(
      `An incomplete schedule was returned (${rawWeeks.length} of ${expectedWeekCountForResponse} blocks). Please try again.`,
    );
  }

  if (typeof data.plan.totalDays === 'number' && data.plan.totalDays !== targetDays) {
    throw new Error(
      `Schedule duration mismatch (got ${data.plan.totalDays} days instead of ${targetDays}). Please retry.`,
    );
  }

  const validExerciseIds = new Set(availableExercises.map((e) => e.id));
  const pushupApprovedSet = new Set<string>([...PUSHUP_WARMUP_SET, ...PUSHUP_MAIN_SET]);
  const pullupApprovedSet = new Set<string>([...PULLUP_WARMUP_SET, ...PULLUP_MAIN_SET]);
  const currentPushupMax = isPushupGoal ? Number(params.assessment.currentMaxReps || 0) : 0;
  const targetPushupReps = isPushupGoal ? Number(params.assessment.targetReps || 20) : 0;
  const currentPullupMax = isPullupGoal ? Number(params.assessment.currentMaxReps || 0) : 0;
  const targetPullupReps = isPullupGoal ? Number(params.assessment.targetReps || 5) : 0;
  let maxProgramDaySeen = 0;

  const validatedWeeks: PlanWeek[] = rawWeeks.map((w, idx) => {
    const expectedWeekNum = idx + 1;
    if (w.weekNumber !== expectedWeekNum) {
      throw new Error(
        `Received an out-of-order week schedule (expected Week ${expectedWeekNum}). Please retry.`,
      );
    }
    const expectedProgramDays = isPushupGoal
      ? getPushupProgramDaysForWeek(expectedWeekNum)
      : isPullupGoal
        ? getPullupProgramDaysForWeek(expectedWeekNum)
        : getProgramDaysForWeekBucket(
            effectiveDuration,
            expectedWeekNum,
            expectedDaysPerWeek || 3,
          );
    if (!Array.isArray(w.days) || w.days.length !== expectedProgramDays.length) {
      throw new Error(
        `Week ${expectedWeekNum} returned ${Array.isArray(w.days) ? w.days.length : 0} sessions instead of ${expectedProgramDays.length}. Please retry.`,
      );
    }

    const mappedDays: PlanDay[] = w.days.map((d, di) => {
      if (!Array.isArray(d.exercises) || d.exercises.length === 0) {
        throw new Error(
          `Week ${expectedWeekNum}, Session ${di + 1} has no exercises. Please retry.`,
        );
      }
      const resolvedProgramDay =
        typeof d.programDay === 'number' && d.programDay >= 1
          ? d.programDay
          : expectedProgramDays[di];
      if (isAdaptiveWeeklyGoal && resolvedProgramDay !== expectedProgramDays[di]) {
        throw new Error(
          `Week ${expectedWeekNum} day mismatch (expected Day ${expectedProgramDays[di]}, got ${resolvedProgramDay}). Please retry.`,
        );
      }
      if (resolvedProgramDay > targetDays) {
        throw new Error(
          `Session exceeded the ${targetDays}-day programme boundary. Please retry.`,
        );
      }
      if (resolvedProgramDay > maxProgramDaySeen) {
        maxProgramDaySeen = resolvedProgramDay;
      }

      const isTestDay = isPushupGoal
        ? di === PUSHUP_WEEKLY_EVENT_OFFSETS.length - 1 || Boolean(d.isWeeklyTest)
        : isPullupGoal
          ? di === PULLUP_WEEKLY_EVENT_OFFSETS.length - 1 || Boolean(d.isWeeklyTest)
          : Boolean(d.isWeeklyTest);

      const validatedExercises = d.exercises.map((ex) => {
        if (!validExerciseIds.has(ex.exerciseId)) {
          throw new Error(
            `Session "${d.title || `Week ${expectedWeekNum} Day ${di + 1}`}" referenced an unsupported exercise. Please try again.`,
          );
        }
        if (isPushupGoal && !pushupApprovedSet.has(ex.exerciseId)) {
          throw new Error(
            `Push-up session referenced an unapproved exercise (${ex.exerciseId}). Please retry.`,
          );
        }
        if (isPullupGoal && !pullupApprovedSet.has(ex.exerciseId)) {
          throw new Error(
            `Pull-up session referenced an unapproved exercise (${ex.exerciseId}). Please retry.`,
          );
        }
        if (
          isPushupGoal &&
          !isTestDay &&
          currentPushupMax <= 5 &&
          PUSHUP_ADVANCED_MAIN_SET.has(ex.exerciseId)
        ) {
          throw new Error(
            `Beginner Push-up plan included an advanced variation (${ex.exerciseId}). Please retry.`,
          );
        }
        if (
          isPullupGoal &&
          !isTestDay &&
          currentPullupMax < PULLUP_ADVANCED_MIN_STRICT_REPS &&
          PULLUP_ADVANCED_MAIN_SET.has(ex.exerciseId)
        ) {
          throw new Error(
            `Pull-up plan included an advanced variation (${ex.exerciseId}) too early. Please retry.`,
          );
        }
        return {
          exerciseId: ex.exerciseId,
          sets: Math.min(6, Math.max(1, Number(ex.sets) || 3)),
          reps: String(ex.reps || '8–10 reps'),
          restSeconds: Math.min(240, Math.max(15, Number(ex.restSeconds) || 60)),
          tempoNote: String(ex.tempoNote || 'Controlled tempo'),
        };
      });

      return {
        id: `w${expectedWeekNum}-d${d.dayNumber || di + 1}-${params.goalId}`,
        dayNumber: d.dayNumber || di + 1,
        programDay: resolvedProgramDay,
        weekDay: d.weekDay,
        scheduledDate: d.scheduledDate,
        title: String(d.title || `Week ${expectedWeekNum} Session ${di + 1}`),
        sessionType: d.sessionType,
        estimatedMinutes:
          Number(d.estimatedMinutes) || Number(params.assessment.minutesPerDay) || 25,
        coachingNote: String(d.coachingNote || 'Focus on controlled form and calm breathing.'),
        ...(isTestDay
          ? {
              isWeeklyTest: true,
              testTargetReps: isPullupGoal
                ? targetPullupReps || d.testTargetReps
                : typeof d.testTargetReps === 'number' && d.testTargetReps > 0
                  ? targetPushupReps || d.testTargetReps
                  : targetPushupReps || undefined,
              previousMaxReps: isPullupGoal
                ? typeof d.previousMaxReps === 'number'
                  ? d.previousMaxReps
                  : currentPullupMax
                : typeof d.previousMaxReps === 'number'
                  ? d.previousMaxReps
                  : currentPushupMax,
            }
          : {}),
        exercises: validatedExercises,
      };
    });

    return {
      weekNumber: expectedWeekNum,
      focus: String(w.focus || `Week ${expectedWeekNum}`),
      progressionFocus: w.progressionFocus ? String(w.progressionFocus) : undefined,
      recoveryGuidance: w.recoveryGuidance ? String(w.recoveryGuidance) : undefined,
      ...(isPushupGoal
        ? {
            adaptivePushup: {
              version: 2 as const,
              initialMaxReps: w.adaptivePushup?.initialMaxReps ?? currentPushupMax,
              targetReps: targetPushupReps || w.adaptivePushup?.targetReps || 20,
              minutesPerDay:
                w.adaptivePushup?.minutesPerDay ?? (Number(params.assessment.minutesPerDay) || 20),
              previousMaxReps: w.adaptivePushup?.previousMaxReps ?? currentPushupMax,
              testStatus: 'pending' as const,
              generatedAt: w.adaptivePushup?.generatedAt || new Date().toISOString(),
              generatedBy: 'ai' as const,
              adaptationSummary: w.adaptivePushup?.adaptationSummary,
              equipment: w.adaptivePushup?.equipment ?? params.profile.equipment,
              experience: w.adaptivePushup?.experience ?? params.profile.experience,
              profileSnapshot: w.adaptivePushup?.profileSnapshot ?? {
                age: params.profile.age,
                ...(typeof params.profile.weightKg === 'number'
                  ? { weightKg: params.profile.weightKg }
                  : {}),
                ...(typeof params.profile.heightCm === 'number'
                  ? { heightCm: params.profile.heightCm }
                  : {}),
                ...(params.profile.gender ? { gender: params.profile.gender } : {}),
              },
            },
          }
        : isPullupGoal
          ? {
              adaptivePullup: {
                version: 2 as const,
                initialMaxReps: w.adaptivePullup?.initialMaxReps ?? currentPullupMax,
                targetReps: targetPullupReps || w.adaptivePullup?.targetReps || 5,
                minutesPerDay:
                  w.adaptivePullup?.minutesPerDay ??
                  (Number(params.assessment.minutesPerDay) || 20),
                previousMaxReps: w.adaptivePullup?.previousMaxReps ?? currentPullupMax,
                testStatus: 'pending' as const,
                generatedAt: w.adaptivePullup?.generatedAt || new Date().toISOString(),
                generatedBy: 'ai' as const,
                adaptationSummary: w.adaptivePullup?.adaptationSummary,
                equipment: w.adaptivePullup?.equipment ?? params.profile.equipment,
                experience: w.adaptivePullup?.experience ?? params.profile.experience,
                profileSnapshot: w.adaptivePullup?.profileSnapshot ?? {
                  age: params.profile.age,
                  ...(typeof params.profile.weightKg === 'number'
                    ? { weightKg: params.profile.weightKg }
                    : {}),
                  ...(typeof params.profile.heightCm === 'number'
                    ? { heightCm: params.profile.heightCm }
                    : {}),
                  ...(params.profile.gender ? { gender: params.profile.gender } : {}),
                },
              },
            }
          : {}),
      days: mappedDays,
    };
  });

  if (maxProgramDaySeen < 1 || maxProgramDaySeen > targetDays) {
    throw new Error('Schedule dates did not fit the selected duration. Please retry.');
  }

  const nowIso = new Date().toISOString();
  const targetFocusRaw = params.assessment.targetPerformance;
  const targetLabel =
    isPushupGoal && targetPushupReps > 0
      ? `${targetPushupReps} consecutive strict push-ups`
      : isPullupGoal && targetPullupReps > 0
        ? `${targetPullupReps} consecutive strict pull-ups`
        : typeof targetFocusRaw === 'string' && targetFocusRaw.trim().length > 0
          ? goal.assessmentQuestions
              .find((q) => q.id === 'targetPerformance')
              ?.options?.find((o) => o.value === targetFocusRaw)?.label || targetFocusRaw.trim()
          : undefined;

  const fallbackCaveat =
    isFunctionalSupport && functionalSupportGoalId
      ? FUNCTIONAL_SUPPORT_EDUCATIONAL_NOTES[functionalSupportGoalId]
      : goal.medicalLimitationNote;

  return {
    id: `plan-${params.goalId}-${Date.now()}`,
    goalId: params.goalId,
    goalTitle: resolvedGoalTitle,
    planTitle:
      data.plan.planTitle ||
      `${resolvedGoalTitle} — ${effectiveDuration === 1 ? '30-Day' : `${effectiveDuration}-Month`} Plan (${targetDays} days)`,
    durationMonths: effectiveDuration,
    startDate: data.plan.startDate || params.startDate,
    targetFocus: targetLabel,
    experienceLevel: params.profile.experience as ExperienceLevel,
    difficulty: resolvedDifficulty,
    daysPerWeek: isAdaptiveWeeklyGoal
      ? 5
      : Number.isInteger(expectedDaysPerWeek) && expectedDaysPerWeek >= 2
        ? expectedDaysPerWeek
        : validatedWeeks[0].days.length,
    progressionStrategy:
      (data.plan.progressionCriteria && data.plan.progressionCriteria[0]) ||
      'Gradual weekly volume and control progression with scheduled recovery days.',
    summary: data.plan.summary || '',
    objectives: data.plan.objectives || [],
    recoveryConsiderations: data.plan.recoveryConsiderations || [],
    progressionCriteria: data.plan.progressionCriteria || [],
    safetyCaveat: data.plan.safetyCaveat || fallbackCaveat,
    checkpoints: data.plan.checkpoints || [],
    weeks: validatedWeeks,
    source: 'ai',
    status: 'active',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function requestPushupWeekAI(params: {
  weekNumber: 2 | 3 | 4;
  startDate: string;
  initialMaxReps: number;
  previousMaxReps: number;
  latestTestMaxReps: number | null;
  testSkipped: boolean;
  targetReps: number;
  minutesPerDay: number;
  profile: UserProfile;
  previousWeekSummary: PreviousWeekContextPayload;
}): Promise<{ week: PlanWeek; source: 'ai' }> {
  const exercisePool = resolveAvailableExercisesForPlan({
    goalId: 'pushups',
    selectedEquipment: params.profile.equipment,
  });
  const availableExercises = exercisePool.map((ex) => ({
    id: ex.id,
    name: ex.name,
    equipment: ex.equipmentLabel,
    requiredEquipment: ex.requiredEquipment || [],
    difficulty: ex.difficulty,
    category: ex.category || 'support',
    movementPattern: ex.movementPattern || 'horizontal_push',
    prescriptionMode: ex.prescriptionMode || (ex.isTimeBased ? 'time' : 'reps'),
    recommendedRestSeconds: ex.recommendedRestSeconds || 60,
  }));

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 120_000);

  let res: Response;
  try {
    res = await fetch('/api/ai/generate-pushup-week', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        weekNumber: params.weekNumber,
        startDate: params.startDate,
        initialMaxReps: params.initialMaxReps,
        previousMaxReps: params.previousMaxReps,
        latestTestMaxReps: params.latestTestMaxReps,
        testSkipped: params.testSkipped,
        targetReps: params.targetReps,
        minutesPerDay: params.minutesPerDay,
        profile: {
          age: params.profile.age,
          experience: params.profile.experience,
          equipment: params.profile.equipment,
          units: params.profile.units,
          ...(typeof params.profile.weightKg === 'number'
            ? { weightKg: params.profile.weightKg }
            : {}),
          ...(typeof params.profile.heightCm === 'number'
            ? { heightCm: params.profile.heightCm }
            : {}),
          ...(params.profile.gender ? { gender: params.profile.gender } : {}),
        },
        previousWeekSummary: params.previousWeekSummary,
        availableExercises,
      }),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error(`Creating Week ${params.weekNumber} took too long. Please try again.`);
    }
    throw new Error('Unable to reach the coaching server right now.');
  } finally {
    window.clearTimeout(timeoutId);
  }

  const data = (await res.json().catch(() => ({}))) as {
    week?: RawPlanWeekPayload;
    source?: string;
    error?: string;
  };

  if (!res.ok || !data.week) {
    throw new Error(data.error || `Could not generate Week ${params.weekNumber}.`);
  }
  if (data.source !== 'ai') {
    throw new Error('Could not verify AI coaching source for the next week.');
  }

  const expectedProgramDays = getPushupProgramDaysForWeek(params.weekNumber);
  if (!Array.isArray(data.week.days) || data.week.days.length !== expectedProgramDays.length) {
    throw new Error(
      `Week ${params.weekNumber} returned ${Array.isArray(data.week.days) ? data.week.days.length : 0} days instead of ${expectedProgramDays.length}.`,
    );
  }

  const validExerciseIds = new Set(availableExercises.map((e) => e.id));
  const pushupApprovedSet = new Set<string>([...PUSHUP_WARMUP_SET, ...PUSHUP_MAIN_SET]);
  const effectiveAbility =
    typeof params.latestTestMaxReps === 'number' && Number.isFinite(params.latestTestMaxReps)
      ? params.latestTestMaxReps
      : params.previousMaxReps;

  const days: PlanDay[] = data.week.days.map((d, di) => {
    const expectedProgramDay = expectedProgramDays[di];
    const isTestDay = di === PUSHUP_WEEKLY_EVENT_OFFSETS.length - 1;
    if (!Array.isArray(d.exercises) || d.exercises.length === 0) {
      throw new Error(`Week ${params.weekNumber}, session ${di + 1} has no exercises.`);
    }
    if (isTestDay && d.isWeeklyTest !== true) {
      throw new Error(`Week ${params.weekNumber} Sunday test day was missing test flag.`);
    }
    const validatedExercises = d.exercises.map((ex) => {
      if (!validExerciseIds.has(ex.exerciseId) || !pushupApprovedSet.has(ex.exerciseId)) {
        throw new Error(`Week ${params.weekNumber} referenced an unapproved exercise.`);
      }
      if (!isTestDay && effectiveAbility <= 5 && PUSHUP_ADVANCED_MAIN_SET.has(ex.exerciseId)) {
        throw new Error(
          `Week ${params.weekNumber} included an advanced variation (${ex.exerciseId}) too early.`,
        );
      }
      return {
        exerciseId: ex.exerciseId,
        sets: Math.min(6, Math.max(1, Number(ex.sets) || 3)),
        reps: String(ex.reps || '8–10 reps'),
        restSeconds: Math.min(240, Math.max(15, Number(ex.restSeconds) || 60)),
        tempoNote: String(ex.tempoNote || 'Controlled tempo'),
      };
    });

    return {
      id: `w${params.weekNumber}-d${d.dayNumber || di + 1}-pushups`,
      dayNumber: d.dayNumber || di + 1,
      programDay: expectedProgramDay,
      weekDay: d.weekDay,
      scheduledDate: d.scheduledDate,
      title: String(d.title || `Week ${params.weekNumber} Session ${di + 1}`),
      sessionType: d.sessionType,
      estimatedMinutes: Number(d.estimatedMinutes) || params.minutesPerDay || 20,
      coachingNote: String(d.coachingNote || 'Focus on controlled form and calm breathing.'),
      ...(isTestDay
        ? {
            isWeeklyTest: true,
            testTargetReps: params.targetReps, // Never lower user's original target!
            previousMaxReps: effectiveAbility,
          }
        : {}),
      exercises: validatedExercises,
    };
  });

  const validatedWeek: PlanWeek = {
    weekNumber: params.weekNumber,
    focus: String(data.week.focus || `Week ${params.weekNumber}`),
    progressionFocus: data.week.progressionFocus ? String(data.week.progressionFocus) : undefined,
    recoveryGuidance: data.week.recoveryGuidance ? String(data.week.recoveryGuidance) : undefined,
    adaptivePushup: {
      version: 2,
      initialMaxReps: params.initialMaxReps,
      targetReps: params.targetReps,
      minutesPerDay: params.minutesPerDay,
      previousMaxReps: effectiveAbility,
      testStatus: 'pending',
      generatedAt: data.week.adaptivePushup?.generatedAt || new Date().toISOString(),
      generatedBy: 'ai',
      adaptationSummary: data.week.adaptivePushup?.adaptationSummary,
      weeklyAnalysis: params.previousWeekSummary.analysis,
      equipment: params.profile.equipment,
      experience: params.profile.experience,
      profileSnapshot: {
        age: params.profile.age,
        ...(typeof params.profile.weightKg === 'number'
          ? { weightKg: params.profile.weightKg }
          : {}),
        ...(typeof params.profile.heightCm === 'number'
          ? { heightCm: params.profile.heightCm }
          : {}),
        ...(params.profile.gender ? { gender: params.profile.gender } : {}),
      },
    },
    days,
  };

  return { week: validatedWeek, source: 'ai' };
}

export async function requestPullupWeekAI(params: {
  weekNumber: 2 | 3 | 4;
  startDate: string;
  initialMaxReps: number;
  previousMaxReps: number;
  latestTestMaxReps: number | null;
  testSkipped: boolean;
  targetReps: number;
  minutesPerDay: number;
  profile: UserProfile;
  previousWeekSummary: PullupPreviousWeekContextPayload;
}): Promise<{ week: PlanWeek; source: 'ai' }> {
  const exercisePool = resolveAvailableExercisesForPlan({
    goalId: 'pullups',
    selectedEquipment: params.profile.equipment,
  });
  const availableExercises = exercisePool.map((ex) => ({
    id: ex.id,
    name: ex.name,
    equipment: ex.equipmentLabel,
    requiredEquipment: ex.requiredEquipment || [],
    difficulty: ex.difficulty,
    category: ex.category || 'pull',
    movementPattern: ex.movementPattern || 'vertical_pull',
    prescriptionMode: ex.prescriptionMode || (ex.isTimeBased ? 'time' : 'reps'),
    recommendedRestSeconds: ex.recommendedRestSeconds || 90,
  }));

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 120_000);

  let res: Response;
  try {
    res = await fetch('/api/ai/generate-pullup-week', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        weekNumber: params.weekNumber,
        startDate: params.startDate,
        initialMaxReps: params.initialMaxReps,
        previousMaxReps: params.previousMaxReps,
        latestTestMaxReps: params.latestTestMaxReps,
        testSkipped: params.testSkipped,
        targetReps: params.targetReps,
        minutesPerDay: params.minutesPerDay,
        profile: {
          age: params.profile.age,
          experience: params.profile.experience,
          equipment: params.profile.equipment,
          units: params.profile.units,
          ...(typeof params.profile.weightKg === 'number'
            ? { weightKg: params.profile.weightKg }
            : {}),
          ...(typeof params.profile.heightCm === 'number'
            ? { heightCm: params.profile.heightCm }
            : {}),
          ...(params.profile.gender ? { gender: params.profile.gender } : {}),
        },
        previousWeekSummary: params.previousWeekSummary,
        availableExercises,
      }),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error(`Creating Pull-up Week ${params.weekNumber} took too long. Please try again.`);
    }
    throw new Error('Unable to reach the coaching server right now.');
  } finally {
    window.clearTimeout(timeoutId);
  }

  const data = (await res.json().catch(() => ({}))) as {
    week?: RawPlanWeekPayload;
    source?: string;
    error?: string;
  };

  if (!res.ok || !data.week) {
    throw new Error(data.error || `Could not generate Pull-up Week ${params.weekNumber}.`);
  }
  if (data.source !== 'ai') {
    throw new Error('Could not verify AI coaching source for the next Pull-up week.');
  }

  const expectedProgramDays = getPullupProgramDaysForWeek(params.weekNumber);
  if (!Array.isArray(data.week.days) || data.week.days.length !== expectedProgramDays.length) {
    throw new Error(
      `Pull-up Week ${params.weekNumber} returned ${Array.isArray(data.week.days) ? data.week.days.length : 0} days instead of ${expectedProgramDays.length}.`,
    );
  }

  const validExerciseIds = new Set(availableExercises.map((e) => e.id));
  const pullupApprovedSet = new Set<string>([...PULLUP_WARMUP_SET, ...PULLUP_MAIN_SET]);
  const effectiveAbility =
    typeof params.latestTestMaxReps === 'number' && Number.isFinite(params.latestTestMaxReps)
      ? params.latestTestMaxReps
      : params.previousMaxReps;

  const days: PlanDay[] = data.week.days.map((d, di) => {
    const expectedProgramDay = expectedProgramDays[di];
    const isTestDay = di === PULLUP_WEEKLY_EVENT_OFFSETS.length - 1;
    if (!Array.isArray(d.exercises) || d.exercises.length === 0) {
      throw new Error(`Pull-up Week ${params.weekNumber}, session ${di + 1} has no exercises.`);
    }
    if (isTestDay && d.isWeeklyTest !== true) {
      throw new Error(`Pull-up Week ${params.weekNumber} Sunday test day was missing test flag.`);
    }
    const validatedExercises = d.exercises.map((ex) => {
      if (!validExerciseIds.has(ex.exerciseId) || !pullupApprovedSet.has(ex.exerciseId)) {
        throw new Error(`Pull-up Week ${params.weekNumber} referenced an unapproved exercise.`);
      }
      if (
        !isTestDay &&
        effectiveAbility < PULLUP_ADVANCED_MIN_STRICT_REPS &&
        PULLUP_ADVANCED_MAIN_SET.has(ex.exerciseId)
      ) {
        throw new Error(
          `Pull-up Week ${params.weekNumber} included an advanced variation (${ex.exerciseId}) too early.`,
        );
      }
      return {
        exerciseId: ex.exerciseId,
        sets: Math.min(6, Math.max(1, Number(ex.sets) || 3)),
        reps: String(ex.reps || '3–5 reps'),
        restSeconds: Math.min(240, Math.max(15, Number(ex.restSeconds) || 90)),
        tempoNote: String(ex.tempoNote || 'Controlled strict tempo'),
      };
    });

    return {
      id: `w${params.weekNumber}-d${d.dayNumber || di + 1}-pullups`,
      dayNumber: d.dayNumber || di + 1,
      programDay: expectedProgramDay,
      weekDay: d.weekDay,
      scheduledDate: d.scheduledDate,
      title: String(d.title || `Week ${params.weekNumber} Session ${di + 1}`),
      sessionType: d.sessionType,
      estimatedMinutes: Number(d.estimatedMinutes) || params.minutesPerDay || 20,
      coachingNote: String(d.coachingNote || 'Focus on strict pulling control and full recovery.'),
      ...(isTestDay
        ? {
            isWeeklyTest: true,
            testTargetReps: params.targetReps, // Never lower user's original target!
            previousMaxReps: effectiveAbility,
          }
        : {}),
      exercises: validatedExercises,
    };
  });

  const validatedWeek: PlanWeek = {
    weekNumber: params.weekNumber,
    focus: String(data.week.focus || `Week ${params.weekNumber}`),
    progressionFocus: data.week.progressionFocus ? String(data.week.progressionFocus) : undefined,
    recoveryGuidance: data.week.recoveryGuidance ? String(data.week.recoveryGuidance) : undefined,
    adaptivePullup: {
      version: 2,
      initialMaxReps: params.initialMaxReps,
      targetReps: params.targetReps,
      minutesPerDay: params.minutesPerDay,
      previousMaxReps: effectiveAbility,
      testStatus: 'pending',
      generatedAt: data.week.adaptivePullup?.generatedAt || new Date().toISOString(),
      generatedBy: 'ai',
      adaptationSummary: data.week.adaptivePullup?.adaptationSummary,
      weeklyAnalysis: params.previousWeekSummary.analysis,
      equipment: params.profile.equipment,
      experience: params.profile.experience,
      profileSnapshot: {
        age: params.profile.age,
        ...(typeof params.profile.weightKg === 'number'
          ? { weightKg: params.profile.weightKg }
          : {}),
        ...(typeof params.profile.heightCm === 'number'
          ? { heightCm: params.profile.heightCm }
          : {}),
        ...(params.profile.gender ? { gender: params.profile.gender } : {}),
      },
    },
    days,
  };

  return { week: validatedWeek, source: 'ai' };
}

export async function requestAIAdaptation(params: {
  goalId: GoalId;
  planTitle: string;
  fullBody?: boolean;
  difficulty?: ProgramDifficulty;
  equipment?: string[];
  dayTitle: string;
  feedback: PostWorkoutFeedback;
  exercises: {
    name: string;
    targetSets: number;
    completedSets: number;
    targetReps: string;
    actualReps: string;
  }[];
  nextSession: PlanDay | null;
  historySummary?: import('../types/fitness').AdaptationHistoryContext;
}): Promise<AdaptationResult> {
  const goal = getGoalById(params.goalId)!;
  const allowedPool = resolveAvailableExercisesForPlan({
    goalId: params.goalId,
    fullBody: params.fullBody,
    selectedEquipment: params.equipment || ['none'],
  });
  const allowedExerciseIds = allowedPool.map((e) => e.id);

  const res = await fetch('/api/ai/adapt-session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      goalId: params.goalId,
      goalTitle: goal.title,
      planTitle: params.planTitle,
      difficulty: params.difficulty,
      equipment: params.equipment,
      allowedExerciseIds,
      completedSession: {
        dayTitle: params.dayTitle,
        completedAsPlanned: params.feedback.completedAsPlanned,
        completionStatus: params.feedback.completionStatus,
        difficultyRpe: params.feedback.difficultyRpe,
        techniqueQuality: params.feedback.techniqueQuality,
        recoveryState: params.feedback.recoveryState,
        painReported: params.feedback.painReported,
        painNotes: params.feedback.painNotes || undefined,
        exercises: params.exercises,
      },
      historySummary: params.historySummary,
      nextSession: params.nextSession
        ? {
            id: params.nextSession.id,
            title: params.nextSession.title,
            exercises: params.nextSession.exercises.map((e) => ({
              exerciseId: e.exerciseId,
              name: getExerciseById(e.exerciseId)?.name || e.exerciseId,
              sets: e.sets,
              reps: e.reps,
              restSeconds: e.restSeconds,
            })),
          }
        : null,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    adaptation?: Omit<AdaptationResult, 'source'>;
    source?: string;
    error?: string;
  };

  if (!res.ok || !data.adaptation) {
    throw new Error(data.error || 'Could not compute AI session adaptation.');
  }

  const nextExById = new Map(
    (params.nextSession?.exercises || []).map((e) => [e.exerciseId, e]),
  );
  const allowedIdSet = new Set(allowedExerciseIds);
  const safeChanges = Array.isArray(data.adaptation.recommendedChanges)
    ? data.adaptation.recommendedChanges.filter((c) => {
        const base = nextExById.get(c.exerciseId);
        if (!base) return false;
        if (allowedIdSet.size > 0 && !allowedIdSet.has(c.exerciseId)) return false;
        return (
          c.newSets !== base.sets ||
          c.newReps.trim().toLowerCase() !== base.reps.trim().toLowerCase() ||
          c.newRestSeconds !== base.restSeconds
        );
      })
    : [];

  const isActionable = safeChanges.length > 0 && Boolean(params.nextSession);
  return {
    ...data.adaptation,
    recommendedChanges: safeChanges,
    source: data.source === 'ai' ? 'ai' : 'local_engine',
    status: isActionable ? 'pending' : undefined,
    targetDayId: params.nextSession?.id,
  };
}
