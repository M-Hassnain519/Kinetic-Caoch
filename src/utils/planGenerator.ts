import {
  FUNCTIONAL_SUPPORT_EDUCATIONAL_NOTES,
  isFunctionalSupportGoal,
  resolveAvailableExercisesForPlan,
  resolveFunctionalSupportGoalId,
} from '../data/exercises';
import { getGoalById } from '../data/goals';
import {
  addDaysIso,
  getProgramDaysForWeekBucket,
  getStorageWeekCountForDuration,
  getTargetDaysForDuration,
} from '../lib/programDuration';
import type {
  AdaptationResult,
  ExperienceLevel,
  GoalId,
  PlanCheckpoint,
  PlanDay,
  PlanDurationMonths,
  PlanExercise,
  PlanWeek,
  PostWorkoutFeedback,
  ProgramDifficulty,
  TrainingPlan,
} from '../types/fitness';

interface LocalPlanInput {
  goalId: GoalId;
  durationMonths: PlanDurationMonths;
  difficulty?: ProgramDifficulty;
  experience: ExperienceLevel;
  equipment?: string[];
  startDate?: string;
  fullBody?: boolean;
  assessment: Record<string, string | number | boolean | string[]>;
}

/**
 * Deterministic, safety-conscious offline coaching engine.
 * Used explicitly when the user chooses offline plan creation or when
 * the server AI endpoint is unavailable — never disguising itself as AI.
 */
