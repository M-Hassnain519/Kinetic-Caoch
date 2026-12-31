import {
  FUNCTIONAL_SUPPORT_EDUCATIONAL_NOTES,
  isFunctionalSupportGoal,
  isPushupWarmupExercise,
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
  age?: number;
  heightCm?: number;
  weightKg?: number;
  gender?: string;
  assessment: Record<string, string | number | boolean | string[]>;
}

/**
 * Dedicated 30-day / 4-week Push-ups local coaching engine.
 * - Uses ONLY approved Push-up warm-up + main exercises filtered by equipment & ability.
 * - Weighs profile context (age, body size, experience) alongside actual push-up capacity
 *   — never using BMI alone to prescribe intensity.
 * - Orders Warm-up drills FIRST, Main Push-up work SECOND on every training day.
 */
function buildPushup30DayLocalPlan(input: LocalPlanInput): TrainingPlan {
  const goal = getGoalById('pushups')!;
  const selectedEquipment =
    input.equipment ||
    (Array.isArray(input.assessment.equipment)
      ? input.assessment.equipment.map(String)
      : ['none']);
  const available = resolveAvailableExercisesForPlan({
    goalId: 'pushups',
    programKey: 'pushups',
    fullBody: false,
    selectedEquipment,
  });
  const byId = new Map(available.map((ex) => [ex.id, ex]));
  const has = (id: string) => byId.has(id);

  const startDate = input.startDate || new Date().toISOString().slice(0, 10);
  const currentMax = Math.max(0, Math.round(Number(input.assessment.currentMaxReps ?? 0)));
  const rawTarget = Number(input.assessment.targetReps ?? 0);
  const targetReps =
    Number.isFinite(rawTarget) && rawTarget >= 1
      ? Math.max(currentMax, Math.round(rawTarget))
      : Math.max(currentMax + 8, 10);
  const minutesPerDay = Math.min(90, Math.max(10, Number(input.assessment.minutesPerDay || 20)));
  const age = Number(input.age ?? input.assessment.age ?? 28);
  const weightKg = Number(input.weightKg ?? 0);
  const isBeginner = currentMax <= 5;
  const isStrong = currentMax >= 15;
  const recoveryBufferSec = (age >= 42 ? 15 : 0) + (weightKg >= 95 ? 10 : 0);

  const difficulty: ProgramDifficulty = isBeginner
    ? 'beginner'
    : currentMax >= 20
      ? 'challenging'
      : 'normal';

  const pickWarmups = (variant: 'standard' | 'recovery'): PlanExercise[] => {
    const baseDrills: PlanExercise[] = [];
    if (has('wrist-circles-stretch')) {
      baseDrills.push({
        exerciseId: 'wrist-circles-stretch',
        sets: 1,
        reps: '30 sec',
        restSeconds: 15,
        tempoNote: 'Smooth circles both directions, gentle finger stretch',
      });
    }
    if (has('arm-circles')) {
      baseDrills.push({
        exerciseId: 'arm-circles',
        sets: 1,
        reps: '30 sec',
        restSeconds: 15,
        tempoNote: '15s forward, 15s backward, shoulders down',
      });
    }
    if (variant === 'standard' && has('arm-crossovers') && minutesPerDay >= 15) {
      baseDrills.push({
        exerciseId: 'arm-crossovers',
        sets: 1,
        reps: '30 sec',
        restSeconds: 15,
        tempoNote: 'Open chest wide, alternate top arm smoothly',
      });
    }
    if (has('scapular-pushup') && (minutesPerDay >= 20 || variant === 'recovery')) {
      baseDrills.push({
        exerciseId: 'scapular-pushup',
        sets: variant === 'recovery' ? 2 : 1,
        reps: '8–10 reps',
        restSeconds: 30,
        tempoNote: 'Arms locked straight, glide shoulder blades cleanly',
      });
    }
    const easyPushId = has('incline-pushup')
      ? 'incline-pushup'
      : has('knee-pushup') && (variant === 'recovery' || !isBeginner)
        ? 'knee-pushup'
        : null;
    if (easyPushId && (minutesPerDay >= 20 || isBeginner || variant === 'recovery')) {
      baseDrills.push({
        exerciseId: easyPushId,
        sets: variant === 'recovery' ? 2 : 1,
        reps: isBeginner ? '6–8 easy reps' : '8–10 easy reps',
        restSeconds: 35,
        tempoNote: 'Warm up chest and triceps, leave plenty in reserve',
      });
    }
    const maxWarmups = minutesPerDay <= 15 ? 2 : 3;
    return baseDrills.slice(0, variant === 'recovery' ? 3 : maxWarmups);
  };

  const makeMainForDay = (weekNum: number, sessionIdx: number, isCheckDay: boolean): PlanExercise[] => {
    const bump = weekNum === 1 ? 0 : weekNum === 2 ? 1 : weekNum === 3 ? 2 : weekNum === 4 ? 1 : 0;
    const isDeloadWeek = weekNum === 4;
    const baseStrictRest = (isBeginner ? 90 : isStrong ? 60 : 75) + recoveryBufferSec;

    if (isCheckDay) {
      const checkSets = 1;
      const checkRepLabel = isBeginner
        ? `Max clean reps (aim ${Math.max(currentMax + 1, Math.min(targetReps, currentMax + 3))}+)`
        : `Max clean reps (target ${Math.min(targetReps, currentMax + 4)}+ reps)`;
      return [
        ...(has('strict-pushup')
          ? [
              {
                exerciseId: 'strict-pushup',
                sets: checkSets,
                reps: checkRepLabel,
                restSeconds: 120 + recoveryBufferSec,
                tempoNote: 'Full chest-to-floor range, stop before form breaks',
              },
            ]
          : []),
      ];
    }

    const strictWorkReps = (() => {
      if (currentMax === 0) return null;
      if (isBeginner) {
        const base = Math.max(1, Math.min(3, Math.round(currentMax * 0.55)));
        const low = weekNum === 1 ? base : weekNum === 2 ? base : weekNum === 3 ? base + 1 : base;
        const high = weekNum === 1 ? base : weekNum === 2 ? base + 1 : weekNum === 3 ? base + 2 : base + 1;
        return low === high ? `${low} clean reps` : `${low}–${high} reps`;
      }
      const ratio = isDeloadWeek ? 0.55 : isStrong ? 0.65 : 0.6;
      const low = Math.max(4, Math.round(currentMax * ratio) + bump);
      return `${low}–${low + 2} reps`;
    })();

    const mainList: PlanExercise[] = [];

    if (isBeginner) {
      // Strictly NO diamond, pike, or decline push-ups for <= 5-rep beginners!
      const primaryAssistId = has('incline-pushup') ? 'incline-pushup' : 'knee-pushup';
      if (currentMax > 0 && has('strict-pushup') && sessionIdx !== 4) {
        mainList.push({
          exerciseId: 'strict-pushup',
          sets: sessionIdx === 1 ? 3 : 2,
          reps: strictWorkReps || '1–2 reps',
          restSeconds: baseStrictRest,
          tempoNote: 'Crisp full range, stop with 1 clean rep in reserve',
        });
      }
      if (currentMax >= 2 && has('pause-pushup') && sessionIdx === 2 && !isDeloadWeek) {
        mainList.push({
          exerciseId: 'pause-pushup',
          sets: 2,
          reps: `${Math.max(1, Math.min(3, currentMax - 1))} reps (2s pause)`,
          restSeconds: baseStrictRest + 15,
          tempoNote: 'Hold chest 2s just above floor without sagging',
        });
      }
      if (has(primaryAssistId)) {
        const assistLow = 6 + bump + (sessionIdx === 1 ? 1 : 0);
        mainList.push({
          exerciseId: primaryAssistId,
          sets: isDeloadWeek ? 2 : 3,
          reps: `${assistLow}–${assistLow + 2} reps`,
          restSeconds: 60 + recoveryBufferSec,
          tempoNote: '2s smooth lower, steady exhale pressing up',
        });
      }
      return mainList.slice(0, minutesPerDay <= 15 ? 2 : 3);
    }

    // Intermediate / Strong (>= 6 strict push-ups, e.g. Profile B: 20 -> 30)
    const primarySets = isDeloadWeek ? 3 : sessionIdx === 1 ? 4 : 3;
    const altOrder =
      sessionIdx === 0
        ? ['strict-pushup', 'pause-pushup']
        : sessionIdx === 1
          ? ['strict-pushup', has('decline-pushup') ? 'decline-pushup' : 'diamond-pushup']
          : sessionIdx === 2
            ? ['pause-pushup', 'pike-pushup']
            : ['diamond-pushup', has('decline-pushup') ? 'decline-pushup' : 'strict-pushup'];

    for (const id of altOrder) {
      if (!has(id) || mainList.some((m) => m.exerciseId === id)) continue;
      if (id === 'strict-pushup') {
        mainList.push({
          exerciseId: 'strict-pushup',
          sets: primarySets,
          reps: strictWorkReps || '10–12 reps',
          restSeconds: baseStrictRest,
          tempoNote: '2s lower, chest near floor, crisp drive up',
        });
      } else if (id === 'pause-pushup') {
        const pLow = Math.max(4, Math.round(currentMax * 0.42) + bump);
        mainList.push({
          exerciseId: 'pause-pushup',
          sets: isDeloadWeek ? 2 : 3,
          reps: `${pLow}–${pLow + 2} reps (2s pause)`,
          restSeconds: baseStrictRest + 15,
          tempoNote: '2-second bottom pause hovering above the floor',
        });
      } else if (id === 'diamond-pushup') {
        const dLow = Math.max(4, Math.round(currentMax * 0.4) + bump);
        mainList.push({
          exerciseId: 'diamond-pushup',
          sets: isDeloadWeek ? 2 : 3,
          reps: `${dLow}–${dLow + 2} reps`,
          restSeconds: baseStrictRest + 10,
          tempoNote: 'Elbows tucked close to ribs, steady triceps lock',
        });
      } else if (id === 'pike-pushup') {
        const pkLow = Math.max(5, Math.min(12, Math.round(currentMax * 0.35) + bump));
        mainList.push({
          exerciseId: 'pike-pushup',
          sets: isDeloadWeek ? 2 : 3,
          reps: `${pkLow}–${pkLow + 2} reps`,
          restSeconds: baseStrictRest + 10,
          tempoNote: 'Hips high, lower head forward between hands',
        });
      } else if (id === 'decline-pushup') {
        const decLow = Math.max(5, Math.round(currentMax * 0.45) + bump);
        mainList.push({
          exerciseId: 'decline-pushup',
          sets: isDeloadWeek ? 2 : 3,
          reps: `${decLow}–${decLow + 2} reps`,
          restSeconds: baseStrictRest + 15,
          tempoNote: 'Feet elevated on sturdy surface, braced flat torso',
        });
      }
    }

    if (minutesPerDay >= 30 && mainList.length < 3 && has('strict-pushup') && !mainList.some((m) => m.exerciseId === 'strict-pushup')) {
      mainList.push({
        exerciseId: 'strict-pushup',
        sets: 2,
        reps: strictWorkReps || '8–10 reps',
        restSeconds: baseStrictRest,
        tempoNote: 'Smooth volume finisher with 2 clean reps in reserve',
      });
    }
    return mainList.slice(0, minutesPerDay <= 15 ? 2 : 3);
  };

  const sessionTitles = [
    'Technique & Control',
    'Volume Build',
    'Tempo & Pause Strength',
    isBeginner ? 'Foundation Consolidation' : 'Variation & Endurance',
    'Active Recovery & Mobility',
  ];
  const weekFocusLabels = [
    'Foundation & Form',
    'Steady Volume Build',
    'Control & Variation',
    'Recovery Taper & Readiness',
    'Final Performance Check',
  ];

  const weeks: PlanWeek[] = [];
  for (let w = 1; w <= 5; w++) {
    const programDays = getProgramDaysForWeekBucket(1, w, 5);
    const days: PlanDay[] = programDays.map((programDay, idxZero) => {
      const isFinalCheck = w === 5 || programDay === 29;
      const isMidCheck = programDay === 15;
      const isRecoveryDay = !isFinalCheck && !isMidCheck && idxZero === 4;

      const warmups = pickWarmups(isRecoveryDay ? 'recovery' : 'standard');
      const main = isRecoveryDay ? [] : makeMainForDay(w, idxZero, isFinalCheck || isMidCheck);
      // Guarantee every Push-up day orders warm-up first, main second
      const dayExercises = [...warmups, ...main];
      // Prevent duplicates while preserving warm-up-first ordering
      const seen = new Set<string>();
      const deduped = dayExercises.filter((ex) => {
        if (seen.has(ex.exerciseId)) return false;
        seen.add(ex.exerciseId);
        return true;
      });
      const ordered = [
        ...deduped.filter((ex) => isPushupWarmupExercise(ex.exerciseId)),
        ...deduped.filter((ex) => !isPushupWarmupExercise(ex.exerciseId)),
      ];

      const coachingNote = isFinalCheck
        ? `Day ${programDay} strict check-in: warm up thoroughly, then test one clean unbroken set toward ${targetReps} reps.`
        : isMidCheck
          ? 'Mid-plan check-in: log honest clean reps with zero hip sag to guide Weeks 3–4.'
          : isRecoveryDay
            ? 'Light upper-body mobility and easy activation to keep wrists and shoulders fresh.'
            : isBeginner
              ? `Keep every strict rep crisp with ${baseBeginnerCue(currentMax)}. Rest fully between sets.`
              : `Leave 1–2 clean reps in reserve on every set. Focus on steady tempo toward ${targetReps} reps.`;

      return {
        id: `w${w}-d${idxZero + 1}-pushups`,
        dayNumber: idxZero + 1,
        programDay,
        weekDay: ((programDay - 1) % 7) + 1,
        scheduledDate: addDaysIso(startDate, programDay - 1),
        title: isFinalCheck
          ? 'Final Push-up Performance Check'
          : isMidCheck
            ? 'Mid-Plan Check & Control'
            : sessionTitles[idxZero] || `Push-ups Day ${programDay}`,
        sessionType: isRecoveryDay ? 'recovery' : idxZero === 2 ? 'skill' : 'strength',
        estimatedMinutes: isRecoveryDay ? Math.max(10, Math.min(15, minutesPerDay)) : Math.min(60, minutesPerDay),
        coachingNote,
        exercises: ordered,
      };
    });

    weeks.push({
      weekNumber: w,
      focus: weekFocusLabels[w - 1],
      progressionFocus:
        w === 4
          ? 'Ease fatigue while keeping clean pressing speed ahead of Day 29.'
          : w === 5
            ? 'Confirm progress with one calm strict benchmark set.'
            : 'Progress working reps gradually while keeping warm-ups crisp.',
      recoveryGuidance:
        age >= 42
          ? 'Prioritize sleep, gentle wrist warm-ups, and full 48h recovery between hard pressing days.'
          : 'Rest days sit between pressing blocks — hydrate and recover so every rep stays strict.',
      days,
    });
  }

  const nowIso = new Date().toISOString();
  return {
    id: `plan-pushups-${Date.now()}`,
    goalId: 'pushups',
    goalTitle: goal.title,
    planTitle: `30-Day Push-ups — ${currentMax} → ${targetReps} Reps`,
    durationMonths: 1,
    startDate,
    difficulty,
    experienceLevel: input.experience,
    daysPerWeek: 5,
    targetFocus: `${targetReps} consecutive strict push-ups`,
    summary: `A 30-day / 4-week Push-ups plan starting from ${currentMax} strict reps toward ${targetReps} reps (~${minutesPerDay} min/day). Generated locally using your profile and approved warm-up + main exercises.`,
    objectives: [
      'Open every training day with wrist, shoulder, and chest mobility warm-ups.',
      `Build clean submaximal pressing volume from your ${currentMax}-rep baseline.`,
      'Track Week 2 (Day 15) and Final (Day 29) strict-rep performance checks.',
    ],
    recoveryConsiderations: [
      'Scheduled active recovery and rest days protect wrists, elbows, and shoulders.',
      'Never force painful or sagging reps — stop each set with clean control.',
    ],
    progressionCriteria: [
      'Add reps only when every set finishes cleanly with steady tempo.',
      'Use Day 15 check-in performance to confirm Week 3–4 readiness.',
    ],
    safetyCaveat: goal.medicalLimitationNote,
    checkpoints: [
      {
        week: 3,
        label: 'Day 15 Check-in',
        guidance: 'Test one calm strict set after warm-up and compare against Day 1.',
      },
      {
        week: 5,
        label: 'Day 29 Final Check',
        guidance: 'Complete one fresh strict benchmark set and log your honest result.',
      },
    ],
    weeks,
    source: 'local_engine',
    status: 'active',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

function baseBeginnerCue(currentMax: number): string {
  return currentMax === 0 ? 'easy incline or knee angles' : 'controlled full chest-to-floor reps';
}

/**
 * Deterministic, safety-conscious offline coaching engine.
 * Used explicitly when the user chooses offline plan creation or when
 * the server AI endpoint is unavailable — never disguising itself as AI.
 */
export function buildLocalStructuredPlan(input: LocalPlanInput): TrainingPlan {
  const isFullBodyEarly = Boolean(
    input.fullBody ||
      (typeof input.assessment.programKey === 'string' &&
        input.assessment.programKey === 'full_body'),
  );
  if (input.goalId === 'pushups' && !isFullBodyEarly) {
    return buildPushup30DayLocalPlan(input);
  }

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
  const minutesPerDay = Math.min(90, Math.max(15, Number(input.assessment.minutesPerDay || 25)));
  const currentMax = Number(input.assessment.currentMaxReps ?? 0);
  const currentPushups = Math.max(0, Number(input.assessment.currentPushups ?? 0));
  const currentSquats = Math.max(0, Number(input.assessment.currentSquats ?? 0));
  const plankSeconds = Math.max(0, Number(input.assessment.plankSeconds ?? 0));
  const deadHangSeconds = Math.max(0, Number(input.assessment.deadHangSeconds ?? 0));
  const painNote = String(input.assessment.painOrLimitations || '').trim();
  const hasLimitation = painNote.length > 0 && painNote.toLowerCase() !== 'none';
  const targetPerformance = String(input.assessment.targetPerformance || '').trim();

  const difficulty: ProgramDifficulty =
    input.difficulty ||
    (input.experience === 'beginner'
      ? 'beginner'
      : input.experience === 'advanced'
        ? 'challenging'
        : 'normal');

  const formVar = String(input.assessment.formVariation || '').toLowerCase();
  const pullAbility = String(input.assessment.pullAbility || '').toLowerCase();
  const gripComfort = String(input.assessment.gripComfort || '').toLowerCase();
  const trainingFocus = String(input.assessment.trainingFocus || '').toLowerCase();
  const dailyComfort = String(
    input.assessment.dailyComfort || input.assessment.elbowComfort || input.assessment.footComfort || '',
  ).toLowerCase();
  const clinicalEval = String(input.assessment.clinicalEvaluation || '').toLowerCase();
  const activityLevel = String(
    input.assessment.activityHistory ||
      input.assessment.trainingBackground ||
      input.assessment.dailyLoad ||
      '',
  ).toLowerCase();
  const rawSymptoms = [
    ...(Array.isArray(input.assessment.symptoms) ? input.assessment.symptoms : []),
    ...(Array.isArray(input.assessment.elbowSymptoms) ? input.assessment.elbowSymptoms : []),
    ...(Array.isArray(input.assessment.footSymptoms) ? input.assessment.footSymptoms : []),
    ...(Array.isArray(input.assessment.functionalLimitations)
      ? input.assessment.functionalLimitations
      : []),
  ].map((s) => String(s).toLowerCase());
  const hasSymptomConcern = rawSymptoms.some((s) =>
    /(sharp|swelling|give|giving|lock|catch|numb|tingl|radiat|pain|ache|burn|pop)/i.test(s),
  );
  const isTenderGrip = goal.id === 'pullups' && gripComfort === 'tender';
  const isSensitiveSupport =
    isFunctionalSupport &&
    (dailyComfort === 'sensitive' ||
      dailyComfort === 'tender' ||
      dailyComfort === 'stairs_or_squats' ||
      dailyComfort === 'inner_outer_fatigue' ||
      dailyComfort === 'post_walk_ache' ||
      clinicalEval === 'not_yet' ||
      hasSymptomConcern);
  const isHighlySensitive =
    hasLimitation ||
    isTenderGrip ||
    dailyComfort === 'sensitive' ||
    dailyComfort === 'tender' ||
    clinicalEval === 'not_yet' ||
    hasSymptomConcern;
  const isActiveBackground = /(active|recreational|bar_or_weights|running_sports|bodyweight_push_pull)/.test(
    activityLevel,
  );
  const isFullBody = Boolean(input.fullBody || programKey === 'full_body');

  const isStarter =
    difficulty === 'beginner' ||
    input.experience === 'beginner' ||
    (goal.id === 'pushups' &&
      !isFullBody &&
      (currentMax < 5 || formVar === 'wall' || formVar === 'incline' || formVar === 'knee')) ||
    (goal.id === 'pullups' &&
      !isFullBody &&
      (currentMax < 1 || pullAbility === 'hang_only' || pullAbility === 'assisted')) ||
    (isFullBody &&
      (trainingFocus === 'joint_friendly' ||
        (currentPushups < 5 && currentSquats < 12 && plankSeconds < 25)));

  // Functional-support goals always keep their exact standardized 6-exercise selection;
  // difficulty & comfort/symptom signals scale workload without dropping or swapping exercises.
  const selectedExercises = isFunctionalSupport
    ? exercises
    : (() => {
        const filtered = exercises.filter((e) => {
          if ((isStarter || isTenderGrip) && e.difficulty === 'advanced') return false;
          if (!isFullBody && goal.id === 'pushups') {
            if (formVar === 'wall' && currentMax === 0) {
              if (['strict-pushup', 'wide-pushup', 'pause-pushup', 'diamond-pushup', 'pike-pushup', 'decline-pushup'].includes(e.id)) {
                return false;
              }
            }
            if (formVar === 'standard' && currentMax >= 15 && difficulty !== 'beginner') {
              if (e.id === 'wall-pushup' || e.id === 'knee-pushup') return false;
            }
          }
          if (!isFullBody && goal.id === 'pullups') {
            if ((pullAbility === 'hang_only' || (currentMax === 0 && isStarter)) && isTenderGrip) {
              if (['strict-pullup', 'chin-up', 'negative-pullup', 'top-hold-pullup'].includes(e.id)) {
                return false;
              }
            } else if (pullAbility === 'hang_only' && currentMax === 0) {
              if (['strict-pullup', 'chin-up'].includes(e.id)) return false;
            }
          }
          return true;
        });
        let pool = filtered.length >= 2 ? filtered : exercises;

        // Reorder pool so primary exercises match the user's actual starting ability / focus
        const priorityIds: string[] = [];
        if (goal.id === 'pushups' && !isFullBody) {
          if (formVar === 'wall') priorityIds.push('wall-pushup', 'incline-pushup', 'scapular-pushup');
          else if (formVar === 'incline')
            priorityIds.push('incline-pushup', 'knee-pushup', 'scapular-pushup');
          else if (formVar === 'knee')
            priorityIds.push('knee-pushup', 'eccentric-pushup', 'incline-pushup');
          else if (formVar === 'standard')
            priorityIds.push('strict-pushup', 'pause-pushup', 'diamond-pushup');
        } else if (goal.id === 'pullups' && !isFullBody) {
          if (pullAbility === 'hang_only')
            priorityIds.push('dead-hang', 'scapular-pullup', 'doorway-towel-row');
          else if (pullAbility === 'assisted')
            priorityIds.push('band-assisted-pullup', 'inverted-row', 'dead-hang');
          else if (pullAbility === 'negative')
            priorityIds.push('negative-pullup', 'top-hold-pullup', 'inverted-row');
          else if (pullAbility === 'strict')
            priorityIds.push('strict-pullup', 'chin-up', 'inverted-row');
        } else if (isFullBody) {
          // Interleave categories (round-robin) so Full Body days never stack 4–5 push exercises in a row
          const preferredOrder =
            trainingFocus === 'mobility_core'
              ? ['core', 'mobility', 'balance', 'lower_body', 'pull', 'push']
              : trainingFocus === 'joint_friendly'
                ? ['mobility', 'balance', 'lower_body', 'core', 'pull', 'push']
                : ['push', 'lower_body', 'pull', 'core', 'balance', 'mobility'];

          const buckets = new Map<string, typeof pool>();
          for (const ex of pool) {
            const cat = ex.category || 'support';
            const list = buckets.get(cat) || [];
            list.push(ex);
            buckets.set(cat, list);
          }
          // Prefer exercises matching strength level inside push/lower buckets
          for (const [cat, list] of buckets.entries()) {
            list.sort((a, b) => {
              if (trainingFocus === 'joint_friendly') {
                return (a.difficulty === 'beginner' ? 0 : 1) - (b.difficulty === 'beginner' ? 0 : 1);
              }
              if (cat === 'push' && currentPushups >= 15) {
                const isEasyA = a.id === 'wall-pushup' || a.id === 'knee-pushup' ? 1 : 0;
                const isEasyB = b.id === 'wall-pushup' || b.id === 'knee-pushup' ? 1 : 0;
                return isEasyA - isEasyB;
              }
              return 0;
            });
          }

          const interleaved: typeof pool = [];
          let added = true;
          let round = 0;
          while (added) {
            added = false;
            for (const cat of preferredOrder) {
              const list = buckets.get(cat);
              if (list && round < list.length) {
                interleaved.push(list[round]);
                added = true;
              }
            }
            round += 1;
          }
          return interleaved.length > 0 ? interleaved : pool;
        }

        if (priorityIds.length > 0) {
          const priorityRank = (id: string) => {
            const idx = priorityIds.indexOf(id);
            return idx === -1 ? 99 : idx;
          };
          pool = [...pool].sort((a, b) => priorityRank(a.id) - priorityRank(b.id));
        }

        return pool;
      })();

  const baseTargetCount =
    minutesPerDay <= 20 ? 3 : minutesPerDay >= 40 ? 5 : 4;
  const recoveryTargetCount = minutesPerDay <= 20 ? 2 : 3;

  const weeks: PlanWeek[] = [];

  for (let w = 1; w <= totalWeeks; w++) {
    const isDeload =
      w % 4 === 0 ||
      (input.durationMonths === 1 && w === 5) ||
      (input.durationMonths === 2 && w === 9);
    const phaseLabel = isDeload
      ? 'Light Recovery & Check-in'
      : w <= 4
        ? 'Foundation & Movement Quality'
        : w <= 8
          ? 'Progressive Capacity'
          : 'Control & Endurance Integration';

    const volumeSetsBase =
      difficulty === 'beginner' || isHighlySensitive
        ? 2
        : isSensitiveSupport && !isActiveBackground
          ? 2
          : 3;
    const progressionBump = isDeload ? 0 : Math.floor((w - 1) / 3);
    const maxAllowedSets = isHighlySensitive || isTenderGrip ? 3 : 4;
    const setsForPrimary = Math.min(
      isDeload
        ? 2
        : volumeSetsBase +
          (difficulty === 'challenging' && !isHighlySensitive
            ? 1
            : progressionBump >= 2 && !isHighlySensitive
              ? 1
              : 0),
      maxAllowedSets,
    );

    const sessionProgramDays = getProgramDaysForWeekBucket(
      input.durationMonths,
      w,
      daysPerWeek,
    );

    const days: PlanDay[] = sessionProgramDays.map((programDay, idxZero) => {
      const d = idxZero + 1;
      const isClosingLight = programDay >= targetDays - 1;
      const isRecoveryDay =
        isClosingLight || (d === sessionProgramDays.length && sessionProgramDays.length >= 4);
      const count = Math.min(
        isRecoveryDay ? recoveryTargetCount : baseTargetCount,
        selectedExercises.length,
      );

      const pickedIds = new Set<string>();
      const dayExercises: PlanExercise[] = selectedExercises
        .slice(0, count)
        .map((ex, idx) => {
          // Keep user's matched primary movement anchored as slot 0 on regular sessions for push-ups / pull-ups
          const keepPrimaryAnchor =
            !isFunctionalSupport &&
            !isFullBody &&
            !isRecoveryDay &&
            idx === 0 &&
            ((goal.id === 'pushups' && ['wall', 'incline', 'knee', 'standard'].includes(formVar)) ||
              (goal.id === 'pullups' &&
                ['hang_only', 'assisted', 'negative', 'strict'].includes(pullAbility)));
          let rotatedEx = keepPrimaryAnchor
            ? selectedExercises[0]
            : selectedExercises[(idx + d + w - 2) % selectedExercises.length] || ex;
          if (pickedIds.has(rotatedEx.id)) {
            const alt = selectedExercises.find((cand) => !pickedIds.has(cand.id));
            if (alt) rotatedEx = alt;
          }
          pickedIds.add(rotatedEx.id);

          let repsLabel = rotatedEx.defaultRepsLabel;

          if (rotatedEx.id === 'dead-hang' && deadHangSeconds > 0) {
            const hangRatio = isDeload ? 0.55 : isTenderGrip ? 0.55 : difficulty === 'challenging' ? 0.75 : 0.65;
            const baseHold = Math.min(45, Math.max(10, Math.round((deadHangSeconds * hangRatio) / 5) * 5));
            const holdSec = isDeload
              ? baseHold
              : Math.min(60, baseHold + Math.min(w - 1, 5) * (isTenderGrip ? 2 : 5));
            repsLabel = `${holdSec} sec`;
          } else if (isFullBody && rotatedEx.id === 'forearm-plank' && plankSeconds > 0) {
            const plankRatio = isDeload ? 0.55 : difficulty === 'challenging' ? 0.75 : 0.65;
            const baseHold = Math.min(60, Math.max(15, Math.round((plankSeconds * plankRatio) / 5) * 5));
            const holdSec = isDeload ? baseHold : Math.min(90, baseHold + Math.min(w - 1, 6) * 5);
            repsLabel = `${holdSec} sec`;
          } else if (rotatedEx.isTimeBased) {
            const baseSec = isFunctionalSupport
              ? isSensitiveSupport
                ? 15
                : difficulty === 'beginner'
                  ? 20
                  : difficulty === 'challenging'
                    ? 35
                    : 25
              : isStarter
                ? 20
                : difficulty === 'challenging'
                  ? 35
                  : 30;
            const stepSec = isSensitiveSupport || isTenderGrip ? 3 : 5;
            const sec = isDeload ? baseSec : baseSec + Math.min(w - 1, 5) * stepSec;
            repsLabel = `${sec} sec`;
          } else if (!isFullBody && goal.id === 'pushups') {
            if (rotatedEx.id === 'strict-pushup' && currentMax > 0) {
              const ratio = isDeload ? 0.5 : difficulty === 'challenging' ? 0.7 : 0.6;
              const targetSet = Math.max(3, Math.round(currentMax * ratio) + progressionBump);
              repsLabel = `${targetSet}–${targetSet + 2} reps`;
            } else if (
              rotatedEx.id === 'wall-pushup' ||
              rotatedEx.id === 'incline-pushup' ||
              rotatedEx.id === 'knee-pushup'
            ) {
              const baseLow =
                rotatedEx.id === 'wall-pushup'
                  ? 8
                  : rotatedEx.id === 'incline-pushup'
                    ? 6
                    : 5;
              const bonus =
                currentMax > 0 && formVar !== 'wall' ? Math.min(3, Math.floor(currentMax / 5)) : 0;
              const targetSet = Math.max(
                4,
                baseLow + bonus + (isDeload ? 0 : progressionBump),
              );
              repsLabel = `${targetSet}–${targetSet + 2} reps`;
            }
          } else if (!isFullBody && goal.id === 'pullups' && rotatedEx.id === 'strict-pullup') {
            const ratio = isDeload ? 0.5 : isTenderGrip ? 0.5 : difficulty === 'challenging' ? 0.65 : 0.55;
            const repBump = isDeload || isTenderGrip || currentMax < 2 ? 0 : progressionBump;
            const targetSet = Math.max(1, Math.round(currentMax * ratio) + repBump);
            repsLabel = `${targetSet}–${targetSet + 1} reps`;
          } else if (isFullBody) {
            if (
              rotatedEx.category === 'push' &&
              (rotatedEx.id === 'strict-pushup' ||
                rotatedEx.id === 'knee-pushup' ||
                rotatedEx.id === 'incline-pushup' ||
                rotatedEx.id === 'wall-pushup')
            ) {
              const refMax = Math.max(0, currentPushups);
              const ratio = isDeload ? 0.5 : difficulty === 'challenging' ? 0.68 : 0.58;
              const targetSet =
                refMax >= 3
                  ? Math.max(3, Math.round(refMax * ratio) + progressionBump)
                  : Math.max(5, 6 + progressionBump);
              repsLabel = `${targetSet}–${targetSet + 2} reps`;
            } else if (rotatedEx.id === 'bodyweight-squat' && currentSquats > 0) {
              const ratio = isDeload ? 0.5 : difficulty === 'challenging' ? 0.7 : 0.6;
              const targetSet = Math.min(
                25,
                Math.max(6, Math.round(currentSquats * ratio) + progressionBump),
              );
              repsLabel = `${targetSet}–${targetSet + 2} reps`;
            }
          }

          const baseRest = rotatedEx.isTimeBased
            ? 45
            : difficulty === 'beginner'
              ? 75
              : trainingFocus === 'stamina'
                ? 50
                : goal.category === 'strength'
                  ? 90
                  : 60;
          const restSeconds = Math.min(
            180,
            Math.max(
              35,
              baseRest +
                (isTenderGrip || isSensitiveSupport || trainingFocus === 'joint_friendly' ? 15 : 0),
            ),
          );

          return {
            exerciseId: rotatedEx.id,
            sets: isRecoveryDay
              ? 2
              : idx === 0
                ? setsForPrimary
                : Math.max(2, setsForPrimary - 1),
            reps: repsLabel,
            restSeconds,
            tempoNote: isDeload
              ? 'Smooth, relaxed form with 3 reps in reserve'
              : isSensitiveSupport
                ? 'Slow, pain-free range — stop if discomfort rises'
                : trainingFocus === 'stamina'
                  ? 'Steady controlled rhythm, even breathing'
                  : 'Controlled 2s lowering, calm breathing',
          };
        });

      const coachingNote = isDeload
        ? 'Keep effort light and steady to let joints and muscles recover.'
        : hasLimitation
          ? `Respect noted limitation (${painNote}). Reduce depth or stop immediately if pain increases.`
          : isTenderGrip
            ? 'Grip tenderness noted — keep sets shorter, use generous rest, and stop before hand soreness spikes.'
            : isSensitiveSupport
              ? 'Because you noted sensitivity or fatigue, volume and holds stay gentle and strictly pain-free.'
              : 'Leave 1–3 clean repetitions in reserve on every set. Prioritize good form over rushing.';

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
        estimatedMinutes: Math.max(15, Math.min(minutesPerDay, 60)),
        coachingNote,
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
  const resolvedTitle = isFullBody ? 'Full Body Workout' : goal.title;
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
    ...(targetPerformance ? { targetFocus: targetPerformance.slice(0, 140) } : {}),
    summary: `A structured ${targetDays}-day ${resolvedTitle.toLowerCase()} programme built at ${difficulty} pacing (${daysPerWeek} sessions/week, ~${minutesPerDay} min/session). Generated with the local safety-first coaching engine.`,
    objectives: [
      `Build reliable, pain-free ${resolvedTitle.toLowerCase()} mechanics at your current level.`,
      ...(targetPerformance ? [`Work steadily toward: ${targetPerformance.slice(0, 120)}.`] : []),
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
