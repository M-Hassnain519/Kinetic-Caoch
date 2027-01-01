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
import {
  getPushupDateForProgramDay,
  getPushupProgramDaysForWeek,
  isPushupWarmupDisplayItem,
} from '../lib/pushupWeekly';
import {
  getPullupDateForProgramDay,
  getPullupProgramDaysForWeek,
  isPullupWarmupDisplayItem,
  PULLUP_ADVANCED_MIN_STRICT_REPS,
} from '../lib/pullupWeekly';
import type {
  AdaptationResult,
  ExperienceLevel,
  GenderOption,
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

export interface PushupWeekLocalInput {
  weekNumber: 1 | 2 | 3 | 4;
  startDate: string;
  initialMaxReps: number;
  previousMaxReps: number;
  latestTestMaxReps: number | null;
  testSkipped?: boolean;
  targetReps: number;
  minutesPerDay: number;
  experience: ExperienceLevel;
  equipment?: string[];
  age?: number;
  heightCm?: number;
  weightKg?: number;
  gender?: GenderOption | string;
  previousWeekAnalysis?: {
    completedWorkouts: number;
    plannedWorkouts: number;
    skippedExercises: number;
    avgRpe?: number;
    painReported: boolean;
    fatigueReported?: boolean;
    repDeltaVsPrevious?: number | null;
  };
}

/**
 * Generates ONE 7-day adaptive Push-up cycle:
 *  - Mon (offset 1): Normal Workout 1 (Technique & Control)
 *  - Tue (offset 2): REAL Rest Day (not included in days array)
 *  - Wed (offset 3): Normal Workout 2 (Volume Build)
 *  - Thu (offset 4): Normal Workout 3 (Tempo & Pause Strength)
 *  - Fri (offset 5): REAL Rest Day (not included in days array)
 *  - Sat (offset 6): Normal Workout 4 (Form Consolidation / Variation & Endurance)
 *  - Sun (offset 7): Warm-up + ONE Maximum Strict Push-up Test
 *
 * Uses ONLY approved Push-up exercises. `scapular-pushup` is strictly warm-up only.
 * Never fabricates test results and never lowers the user's original targetReps.
 */
export function buildPushupWeekLocal(input: PushupWeekLocalInput): PlanWeek {
  const { weekNumber, startDate } = input;
  const selectedEquipment =
    Array.isArray(input.equipment) && input.equipment.length > 0 ? input.equipment : ['none'];
  const available = resolveAvailableExercisesForPlan({
    goalId: 'pushups',
    programKey: 'pushups',
    fullBody: false,
    selectedEquipment,
  });
  const byId = new Map(available.map((ex) => [ex.id, ex]));
  const has = (id: string) => byId.has(id);

  const initialMax = Math.max(0, Math.round(input.initialMaxReps));
  const previousMax = Math.max(0, Math.round(input.previousMaxReps));
  const effectiveMax =
    typeof input.latestTestMaxReps === 'number' && Number.isFinite(input.latestTestMaxReps)
      ? Math.max(0, Math.round(input.latestTestMaxReps))
      : previousMax;
  const targetReps = Math.max(initialMax, Math.round(input.targetReps));
  const minutesPerDay = Math.min(90, Math.max(10, Math.round(input.minutesPerDay || 20)));
  const age = Number(input.age ?? 28);
  const weightKg = Number(input.weightKg ?? 0);

  // Recovery buffer considers age & pressing load alongside ability (never BMI alone)
  const recoveryBufferSec = (age >= 42 ? 15 : 0) + (weightKg >= 95 ? 10 : 0);

  const analysis = input.previousWeekAnalysis;
  const needsDeload = Boolean(
    analysis &&
      (analysis.painReported ||
        (typeof analysis.avgRpe === 'number' && analysis.avgRpe >= 8.5) ||
        analysis.completedWorkouts < Math.ceil(analysis.plannedWorkouts * 0.5) ||
        (typeof analysis.repDeltaVsPrevious === 'number' && analysis.repDeltaVsPrevious < 0)),
  );
  const strongProgress = Boolean(
    !needsDeload &&
      !input.testSkipped &&
      analysis &&
      analysis.completedWorkouts >= 3 &&
      ((typeof analysis.repDeltaVsPrevious === 'number' && analysis.repDeltaVsPrevious > 0) ||
        (typeof analysis.avgRpe === 'number' && analysis.avgRpe <= 7)),
  );

  // Strictly gate advanced variations by REAL demonstrated push-up max
  const isBeginner = effectiveMax <= 5;
  const isStrong = effectiveMax >= 15;
  const volumeScale = needsDeload ? 0.78 : strongProgress ? 1.08 : 1.0;

  const baseWarmups = (isTestDay: boolean): PlanExercise[] => {
    const drills: PlanExercise[] = [];
    if (has('wrist-circles-stretch')) {
      drills.push({
        exerciseId: 'wrist-circles-stretch',
        sets: 1,
        reps: '30 sec',
        restSeconds: 15,
        tempoNote: 'Smooth circles both directions, gentle finger stretch',
      });
    }
    if (has('arm-circles')) {
      drills.push({
        exerciseId: 'arm-circles',
        sets: 1,
        reps: '30 sec',
        restSeconds: 15,
        tempoNote: '15s forward, 15s backward, shoulders relaxed',
      });
    }
    if (has('scapular-pushup')) {
      drills.push({
        exerciseId: 'scapular-pushup',
        sets: 1,
        reps: '8–10 reps',
        restSeconds: 25,
        tempoNote: 'Arms locked straight, clean shoulder-blade glide (warm-up only)',
      });
    }
    if (!isTestDay && has('arm-crossovers') && minutesPerDay >= 20) {
      drills.push({
        exerciseId: 'arm-crossovers',
        sets: 1,
        reps: '30 sec',
        restSeconds: 15,
        tempoNote: 'Open chest wide, alternate top arm smoothly',
      });
    }
    // Avoid duplicating knee-pushup across warm-up and main for bodyweight beginners on normal days
    const easyWarmupId = has('incline-pushup')
      ? 'incline-pushup'
      : has('knee-pushup') && (isTestDay || !isBeginner)
        ? 'knee-pushup'
        : null;
    if (isTestDay && easyWarmupId) {
      drills.push({
        exerciseId: easyWarmupId,
        sets: 1,
        reps: isBeginner ? '4–5 easy reps' : '5–6 easy reps',
        restSeconds: 45,
        tempoNote: 'Grease the groove only — save full energy for the max test',
      });
    }
    // Keep 3 crisp drills for <=15 min days, 4 for 20+ min normal days and Sunday test day
    const maxW = isTestDay ? 4 : minutesPerDay <= 15 ? 3 : 4;
    return drills.slice(0, maxW);
  };

  const makeNormalWorkoutMain = (workoutIdx: number): PlanExercise[] => {
    const restBase = (isBeginner ? 90 : isStrong ? 60 : 75) + recoveryBufferSec + (needsDeload ? 15 : 0);
    const list: PlanExercise[] = [];

    if (isBeginner) {
      // STRICTLY NO diamond-pushup, pike-pushup, or decline-pushup for <= 5-rep athletes!
      const assistId = has('incline-pushup') ? 'incline-pushup' : 'knee-pushup';
      const strictBase =
        effectiveMax === 0
          ? 0
          : Math.max(1, Math.min(4, Math.round(Math.max(1, effectiveMax * 0.6) * volumeScale)));
      const strictHigh = Math.max(strictBase, Math.min(Math.max(1, effectiveMax), strictBase + (strongProgress ? 1 : 0)));
      const strictRepsLabel = strictBase === strictHigh ? `${strictBase} clean reps` : `${strictBase}–${strictHigh} reps`;

      if (effectiveMax > 0 && has('strict-pushup')) {
        list.push({
          exerciseId: 'strict-pushup',
          sets: needsDeload ? 2 : workoutIdx === 1 ? 3 : 2,
          reps: strictRepsLabel,
          restSeconds: restBase,
          tempoNote: 'Crisp full chest-to-floor range, stop before hip sag',
        });
      }
      if (effectiveMax >= 2 && has('pause-pushup') && workoutIdx === 2 && !needsDeload) {
        list.push({
          exerciseId: 'pause-pushup',
          sets: 2,
          reps: `${Math.max(1, Math.min(3, effectiveMax - 1))} reps (2s pause)`,
          restSeconds: restBase + 15,
          tempoNote: 'Hold chest 2s just above the floor without sagging',
        });
      }
      if (has(assistId)) {
        const assistLow = Math.max(
          5,
          Math.round((6 + (weekNumber - 1) + (workoutIdx === 1 ? 1 : 0)) * volumeScale),
        );
        list.push({
          exerciseId: assistId,
          sets: needsDeload ? 2 : workoutIdx === 3 ? 3 : 3,
          reps: `${assistLow}–${assistLow + 2} reps`,
          restSeconds: 60 + recoveryBufferSec,
          tempoNote: '2s smooth lower, steady exhale pressing up',
        });
      }
      // Guarantee strict-pushup never omitted if user can already do >= 1 strict rep
      return list.slice(0, minutesPerDay <= 15 ? 2 : 3);
    }

    // Intermediate / Strong (>= 6 strict push-ups, e.g. Profile B: 20 -> 30)
    const workRatio = needsDeload ? 0.5 : isStrong ? 0.62 : 0.58;
    const rawStrict = Math.max(4, Math.round(effectiveMax * workRatio * volumeScale) + (workoutIdx === 1 ? 1 : 0));
    const strictLow = Math.min(Math.max(4, effectiveMax - 2), rawStrict);
    const strictSets = needsDeload ? 2 : workoutIdx === 1 ? 4 : 3;

    const orderByIdx: string[][] = [
      ['strict-pushup', 'pause-pushup'],
      ['strict-pushup', has('decline-pushup') ? 'decline-pushup' : 'diamond-pushup'],
      ['pause-pushup', 'pike-pushup'],
      ['diamond-pushup', has('decline-pushup') ? 'decline-pushup' : 'strict-pushup'],
    ];

    for (const id of orderByIdx[workoutIdx] || orderByIdx[0]) {
      if (!has(id) || list.some((m) => m.exerciseId === id)) continue;
      if (id === 'strict-pushup') {
        list.push({
          exerciseId: 'strict-pushup',
          sets: strictSets,
          reps: `${strictLow}–${strictLow + 2} reps`,
          restSeconds: restBase,
          tempoNote: '2s lower, chest near floor, crisp drive up (1–2 reps in reserve)',
        });
      } else if (id === 'pause-pushup') {
        const pLow = Math.max(4, Math.round(effectiveMax * 0.4 * volumeScale));
        list.push({
          exerciseId: 'pause-pushup',
          sets: needsDeload ? 2 : 3,
          reps: `${pLow}–${pLow + 2} reps (2s pause)`,
          restSeconds: restBase + 15,
          tempoNote: '2-second bottom pause hovering above the floor',
        });
      } else if (id === 'diamond-pushup') {
        const dLow = Math.max(4, Math.round(effectiveMax * 0.38 * volumeScale));
        list.push({
          exerciseId: 'diamond-pushup',
          sets: needsDeload ? 2 : 3,
          reps: `${dLow}–${dLow + 2} reps`,
          restSeconds: restBase + 10,
          tempoNote: 'Elbows tucked close to ribs, steady triceps lock',
        });
      } else if (id === 'pike-pushup') {
        const pkLow = Math.max(5, Math.min(12, Math.round(effectiveMax * 0.33 * volumeScale)));
        list.push({
          exerciseId: 'pike-pushup',
          sets: needsDeload ? 2 : 3,
          reps: `${pkLow}–${pkLow + 2} reps`,
          restSeconds: restBase + 10,
          tempoNote: 'Hips high, lower head forward between hands',
        });
      } else if (id === 'decline-pushup') {
        const decLow = Math.max(5, Math.round(effectiveMax * 0.43 * volumeScale));
        list.push({
          exerciseId: 'decline-pushup',
          sets: needsDeload ? 2 : 3,
          reps: `${decLow}–${decLow + 2} reps`,
          restSeconds: restBase + 15,
          tempoNote: 'Feet elevated on sturdy chair/bench, braced torso',
        });
      }
    }

    if (minutesPerDay >= 30 && list.length < 3 && has('strict-pushup') && !list.some((m) => m.exerciseId === 'strict-pushup')) {
      list.push({
        exerciseId: 'strict-pushup',
        sets: 2,
        reps: `${Math.max(4, strictLow - 1)}–${strictLow + 1} reps`,
        restSeconds: restBase,
        tempoNote: 'Crisp volume finisher with 2 clean reps in reserve',
      });
    }
    return list.slice(0, minutesPerDay <= 15 ? 2 : 3);
  };

  const workoutTitles = [
    'Technique & Control',
    'Volume Build',
    'Tempo & Pause Strength',
    isBeginner ? 'Form Consolidation' : 'Variation & Endurance',
  ];

  const programDays = getPushupProgramDaysForWeek(weekNumber); // e.g. [1,3,4,6,7]
  const days: PlanDay[] = programDays.map((programDay, idxZero) => {
    const isSundayTest = idxZero === 4;
    const weekDay = ((programDay - 1) % 7) + 1;
    const scheduledDate = getPushupDateForProgramDay(startDate, programDay);

    if (isSundayTest) {
      const warmups = baseWarmups(true);
      const testMain: PlanExercise = {
        exerciseId: 'strict-pushup',
        sets: 1,
        reps: '1 max strict set (stop on form break)',
        restSeconds: 120,
        tempoNote: 'Only technically correct chest-to-floor reps count. Stop before form breaks or pain.',
      };
      return {
        id: `w${weekNumber}-d5-pushups-test`,
        dayNumber: 5,
        programDay,
        weekDay: 7,
        scheduledDate,
        title: `Week ${weekNumber} Sunday Max Push-up Test`,
        sessionType: 'skill',
        estimatedMinutes: Math.max(10, Math.min(20, minutesPerDay)),
        coachingNote: `Warm up thoroughly, take a short countdown, then perform ONE strict maximum set (previous baseline: ${effectiveMax} reps · goal target: ${targetReps} reps).`,
        exercises: [...warmups, testMain],
        isWeeklyTest: true,
        testTargetReps: targetReps,
        previousMaxReps: effectiveMax,
      };
    }

    const warmups = baseWarmups(false);
    const mains = makeNormalWorkoutMain(idxZero);
    const combined = [...warmups, ...mains];
    const seen = new Set<string>();
    const deduped = combined.filter((ex) => {
      if (seen.has(ex.exerciseId)) return false;
      seen.add(ex.exerciseId);
      return true;
    });
    // Warm-up FIRST, Main Workout SECOND (`scapular-pushup` strictly warm-up!)
    const ordered = [
      ...deduped.filter((ex) => isPushupWarmupDisplayItem(ex.exerciseId, ex.sets, ex.restSeconds)),
      ...deduped.filter((ex) => !isPushupWarmupDisplayItem(ex.exerciseId, ex.sets, ex.restSeconds)),
    ];

    const intensityTag = needsDeload
      ? 'Lighter recovery-adjusted workload — keep reps effortless and pain-free.'
      : idxZero === 1
        ? `Primary volume builder toward ${targetReps} strict reps. Leave 1–2 clean reps in reserve.`
        : idxZero === 2
          ? 'Focused tempo control and clean lockout — never grind painful reps.'
          : `Crisp technical work keeping you fresh before Sunday’s test (goal: ${targetReps} reps).`;

    return {
      id: `w${weekNumber}-d${idxZero + 1}-pushups`,
      dayNumber: idxZero + 1,
      programDay,
      weekDay,
      scheduledDate,
      title: workoutTitles[idxZero],
      sessionType: idxZero === 2 ? 'skill' : 'strength',
      estimatedMinutes: Math.min(60, minutesPerDay),
      coachingNote: intensityTag,
      exercises: ordered,
    };
  });

  const adaptationSummary =
    weekNumber === 1
      ? `Week 1 built from your ${initialMax}-rep baseline toward ${targetReps} strict push-ups (~${minutesPerDay} min/day).`
      : input.testSkipped
        ? `Week ${weekNumber} generated conservatively from your previous ${previousMax}-rep baseline because Week ${weekNumber - 1}'s Sunday test was missed (no result fabricated).`
        : needsDeload
          ? `Week ${weekNumber} eased volume and added rest after your previous week feedback (${analysis?.painReported ? 'discomfort noted' : analysis?.repDeltaVsPrevious !== null && (analysis?.repDeltaVsPrevious ?? 0) < 0 ? 'reps dipped' : 'high effort / missed work'}).`
          : strongProgress
            ? `Week ${weekNumber} progressed volume cleanly from your verified ${effectiveMax}-rep Sunday test toward ${targetReps} reps.`
            : `Week ${weekNumber} consolidated your ${effectiveMax}-rep baseline with crisp technique and steady sets toward ${targetReps} reps.`;

  const focusLabel =
    weekNumber === 1
      ? 'Foundation & Form'
      : needsDeload
        ? 'Adjusted Recovery & Control'
        : weekNumber === 2
          ? 'Steady Volume Build'
          : weekNumber === 3
            ? 'Strength & Control Build'
            : 'Peak Readiness & Final Check';

  return {
    weekNumber,
    focus: focusLabel,
    progressionFocus: needsDeload
      ? 'Dialed volume down to restore fresh pressing mechanics before pushing again.'
      : `Four structured workouts + two real rest days leading into Sunday’s Week ${weekNumber} max test.`,
    recoveryGuidance:
      age >= 42
        ? 'Tuesday and Friday are real rest days — prioritize sleep, hydration, and fresh joints before pressing.'
        : 'Tuesday and Friday are full rest days between demanding sessions to protect shoulders and wrists.',
    adaptivePushup: {
      version: 2,
      initialMaxReps: initialMax,
      targetReps,
      minutesPerDay,
      previousMaxReps: effectiveMax,
      testStatus: 'pending',
      generatedAt: new Date().toISOString(),
      generatedBy: 'local_engine',
      adaptationSummary,
      ...(analysis ? { weeklyAnalysis: analysis } : {}),
      equipment: selectedEquipment,
      experience: input.experience,
      profileSnapshot: {
        age,
        ...(typeof input.heightCm === 'number' ? { heightCm: input.heightCm } : {}),
        ...(typeof input.weightKg === 'number' ? { weightKg: input.weightKg } : {}),
        ...(input.gender ? { gender: input.gender as GenderOption } : {}),
      },
    },
    days,
  };
}

/**
 * Initial Week-1-ONLY Push-ups local plan generator.
 * Weeks 2, 3, and 4 are NEVER pre-generated at initial assessment — each unlocks
 * after the previous week's Sunday max strict push-up test (or explicit missed-test continuation).
 */
function buildPushup30DayLocalPlan(input: LocalPlanInput): TrainingPlan {
  const goal = getGoalById('pushups')!;
  const selectedEquipment =
    input.equipment ||
    (Array.isArray(input.assessment.equipment)
      ? input.assessment.equipment.map(String)
      : ['none']);
  const startDate = input.startDate || new Date().toISOString().slice(0, 10);
  const currentMax = Math.max(0, Math.round(Number(input.assessment.currentMaxReps ?? 0)));
  const rawTarget = Number(input.assessment.targetReps ?? 0);
  const targetReps =
    Number.isFinite(rawTarget) && rawTarget >= 1
      ? Math.max(currentMax, Math.round(rawTarget))
      : Math.max(currentMax + 8, 10);
  const minutesPerDay = Math.min(90, Math.max(10, Number(input.assessment.minutesPerDay || 20)));
  const difficulty: ProgramDifficulty =
    currentMax <= 5 ? 'beginner' : currentMax >= 20 ? 'challenging' : 'normal';

  const week1 = buildPushupWeekLocal({
    weekNumber: 1,
    startDate,
    initialMaxReps: currentMax,
    previousMaxReps: currentMax,
    latestTestMaxReps: null,
    targetReps,
    minutesPerDay,
    experience: input.experience,
    equipment: selectedEquipment,
    age: input.age ?? Number(input.assessment.age ?? 28),
    heightCm: input.heightCm,
    weightKg: input.weightKg,
    gender: input.gender,
  });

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
    summary: `Adaptive 30-day Push-ups plan starting from ${currentMax} strict reps toward your ${targetReps}-rep target (~${minutesPerDay} min/day). Only Week 1 is generated now — Weeks 2, 3, and 4 adapt after each Sunday max test.`,
    objectives: [
      'Complete 4 structured workout days + 2 real rest days each week.',
      'Perform one honest Sunday maximum strict push-up test every 7th day.',
      `Generate Weeks 2–4 adaptively based on your real test results toward ${targetReps} reps.`,
    ],
    recoveryConsiderations: [
      'Tuesday and Friday are real rest days — no disguised recovery workouts.',
      'Never force painful or broken-form repetitions during workouts or Sunday tests.',
    ],
    progressionCriteria: [
      'Complete Sunday’s max test to unlock and personalize the next 7-day cycle.',
      'Your original target is preserved accurately across all 4 weeks.',
    ],
    safetyCaveat: goal.medicalLimitationNote,
    checkpoints: [
      {
        week: 1,
        label: 'Week 1 Sunday Test (Day 7)',
        guidance: 'Warm up, complete one strict max set, and unlock adaptive Week 2.',
      },
      {
        week: 2,
        label: 'Week 2 Sunday Test (Day 14)',
        guidance: 'Log honest strict reps to unlock adaptive Week 3.',
      },
      {
        week: 3,
        label: 'Week 3 Sunday Test (Day 21)',
        guidance: 'Log honest strict reps to unlock adaptive Week 4.',
      },
      {
        week: 4,
        label: 'Week 4 Final Test (Day 28)',
        guidance: 'Compare initial, weekly, and final achieved strict reps against your original target.',
      },
    ],
    weeks: [week1],
    source: 'local_engine',
    status: 'active',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export interface PullupWeekLocalInput {
  weekNumber: 1 | 2 | 3 | 4;
  startDate: string;
  initialMaxReps: number;
  previousMaxReps: number;
  latestTestMaxReps: number | null;
  testSkipped?: boolean;
  targetReps: number;
  minutesPerDay: number;
  experience: ExperienceLevel;
  equipment?: string[];
  age?: number;
  heightCm?: number;
  weightKg?: number;
  gender?: GenderOption | string;
  previousWeekAnalysis?: {
    completedWorkouts: number;
    plannedWorkouts: number;
    skippedExercises: number;
    avgRpe?: number;
    painReported: boolean;
    fatigueReported?: boolean;
    repDeltaVsPrevious?: number | null;
  };
}

/**
 * Generates ONE 7-day adaptive Pull-up cycle:
 *  - Mon (offset 1): Normal Workout 1 (Control & Scapular Pull Strength)
 *  - Tue (offset 2): REAL Rest Day (not included in days array)
 *  - Wed (offset 3): Normal Workout 2 (Volume & Eccentric Build)
 *  - Thu (offset 4): Normal Workout 3 (Isometric & Pause Strength)
 *  - Fri (offset 5): REAL Rest Day (not included in days array)
 *  - Sat (offset 6): Normal Workout 4 (Strict Technique / Power for advanced)
 *  - Sun (offset 7): Warm-up + ONE Maximum Strict Pull-up Test
 *
 * Uses ONLY the 9 approved Pull-up v2 exercises (3 warm-ups + 6 main).
 * Zero legacy exercises (doorway-towel-row, scapular-pullup, inverted-row,
 * band-assisted-pullup, chin-up) are ever inserted into v2 Pull-up plans.
 * `explosive-pullup` is STRICTLY gated to advanced users (effectiveMax >= 8 strict reps).
 * Never fabricates test results and never lowers the user's original targetReps.
 */
export function buildPullupWeekLocal(input: PullupWeekLocalInput): PlanWeek {
  const { weekNumber, startDate } = input;
  const selectedEquipment =
    Array.isArray(input.equipment) && input.equipment.length > 0 ? input.equipment : ['none'];
  const hasBarDeclared = selectedEquipment.some((eq) =>
    ['pullup_bar', 'low_bar_rings', 'gym'].includes(String(eq).toLowerCase()),
  );

  const initialMax = Math.max(0, Math.round(input.initialMaxReps));
  const previousMax = Math.max(0, Math.round(input.previousMaxReps));
  const effectiveMax =
    typeof input.latestTestMaxReps === 'number' && Number.isFinite(input.latestTestMaxReps)
      ? Math.max(0, Math.round(input.latestTestMaxReps))
      : previousMax;
  const targetReps = Math.max(Math.max(1, initialMax), Math.round(input.targetReps));
  const minutesPerDay = Math.min(90, Math.max(10, Math.round(input.minutesPerDay || 20)));
  const age = Number(input.age ?? 28);
  const weightKg = Number(input.weightKg ?? 0);

  // Tendon & bodyweight recovery buffer (never BMI alone)
  const recoveryBufferSec = (age >= 40 ? 15 : 0) + (weightKg >= 90 ? 15 : 0);

  const analysis = input.previousWeekAnalysis;
  const needsDeload = Boolean(
    analysis &&
      (analysis.painReported ||
        (typeof analysis.avgRpe === 'number' && analysis.avgRpe >= 8.5) ||
        analysis.completedWorkouts < Math.ceil(analysis.plannedWorkouts * 0.5) ||
        (typeof analysis.repDeltaVsPrevious === 'number' && analysis.repDeltaVsPrevious < 0)),
  );
  const strongProgress = Boolean(
    !needsDeload &&
      !input.testSkipped &&
      analysis &&
      analysis.completedWorkouts >= 3 &&
      ((typeof analysis.repDeltaVsPrevious === 'number' && analysis.repDeltaVsPrevious > 0) ||
        (typeof analysis.avgRpe === 'number' && analysis.avgRpe <= 7)),
  );

  // Ability tiers based strictly on REAL demonstrated consecutive strict pull-ups
  const isZeroStrict = effectiveMax === 0;
  const isBeginner = effectiveMax <= 3;
  const isAdvanced = effectiveMax >= PULLUP_ADVANCED_MIN_STRICT_REPS && !needsDeload;
  const volumeScale = needsDeload ? 0.78 : strongProgress ? 1.08 : 1.0;

  const baseWarmups = (isTestDay: boolean): PlanExercise[] => {
    const drills: PlanExercise[] = [
      {
        exerciseId: 'arm-swings',
        sets: 1,
        reps: '30 sec',
        restSeconds: 15,
        tempoNote: 'Smooth overhead sweeps, keep ribs down and shoulders relaxed',
      },
      {
        exerciseId: 'shoulder-shrugs',
        sets: 1,
        reps: isTestDay ? '8–10 easy reps' : '10–12 reps',
        restSeconds: 20,
        tempoNote: '1s gentle top hold, slow shoulder depression away from ears',
      },
    ];
    if (isTestDay || minutesPerDay >= 15) {
      drills.push({
        exerciseId: 'short-dead-hang',
        sets: 1,
        reps: isZeroStrict ? '8–10 sec' : '10–15 sec',
        restSeconds: isTestDay ? 45 : 30,
        tempoNote: isTestDay
          ? 'Light warm-up hang only — stay completely fresh for your max strict test'
          : 'Submaximal warm-up hang (strictly warm-up only)',
      });
    }
    return drills;
  };

  const formatRange = (low: number, high: number, suffix = 'reps') => {
    const lo = Math.max(1, Math.round(low));
    const hi = Math.max(lo, Math.round(high));
    return lo === hi ? `${lo} clean ${suffix}` : `${lo}–${hi} ${suffix}`;
  };

  const hangSec = (base: number) => {
    const scaled = Math.round((base * volumeScale) / 5) * 5;
    return Math.min(60, Math.max(10, scaled));
  };

  const makeNormalWorkoutMain = (workoutIdx: number): PlanExercise[] => {
    const restBase =
      (isZeroStrict ? 105 : isBeginner ? 95 : isAdvanced ? 115 : 100) +
      recoveryBufferSec +
      (needsDeload ? 15 : 0);
    const list: PlanExercise[] = [];
    const maxMain = minutesPerDay <= 15 ? 2 : 3;

    if (isZeroStrict) {
      // Zero strict pull-ups yet: build grip, top isometric control, and slow eccentrics.
      // STRICTLY NO strict-pullup rep grinding and NO explosive-pullup!
      const negTempo = needsDeload ? '3s controlled lower' : '4s controlled lower';
      const negSets = needsDeload ? 2 : workoutIdx === 1 ? 3 : 2;
      const topHoldSec = hangSec(8 + (weekNumber - 1) * 2);
      const deadHangSec = hangSec(18 + (weekNumber - 1) * 5);

      if (workoutIdx === 0) {
        list.push(
          {
            exerciseId: 'negative-pullup',
            sets: negSets,
            reps: `${needsDeload ? '2' : '2–3'} reps (${negTempo})`,
            restSeconds: restBase,
            tempoNote: 'Step chin over bar, lower smoothly all the way to straight arms',
          },
          {
            exerciseId: 'dead-hang',
            sets: needsDeload ? 2 : 3,
            reps: `${deadHangSec} sec`,
            restSeconds: 75 + recoveryBufferSec,
            tempoNote: 'Active shoulders, calm breathing, stop before grip fails',
          },
        );
      } else if (workoutIdx === 1) {
        list.push(
          {
            exerciseId: 'top-hold-pullup',
            sets: needsDeload ? 2 : 3,
            reps: `${topHoldSec}–${topHoldSec + 4} sec`,
            restSeconds: restBase,
            tempoNote: 'Chin steady above bar, elbows tucked, step down gently',
          },
          {
            exerciseId: 'negative-pullup',
            sets: negSets,
            reps: `${needsDeload ? '2' : '3'} reps (${negTempo})`,
            restSeconds: restBase + 10,
            tempoNote: 'Keep lowering speed even through the middle and bottom',
          },
          {
            exerciseId: 'dead-hang',
            sets: 2,
            reps: `${deadHangSec} sec`,
            restSeconds: 75 + recoveryBufferSec,
            tempoNote: 'Build comfortable grip endurance with fresh shoulders',
          },
        );
      } else if (workoutIdx === 2) {
        if (weekNumber >= 3 && !needsDeload) {
          list.push({
            exerciseId: 'pause-negatives',
            sets: 2,
            reps: '2 reps (2s mid pause)',
            restSeconds: restBase + 15,
            tempoNote: 'Hold 2s at top, pause 2s at 90° bend, lower smoothly',
          });
        } else {
          list.push({
            exerciseId: 'top-hold-pullup',
            sets: needsDeload ? 2 : 3,
            reps: `${topHoldSec} sec`,
            restSeconds: restBase,
            tempoNote: 'Keep chest tall toward the bar without neck strain',
          });
        }
        list.push({
          exerciseId: 'dead-hang',
          sets: needsDeload ? 2 : 3,
          reps: `${deadHangSec + 5} sec`,
          restSeconds: 75 + recoveryBufferSec,
          tempoNote: 'Firm full-hand grip and relaxed steady breathing',
        });
      } else {
        list.push(
          {
            exerciseId: 'negative-pullup',
            sets: 2,
            reps: `2–3 reps (${negTempo})`,
            restSeconds: restBase,
            tempoNote: 'Crisp final negatives before Sunday’s first-rep check',
          },
          {
            exerciseId: 'top-hold-pullup',
            sets: 2,
            reps: `${topHoldSec} sec`,
            restSeconds: 90 + recoveryBufferSec,
            tempoNote: 'Stay fresh — never push holds to failure before Sunday test',
          },
        );
      }
      return list.slice(0, maxMain);
    }

    if (isBeginner) {
      // 1–3 strict pull-ups: submaximal strict singles/doubles + eccentrics/isometrics.
      // STRICTLY NO explosive-pullup!
      const strictLow = Math.max(1, Math.min(2, Math.round(effectiveMax * 0.6)));
      const strictHigh = Math.max(strictLow, Math.min(effectiveMax, strictLow + (strongProgress ? 1 : 0)));
      const strictSets = needsDeload ? 2 : workoutIdx === 1 ? 4 : 3;
      const topHoldSec = hangSec(12 + (weekNumber - 1) * 3);
      const deadHangSec = hangSec(25 + (weekNumber - 1) * 5);

      if (workoutIdx === 0) {
        list.push(
          {
            exerciseId: 'strict-pullup',
            sets: strictSets,
            reps: formatRange(strictLow, strictHigh),
            restSeconds: restBase,
            tempoNote: 'Full dead hang to chin over bar, stop before form breaks',
          },
          {
            exerciseId: 'negative-pullup',
            sets: needsDeload ? 2 : 3,
            reps: `${needsDeload ? '2' : '2–3'} reps (4s lower)`,
            restSeconds: restBase + 10,
            tempoNote: 'Control every inch downward — no dropping at the bottom',
          },
        );
      } else if (workoutIdx === 1) {
        list.push(
          {
            exerciseId: 'strict-pullup',
            sets: strictSets,
            reps: formatRange(strictLow, strictHigh),
            restSeconds: restBase,
            tempoNote: 'Clean quality reps with 1 rep in reserve each set',
          },
          {
            exerciseId: 'top-hold-pullup',
            sets: needsDeload ? 2 : 3,
            reps: `${topHoldSec}–${topHoldSec + 4} sec`,
            restSeconds: 90 + recoveryBufferSec,
            tempoNote: 'Chin steady above bar, shoulders depressed down',
          },
          {
            exerciseId: 'dead-hang',
            sets: 2,
            reps: `${deadHangSec} sec`,
            restSeconds: 75 + recoveryBufferSec,
            tempoNote: 'Quiet legs, steady breathing, firm thumb-wrap grip',
          },
        );
      } else if (workoutIdx === 2) {
        list.push(
          {
            exerciseId: 'pause-negatives',
            sets: needsDeload ? 2 : 3,
            reps: `${needsDeload ? '2' : '2–3'} reps (2s pauses)`,
            restSeconds: restBase + 15,
            tempoNote: 'Pause 2s at top and 2s halfway down with crisp tension',
          },
          {
            exerciseId: 'dead-hang',
            sets: 2,
            reps: `${deadHangSec} sec`,
            restSeconds: 75 + recoveryBufferSec,
            tempoNote: 'Restore shoulder space and strengthen forearm grip',
          },
        );
      } else {
        list.push(
          {
            exerciseId: 'strict-pullup',
            sets: needsDeload ? 2 : 3,
            reps: formatRange(strictLow, strictHigh),
            restSeconds: restBase,
            tempoNote: 'Crisp technical reps to stay primed for Sunday’s max test',
          },
          {
            exerciseId: 'top-hold-pullup',
            sets: 2,
            reps: `${Math.max(10, topHoldSec - 2)} sec`,
            restSeconds: 90 + recoveryBufferSec,
            tempoNote: 'Quality tension only — zero burnout sets before testing',
          },
        );
      }
      return list.slice(0, maxMain);
    }

    // Intermediate (4–7 strict reps) & Advanced (>= 8 strict reps)
    const workRatio = needsDeload ? 0.52 : isAdvanced ? 0.62 : 0.58;
    const rawStrict = Math.max(2, Math.round(effectiveMax * workRatio * volumeScale));
    const strictLow = Math.min(Math.max(2, effectiveMax - 1), rawStrict + (workoutIdx === 1 ? 1 : 0));
    const strictHigh = Math.min(effectiveMax, strictLow + (effectiveMax >= 6 ? 1 : 0));
    const strictSets = needsDeload ? 2 : workoutIdx === 1 ? 4 : 3;
    const topHoldSec = hangSec(15 + (weekNumber - 1) * 3 + (isAdvanced ? 5 : 0));
    const deadHangSec = hangSec(30 + (weekNumber - 1) * 5 + (isAdvanced ? 10 : 0));

    if (workoutIdx === 0) {
      list.push(
        {
          exerciseId: 'strict-pullup',
          sets: strictSets,
          reps: formatRange(strictLow, strictHigh),
          restSeconds: restBase,
          tempoNote: 'Start from dead hang, drive elbows to ribs, 1–2 reps in reserve',
        },
        {
          exerciseId: 'pause-negatives',
          sets: needsDeload ? 2 : 3,
          reps: `${isAdvanced ? '3' : '2–3'} reps (2s pauses)`,
          restSeconds: restBase + 10,
          tempoNote: 'Freeze cleanly at top and mid-range with zero hip swing',
        },
      );
      if (minutesPerDay >= 20) {
        list.push({
          exerciseId: 'dead-hang',
          sets: 2,
          reps: `${deadHangSec} sec`,
          restSeconds: 75 + recoveryBufferSec,
          tempoNote: 'Strong grip finisher — stop well before sudden slip',
        });
      }
    } else if (workoutIdx === 1) {
      list.push(
        {
          exerciseId: 'strict-pullup',
          sets: strictSets,
          reps: formatRange(strictLow, strictHigh),
          restSeconds: restBase,
          tempoNote: `Primary volume builder toward ${targetReps} strict pull-ups`,
        },
        {
          exerciseId: 'negative-pullup',
          sets: needsDeload ? 2 : 3,
          reps: `${isAdvanced ? '3–4' : '3'} reps (4s lower)`,
          restSeconds: restBase + 10,
          tempoNote: 'Slow, uniform eccentric speed down to straight arms',
        },
        {
          exerciseId: 'top-hold-pullup',
          sets: 2,
          reps: `${topHoldSec} sec`,
          restSeconds: 90 + recoveryBufferSec,
          tempoNote: 'Lock chin cleanly above bar with elbows pulled tight',
        },
      );
    } else if (workoutIdx === 2) {
      // Advanced athletes unlock crisp low-rep Fast / Explosive Pull-ups on Workout 3
      if (isAdvanced) {
        list.push({
          exerciseId: 'explosive-pullup',
          sets: 3,
          reps: `${Math.min(4, Math.max(2, Math.round(effectiveMax * 0.32)))} crisp reps`,
          restSeconds: 120 + recoveryBufferSec,
          tempoNote: 'Maximum bar speed — stop the set immediately when speed drops',
        });
      }
      list.push(
        {
          exerciseId: 'pause-negatives',
          sets: needsDeload ? 2 : 3,
          reps: `${needsDeload ? '2' : '3'} reps (2–3s pauses)`,
          restSeconds: restBase + 10,
          tempoNote: 'Isometric control at chin-over-bar and 90° midpoint',
        },
        {
          exerciseId: 'dead-hang',
          sets: 2,
          reps: `${deadHangSec} sec`,
          restSeconds: 75 + recoveryBufferSec,
          tempoNote: 'Steady active hang for grip and shoulder resilience',
        },
      );
    } else {
      list.push(
        {
          exerciseId: 'strict-pullup',
          sets: needsDeload ? 2 : 3,
          reps: formatRange(Math.max(2, strictLow - 1), strictHigh),
          restSeconds: restBase,
          tempoNote: 'Crisp reps leaving 2 in reserve to stay fresh for Sunday’s max test',
        },
        {
          exerciseId: isAdvanced ? 'explosive-pullup' : 'top-hold-pullup',
          sets: 2,
          reps: isAdvanced ? '2–3 crisp reps' : `${topHoldSec} sec`,
          restSeconds: 110 + recoveryBufferSec,
          tempoNote: isAdvanced
            ? 'Snap upward cleanly without kipping — zero fatigue grinding'
            : 'Short high-tension hold protecting elbows before test day',
        },
      );
    }

    return list.slice(0, maxMain);
  };

  const workoutTitles = [
    isZeroStrict ? 'Control & Eccentric Base' : 'Strict Control & Back Strength',
    'Volume & Strength Build',
    isAdvanced ? 'Explosive Power & Pause Control' : 'Pause & Isometric Strength',
    'Technique & Test Readiness',
  ];

  const barNote = hasBarDeclared
    ? ''
    : ' Requires a sturdy pull-up bar (update your profile equipment anytime).';

  const programDays = getPullupProgramDaysForWeek(weekNumber); // e.g. [1,3,4,6,7]
  const days: PlanDay[] = programDays.map((programDay, idxZero) => {
    const isSundayTest = idxZero === 4;
    const weekDay = ((programDay - 1) % 7) + 1;
    const scheduledDate = getPullupDateForProgramDay(startDate, programDay);

    if (isSundayTest) {
      const warmups = baseWarmups(true);
      const testMain: PlanExercise = {
        exerciseId: 'strict-pullup',
        sets: 1,
        reps: '1 max strict set (stop on form break)',
        restSeconds: 150,
        tempoNote:
          'Dead hang start, chin cleanly over bar, zero kipping or swinging. Stop immediately when form breaks.',
      };
      return {
        id: `w${weekNumber}-d5-pullups-test`,
        dayNumber: 5,
        programDay,
        weekDay: 7,
        scheduledDate,
        title: `Week ${weekNumber} Sunday Max Pull-up Test`,
        sessionType: 'skill',
        estimatedMinutes: Math.max(10, Math.min(20, minutesPerDay)),
        coachingNote: `Warm up thoroughly, take a short countdown, then perform ONE controlled maximum strict pull-up set (previous baseline: ${effectiveMax} reps · goal target: ${targetReps} reps). Zero extra burnout sets.${barNote}`,
        exercises: [...warmups, testMain],
        isWeeklyTest: true,
        testTargetReps: targetReps,
        previousMaxReps: effectiveMax,
      };
    }

    const warmups = baseWarmups(false);
    const mains = makeNormalWorkoutMain(idxZero);
    const combined = [...warmups, ...mains];
    const seen = new Set<string>();
    const deduped = combined.filter((ex) => {
      if (seen.has(ex.exerciseId)) return false;
      seen.add(ex.exerciseId);
      return true;
    });
    const ordered = [
      ...deduped.filter((ex) => isPullupWarmupDisplayItem(ex.exerciseId)),
      ...deduped.filter((ex) => !isPullupWarmupDisplayItem(ex.exerciseId)),
    ];

    const intensityTag = needsDeload
      ? `Lighter recovery-adjusted pulling load — stop sets crisp and completely pain-free.${barNote}`
      : idxZero === 1
        ? `Primary vertical-pull builder toward ${targetReps} strict pull-ups. Stop sets before form breaks.${barNote}`
        : idxZero === 2
          ? `${isAdvanced ? 'Explosive speed + strict pause control — stop as soon as bar speed slows.' : 'Controlled pause strength protecting elbows and building chin-over-bar power.'}${barNote}`
          : `Crisp technical work keeping shoulders and grip fresh for Sunday’s test (goal: ${targetReps} reps).${barNote}`;

    return {
      id: `w${weekNumber}-d${idxZero + 1}-pullups`,
      dayNumber: idxZero + 1,
      programDay,
      weekDay,
      scheduledDate,
      title: workoutTitles[idxZero],
      sessionType: idxZero === 2 ? 'skill' : 'strength',
      estimatedMinutes: Math.min(60, minutesPerDay),
      coachingNote: intensityTag,
      exercises: ordered,
    };
  });

  const adaptationSummary =
    weekNumber === 1
      ? `Week 1 built from your ${initialMax}-rep pull-up baseline toward ${targetReps} strict pull-ups (~${minutesPerDay} min/day).`
      : input.testSkipped
        ? `Week ${weekNumber} generated conservatively from your previous ${previousMax}-rep baseline because Week ${weekNumber - 1}'s Sunday test was missed (no result fabricated).`
        : needsDeload
          ? `Week ${weekNumber} reduced pulling volume and added rest after your previous week feedback (${analysis?.painReported ? 'elbow/shoulder discomfort noted' : analysis?.repDeltaVsPrevious !== null && (analysis?.repDeltaVsPrevious ?? 0) < 0 ? 'reps dipped' : 'high effort / missed sessions'}).`
          : strongProgress
            ? `Week ${weekNumber} progressed workload cleanly from your verified ${effectiveMax}-rep Sunday test toward ${targetReps} strict pull-ups.`
            : `Week ${weekNumber} consolidated your ${effectiveMax}-rep baseline with strict form and steady tendon-friendly pacing toward ${targetReps} reps.`;

  const focusLabel =
    weekNumber === 1
      ? isZeroStrict
        ? 'Grip, Hangs & Eccentric Foundation'
        : 'Pulling Foundation & Form'
      : needsDeload
        ? 'Adjusted Recovery & Tendon Care'
        : weekNumber === 2
          ? 'Steady Pulling Volume Build'
          : weekNumber === 3
            ? isAdvanced
              ? 'Power & Isometric Control'
              : 'Pause & Vertical Strength'
            : 'Peak Readiness & Final Check';

  return {
    weekNumber,
    focus: focusLabel,
    progressionFocus: needsDeload
      ? 'Dialed pulling volume down to restore fresh elbows, grip, and back mechanics.'
      : `Four structured Pull-up workouts + two real rest days leading into Sunday’s Week ${weekNumber} max test.`,
    recoveryGuidance:
      age >= 40
        ? 'Tuesday and Friday are real rest days — elbow and shoulder tendons need generous recovery between pulling days.'
        : 'Tuesday and Friday are full rest days between vertical-pull sessions to protect grip, elbows, and shoulders.',
    adaptivePullup: {
      version: 2,
      initialMaxReps: initialMax,
      targetReps,
      minutesPerDay,
      previousMaxReps: effectiveMax,
      testStatus: 'pending',
      generatedAt: new Date().toISOString(),
      generatedBy: 'local_engine',
      adaptationSummary,
      ...(analysis ? { weeklyAnalysis: analysis } : {}),
      equipment: selectedEquipment,
      experience: input.experience,
      profileSnapshot: {
        age,
        ...(typeof input.heightCm === 'number' ? { heightCm: input.heightCm } : {}),
        ...(typeof input.weightKg === 'number' ? { weightKg: input.weightKg } : {}),
        ...(input.gender ? { gender: input.gender as GenderOption } : {}),
      },
    },
    days,
  };
}

/**
 * Initial Week-1-ONLY Pull-ups local plan generator.
 * Weeks 2, 3, and 4 remain ungenerated until the previous week's Sunday max
 * strict pull-up test is completed or explicitly skipped.
 */
function buildPullup30DayLocalPlan(input: LocalPlanInput): TrainingPlan {
  const goal = getGoalById('pullups')!;
  const selectedEquipment =
    input.equipment ||
    (Array.isArray(input.assessment.equipment)
      ? input.assessment.equipment.map(String)
      : ['none']);
  const startDate = input.startDate || new Date().toISOString().slice(0, 10);
  const currentMax = Math.max(0, Math.round(Number(input.assessment.currentMaxReps ?? 0)));
  const rawTarget = Number(input.assessment.targetReps ?? 0);
  const targetReps =
    Number.isFinite(rawTarget) && rawTarget >= 1
      ? Math.max(Math.max(1, currentMax), Math.round(rawTarget))
      : Math.max(currentMax + 4, 5);
  const minutesPerDay = Math.min(90, Math.max(10, Number(input.assessment.minutesPerDay || 20)));
  const difficulty: ProgramDifficulty =
    currentMax <= 3 ? 'beginner' : currentMax >= PULLUP_ADVANCED_MIN_STRICT_REPS ? 'challenging' : 'normal';

  const week1 = buildPullupWeekLocal({
    weekNumber: 1,
    startDate,
    initialMaxReps: currentMax,
    previousMaxReps: currentMax,
    latestTestMaxReps: null,
    targetReps,
    minutesPerDay,
    experience: input.experience,
    equipment: selectedEquipment,
    age: input.age ?? Number(input.assessment.age ?? 28),
    heightCm: input.heightCm,
    weightKg: input.weightKg,
    gender: input.gender,
  });

  const nowIso = new Date().toISOString();
  return {
    id: `plan-pullups-${Date.now()}`,
    goalId: 'pullups',
    goalTitle: goal.title,
    planTitle: `30-Day Pull-ups — ${currentMax} → ${targetReps} Reps`,
    durationMonths: 1,
    startDate,
    difficulty,
    experienceLevel: input.experience,
    daysPerWeek: 5,
    targetFocus: `${targetReps} consecutive strict pull-ups`,
    summary: `Adaptive 30-day Pull-ups plan starting from ${currentMax} strict reps toward your ${targetReps}-rep target (~${minutesPerDay} min/day). Only Week 1 is generated now — Weeks 2, 3, and 4 adapt after each Sunday max strict pull-up test.`,
    objectives: [
      'Complete 4 structured Pull-up workouts + 2 real rest days each week.',
      'Perform one honest Sunday maximum strict pull-up test every 7th day.',
      `Generate Weeks 2–4 adaptively from real results toward ${targetReps} strict pull-ups.`,
    ],
    recoveryConsiderations: [
      'Tuesday and Friday are real rest days — elbows and shoulders adapt slower than muscle.',
      'Stop sets immediately when strict form breaks or sharp elbow/shoulder pain appears.',
    ],
    progressionCriteria: [
      'Complete Sunday’s max test to unlock and personalize the next 7-day cycle.',
      'Your original target is preserved accurately across all 4 weeks.',
    ],
    safetyCaveat: goal.medicalLimitationNote,
    checkpoints: [
      {
        week: 1,
        label: 'Week 1 Sunday Test (Day 7)',
        guidance: 'Warm up, complete one strict max pull-up set, and unlock adaptive Week 2.',
      },
      {
        week: 2,
        label: 'Week 2 Sunday Test (Day 14)',
        guidance: 'Log honest strict pull-up reps to unlock adaptive Week 3.',
      },
      {
        week: 3,
        label: 'Week 3 Sunday Test (Day 21)',
        guidance: 'Log honest strict pull-up reps to unlock adaptive Week 4.',
      },
      {
        week: 4,
        label: 'Week 4 Final Test (Day 28)',
        guidance: 'Compare initial, weekly, and final strict pull-ups against your original target.',
      },
    ],
    weeks: [week1],
    source: 'local_engine',
    status: 'active',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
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
  if (input.goalId === 'pullups' && !isFullBodyEarly) {
    return buildPullup30DayLocalPlan(input);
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