export function buildLocalStructuredPlan(input: LocalPlanInput): TrainingPlan {
  const goal = getGoalById(input.goalId)!;
  const programKey =
    typeof input.assessment.programKey === 'string'
      ? input.assessment.programKey
      : input.fullBody
        ? 'full_body'
        : undefined;
  const functionalSupportGoalId = resolveFunctionalSupportGoalId(input.goalId, programKey);
  const isFunctionalSupport = isFunctionalSupportGoal(input.goalId, programKey);
  const selectedEquipment =
    input.equipment ||
    (Array.isArray(input.assessment.equipment)
      ? input.assessment.equipment.map(String)
      : ['none']);

  const exercises = resolveAvailableExercisesForPlan({
    goalId: input.goalId,
    programKey,
    fullBody: input.fullBody,
    selectedEquipment,
  });

  const targetDays = getTargetDaysForDuration(input.durationMonths);
  const totalWeeks = getStorageWeekCountForDuration(input.durationMonths);
  const startDate = input.startDate || new Date().toISOString().slice(0, 10);

  const daysPerWeekRaw = Number(input.assessment.daysPerWeek || 3);
  const daysPerWeek = Math.min(Math.max(daysPerWeekRaw, 2), 5);
  const minutesPerDay = Number(input.assessment.minutesPerDay || 25);
  const currentMax = Number(input.assessment.currentMaxReps ?? 0);
  const painNote = String(input.assessment.painOrLimitations || '').trim();
  const hasLimitation = painNote.length > 0 && painNote.toLowerCase() !== 'none';

  const difficulty: ProgramDifficulty =
    input.difficulty ||
    (input.experience === 'beginner'
      ? 'beginner'
      : input.experience === 'advanced'
        ? 'challenging'
        : 'normal');

  const formVar = String(input.assessment.formVariation || '').toLowerCase();
  const pullAbility = String(input.assessment.pullAbility || '').toLowerCase();
  const isStarter =
    difficulty === 'beginner' ||
    input.experience === 'beginner' ||
    (goal.id === 'pushups' && (currentMax < 5 || formVar === 'wall' || formVar === 'incline' || formVar === 'knee')) ||
    (goal.id === 'pullups' && (currentMax < 1 || pullAbility === 'hang_only' || pullAbility === 'assisted'));

  // Functional-support goals always keep their exact standardized 6-exercise selection;
  // difficulty scales workload (sets/reps/hold/rest) without dropping or swapping exercises.
  const selectedExercises = isFunctionalSupport
    ? exercises
    : (() => {
        const filtered = exercises.filter((e) =>
          isStarter ? e.difficulty !== 'advanced' : true,
        );
        return filtered.length >= 2 ? filtered : exercises;
      })();

  const weeks: PlanWeek[] = [];

  for (let w = 1; w <= totalWeeks; w++) {
    const isDeload = w % 4 === 0 || (input.durationMonths === 1 && w === 5) || (input.durationMonths === 2 && w === 9);
    const phaseLabel = isDeload
      ? 'Light Recovery & Check-in'
      : w <= 4
        ? 'Foundation & Movement Quality'
        : w <= 8
          ? 'Progressive Capacity'
          : 'Control & Endurance Integration';

    const volumeSetsBase = difficulty === 'beginner' ? 2 : difficulty === 'challenging' ? 3 : 3;
    const progressionBump = isDeload ? 0 : Math.floor((w - 1) / 3);
    const setsForPrimary = Math.min(
      isDeload ? 2 : volumeSetsBase + (difficulty === 'challenging' ? 1 : progressionBump >= 2 ? 1 : 0),
      4,
    );

    const sessionProgramDays = getProgramDaysForWeekBucket(
      input.durationMonths,
      w,
      daysPerWeek,
    );

    const days: PlanDay[] = sessionProgramDays.map((programDay, idxZero) => {
      const d = idxZero + 1;
      const isClosingLight = programDay >= targetDays - 1;
      const isRecoveryDay = isClosingLight || (d === sessionProgramDays.length && sessionProgramDays.length >= 4);
      const count = isRecoveryDay ? Math.min(3, selectedExercises.length) : Math.min(4, selectedExercises.length);

      const dayExercises: PlanExercise[] = selectedExercises
        .slice(0, count)
        .map((ex, idx) => {
          const rotatedEx =
            selectedExercises[(idx + d + w - 2) % selectedExercises.length] || ex;
          let repsLabel = rotatedEx.defaultRepsLabel;
          if (rotatedEx.isTimeBased) {
            const baseSec = isFunctionalSupport
              ? difficulty === 'beginner'
                ? 20
                : difficulty === 'challenging'
                  ? 35
                  : 25
              : isStarter
                ? 20
                : difficulty === 'challenging'
                  ? 35
                  : 30;
            const sec = isDeload ? baseSec : baseSec + Math.min(w - 1, 5) * 5;
            repsLabel = `${sec} sec`;
          } else if (goal.id === 'pushups' && rotatedEx.id === 'strict-pushup') {
            const ratio = isDeload ? 0.5 : difficulty === 'challenging' ? 0.7 : 0.6;
            const targetSet = Math.max(3, Math.round(currentMax * ratio) + progressionBump);
            repsLabel = `${targetSet}–${targetSet + 2} reps`;
          } else if (goal.id === 'pullups' && rotatedEx.id === 'strict-pullup') {
            const ratio = isDeload ? 0.5 : difficulty === 'challenging' ? 0.65 : 0.55;
            const targetSet = Math.max(1, Math.round(currentMax * ratio));
            repsLabel = `${targetSet}–${targetSet + 1} reps`;
          }

          return {
            exerciseId: rotatedEx.id,
            sets: isRecoveryDay ? 2 : idx === 0 ? setsForPrimary : Math.max(2, setsForPrimary - 1),
            reps: repsLabel,
            restSeconds: rotatedEx.isTimeBased
              ? 45
              : difficulty === 'beginner'
                ? 75
                : goal.category === 'strength'
                  ? 90
                  : 60,
            tempoNote: isDeload
              ? 'Smooth, relaxed form with 3 reps in reserve'
              : 'Controlled 2s lowering, calm breathing',
          };
        });

      return {
        id: `w${w}-d${d}-${goal.id}`,
        dayNumber: d,
        programDay,
        weekDay: ((programDay - 1) % 7) + 1,
        scheduledDate: addDaysIso(startDate, programDay - 1),
        title: isRecoveryDay
          ? `${goal.shortTitle} Light Control & Recovery`
          : `${goal.shortTitle} Day ${programDay}`,
        sessionType:
          goal.category === 'functional'
            ? isRecoveryDay
              ? 'recovery'
              : 'mobility'
            : isRecoveryDay
              ? 'recovery'
              : d === 2
                ? 'skill'
                : 'strength',
        estimatedMinutes: Math.max(15, Math.min(minutesPerDay, 45)),
        coachingNote: isDeload
          ? 'Keep effort light and steady to let joints and muscles recover.'
          : hasLimitation
            ? `Respect noted limitation (${painNote}). Reduce depth or stop immediately if pain increases.`
            : 'Leave 1–3 clean repetitions in reserve on every set. Prioritize good form over rushing.',
        exercises: dayExercises,
      };
    });

    weeks.push({
      weekNumber: w,
      focus: phaseLabel,
      progressionFocus: isDeload
        ? 'Consolidate control with reduced volume.'
        : 'Add slight control, time, or volume step-ups while keeping form crisp.',
      recoveryGuidance: 'Take rest days between training days and keep sleep and hydration steady.',
      days,
    });
  }

  const checkpoints: PlanCheckpoint[] = [
    {
      week: Math.min(totalWeeks, 5),
      label: 'Day 30 Review',
      guidance: goal.hasRepBenchmark
        ? 'Perform one calm fresh benchmark check with strict form — focus on consistency, not forced maxes.'
        : 'Reflect on movement smoothness, daily comfort, and balance confidence.',
    },
  ];
  if (input.durationMonths >= 2) {
    checkpoints.push({
      week: Math.min(totalWeeks, 9),
      label: 'Day 60 Check-in',
      guidance: 'Check recovery quality and form consistency before advancing.',
    });
  }
  if (input.durationMonths >= 3) {
    checkpoints.push({
      week: totalWeeks,
      label: 'Day 90 Completion',
      guidance: 'Compare logged notes and technique quality against Day 1 baseline.',
    });
  }

  const safetyCaveat =
    isFunctionalSupport && functionalSupportGoalId
      ? FUNCTIONAL_SUPPORT_EDUCATIONAL_NOTES[functionalSupportGoalId]
      : goal.medicalLimitationNote;

  const nowIso = new Date().toISOString();
  const resolvedTitle = input.fullBody ? 'Full Body Workout' : goal.title;
  return {
    id: `plan-${goal.id}-${Date.now()}`,
    goalId: goal.id,
    goalTitle: resolvedTitle,
    planTitle: `${resolvedTitle} — ${targetDays}-Day ${difficulty.charAt(0).toUpperCase() + difficulty.slice(1)} Plan`,
    durationMonths: input.durationMonths,
    startDate,
    difficulty,
    experienceLevel: input.experience,
    daysPerWeek,
    summary: `A structured ${targetDays}-day ${resolvedTitle.toLowerCase()} programme built at ${difficulty} pacing (${daysPerWeek} sessions/week, ~${minutesPerDay} min/session). Generated with the local safety-first coaching engine.`,
    objectives: [
      `Build reliable, pain-free ${resolvedTitle.toLowerCase()} mechanics at your current level.`,
      'Progress gradually with planned light recovery blocks.',
      'Track honest effort and recovery feedback to guide upcoming adjustments.',
    ],
    recoveryConsiderations: [
      'Take rest days between demanding strength sessions targeting the same muscles.',
      'Aim for steady sleep and hydration — lingering soreness means volume is too high.',
      'Never train to painful failure on consecutive days.',
    ],
    progressionCriteria: [
      'Only add reps or sets once all target sets feel smooth and controlled.',
      'Keep technique crisp before advancing difficulty.',
    ],
    safetyCaveat,
    checkpoints,
    weeks,
    source: 'local_engine',
    status: 'active',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function buildLocalAdaptation(
  feedback: PostWorkoutFeedback,
  nextDay: PlanDay | null,
  historyContext?: import('../types/fitness').AdaptationHistoryContext,
): AdaptationResult {
  const baseMeta = {
    targetDayId: nextDay?.id,
  };
  const pendingMeta =
    nextDay ? { ...baseMeta, status: 'pending' as const } : baseMeta;

  // Scenario E: Pain or discomfort ALWAYS overrides progression
  if (feedback.painReported) {
    return {
      ...pendingMeta,
      headline: 'Paused progression due to reported pain',
      explanation:
        'You noted pain or unusual discomfort during this session. Workload has NOT been increased. Rest the irritated area, keep movement strictly pain-free, and consult a qualified healthcare professional if symptoms persist.',
      adjustmentType: 'safety_pause',
      nextSessionGuidance:
        'Keep the next session strictly light and pain-free, or take an extra rest day until discomfort settles.',
      recommendedChanges: nextDay
        ? nextDay.exercises.map((ex) => ({
            exerciseId: ex.exerciseId,
            newSets: Math.max(1, ex.sets - 1),
            newReps: ex.reps,
            newRestSeconds: Math.min(180, ex.restSeconds + 30),
            reason: 'Reduced volume and added rest to avoid aggravating reported discomfort.',
          }))
        : [],
      seekProfessionalAdvice: true,
      source: 'local_engine',
    };
  }

  // Scenario C / High Fatigue: Deload or ease load when RPE >= 9, struggled form, or fatigued
  if (
    feedback.difficultyRpe >= 9 ||
    feedback.techniqueQuality === 'struggled' ||
    feedback.recoveryState === 'fatigued'
  ) {
    return {
      ...pendingMeta,
      headline: 'Workload eased for recovery',
      explanation:
        'High session difficulty, struggled form, or fatigue signals accumulated stress. Reducing one set on the next session protects technique and keeps momentum sustainable.',
      adjustmentType: 'deload',
      nextSessionGuidance:
        'Focus on calm control, extra rest between sets, and finishing with energy left in reserve.',
      recommendedChanges: nextDay
        ? nextDay.exercises.slice(0, 2).map((ex) => ({
            exerciseId: ex.exerciseId,
            newSets: Math.max(1, ex.sets - 1),
            newReps: ex.reps,
            newRestSeconds: Math.min(150, ex.restSeconds + 15),
            reason: 'Added rest and lowered set count to support recovery.',
          }))
        : [],
      seekProfessionalAdvice: false,
      source: 'local_engine',
    };
  }

  const isPartial =
    feedback.completionStatus === 'partial' || !feedback.completedAsPlanned;
  const recentPartialCount = historyContext?.consistency.partialSessionsRecent ?? 0;
  const missedCount = historyContext?.consistency.missedSessionsEstimated ?? 0;
  const priorWorkouts = historyContext?.previousWorkoutsCount ?? 0;

  // Scenario C: Incomplete / partial workouts — consolidate before adding load
  if (isPartial || recentPartialCount >= 2) {
    return {
      ...baseMeta,
      headline: 'Holding load steady after partial session',
      explanation:
        'Because this session was only partially completed, the plan avoids adding extra volume. Finishing the planned sets smoothly first builds a stronger base.',
      adjustmentType: 'maintain',
      nextSessionGuidance:
        'Aim to complete your planned sets cleanly with honest rest before increasing reps or sets.',
      recommendedChanges: [],
      seekProfessionalAdvice: false,
      source: 'local_engine',
    };
  }

  // Scenario D: Missed scheduled sessions — gentle re-entry, never spike load
  if (missedCount >= 2) {
    return {
      ...baseMeta,
      headline: 'Steady re-entry after missed sessions',
      explanation:
        `There are ${missedCount} earlier scheduled sessions still unchecked. Keeping volume steady lets you rebuild rhythm smoothly without trying to cram missed work.`,
      adjustmentType: 'maintain',
      nextSessionGuidance:
        'Focus on showing up consistently and keeping reps crisp rather than rushing progression.',
      recommendedChanges: [],
      seekProfessionalAdvice: false,
      source: 'local_engine',
    };
  }

  // Scenario F: Insufficient history (first session) — never invent trends or jump volume prematurely
  if (historyContext && priorWorkouts === 0) {
    return {
      ...baseMeta,
      headline: 'Baseline session logged — holding steady',
      explanation:
        'Your first recorded session establishes a real baseline. Keeping the next session as planned lets the coach confirm consistency before suggesting increases.',
      adjustmentType: 'maintain',
      nextSessionGuidance:
        'Repeat your steady tempo next session and log actual reps or hold times for every completed set.',
      recommendedChanges: [],
      seekProfessionalAdvice: false,
      source: 'local_engine',
    };
  }

  // Scenario A: Positive progress backed by clean completion, strict form, manageable effort & recovery
  if (
    feedback.difficultyRpe <= 6 &&
    feedback.techniqueQuality === 'strict' &&
    (feedback.recoveryState === 'fresh' || feedback.recoveryState === 'normal')
  ) {
    return {
      ...pendingMeta,
      headline: 'Small progression suggested',
      explanation:
        'You completed the session cleanly with strict form, manageable effort, and solid recovery. Adding one controlled set to the lead movement builds gradual progress.',
      adjustmentType: 'progress',
      nextSessionGuidance:
        'Add one clean set on your lead exercise only if form stays strict and pain-free.',
      recommendedChanges: nextDay
        ? nextDay.exercises.slice(0, 1).map((ex) => ({
            exerciseId: ex.exerciseId,
            newSets: Math.min(5, ex.sets + 1),
            newReps: ex.reps,
            newRestSeconds: ex.restSeconds,
            reason: 'Clean completion with strict form and low effort supports a conservative +1 set bump.',
          }))
        : [],
      seekProfessionalAdvice: false,
      source: 'local_engine',
    };
  }

  // Scenario B: Stable / unchanged performance — consolidate
  return {
    ...baseMeta,
    headline: 'Holding steady to consolidate form',
    explanation:
      'Your effort and recovery match the current workload well. Repeating this level builds reliable control before stepping up.',
    adjustmentType: 'maintain',
    nextSessionGuidance:
      'Keep rest intervals honest and focus on crisp tempo throughout every repetition.',
    recommendedChanges: [],
    seekProfessionalAdvice: false,
    source: 'local_engine',
  };
}
