import { addDaysIso } from './programDuration';
import type {
  PlanDay,
  PlanExercise,
  TrainingPlan,
  UserProfile,
} from '../types/fitness';

export const KNOCK_KNEES_GOAL_TITLE = 'Knock Knees';

export const KNOCK_KNEES_WARMUP_IDS = [
  'butterfly-stretch',
  'calf-ankle-mobility',
  'towel-scrunches',
] as const;

export const KNOCK_KNEES_MAIN_IDS = [
  'side-lying-clamshell',
  'side-lying-hip-abduction',
  'glute-bridge',
  'wall-banded-squat',
  'lateral-step-downs',
] as const;

export const KNOCK_KNEES_ALL_IDS = [
  ...KNOCK_KNEES_WARMUP_IDS,
  ...KNOCK_KNEES_MAIN_IDS,
] as const;

const WARMUP_ID_SET = new Set<string>(KNOCK_KNEES_WARMUP_IDS);
const UNILATERAL_ID_SET = new Set<string>([
  'calf-ankle-mobility',
  'side-lying-clamshell',
  'side-lying-hip-abduction',
  'lateral-step-downs',
]);

/** Knock Knees specific display names (preserves shared library names for other goals). */
export const KNOCK_KNEES_DISPLAY_NAMES: Record<string, string> = {
  'butterfly-stretch': 'Butterfly Stretch',
  'calf-ankle-mobility': 'Calf & Ankle Mobility',
  'towel-scrunches': 'Towel Scrunches',
  'side-lying-clamshell': 'Clamshells',
  'side-lying-hip-abduction': 'Side-Lying Hip Abduction',
  'glute-bridge': 'Glute Bridge',
  'wall-banded-squat': 'Wall Squat / Banded Squat',
  'lateral-step-downs': 'Lateral Step-Downs',
};

export const KNOCK_KNEES_MUSCLE_GROUPS = [
  'Outer hips',
  'Glutes',
  'Core',
  'Foot arches',
] as const;

export const KNOCK_KNEES_PAIN_LOCATION_LABELS: Record<string, string> = {
  inner_knee: 'inner knee',
  outer_knee: 'outer knee',
  front_kneecap: 'front / kneecap',
  behind_knee: 'behind the knee',
  general: 'general knee area',
};

export const KNOCK_KNEES_SAFETY_POINTS = [
  'Maintain slow, controlled movement throughout every rep and hold.',
  'Do not force your knees into unnatural or uncomfortable positions.',
  'Do not push through significant, sharp, or worsening pain.',
  'Seek a professional assessment (doctor or physiotherapist) for persistent or worsening symptoms.',
] as const;

export const KNOCK_KNEES_GUIDANCE = {
  whyIncluded:
    'These 8 exercises gently warm up hips, ankles, and feet before strengthening the muscles that help guide your knees steadily during walking, stairs, and squats.',
  howToPerform:
    'Move slowly with steady breathing. Keep your kneecaps lined over your middle toes, pause during holds, and stop before form breaks down.',
  whyRecoveryMatters:
    'Non-consecutive training days give muscles, tendons, and joints at least one recovery day between sessions to adapt and stay comfortable.',
  whyConsistencyMatters:
    'Strength and movement control build gradually. Repeating this calm weekly routine consistently works better than rushing — noticeable improvements often take several weeks.',
  progressionNote:
    'Progress gently by improving control first, then moving toward the top of each rep or hold range, and only later adding a light resistance band when pain-free.',
} as const;

export interface KnockKneesSessionPrescription {
  exerciseId: string;
  section: 'warmup' | 'main';
  sets: number;
  reps: string;
  restSeconds: number;
  tempoNote: string;
  perSide: boolean;
}

export function isKnockKneesPlan(plan?: Pick<TrainingPlan, 'goalId'> | null): boolean {
  return Boolean(plan && plan.goalId === 'knee_alignment');
}

/** Return the current visible goal name while preserving legacy saved data safely. */
export function getVisibleGoalTitle(plan?: Pick<TrainingPlan, 'goalId' | 'goalTitle'> | null): string {
  if (!plan) return '';
  if (plan.goalId === 'knee_alignment') return KNOCK_KNEES_GOAL_TITLE;
  return plan.goalTitle;
}

export function isKnockKneesWarmupItem(exerciseId: string): boolean {
  return WARMUP_ID_SET.has(exerciseId);
}

export function isKnockKneesUnilateral(exerciseId: string): boolean {
  return UNILATERAL_ID_SET.has(exerciseId);
}

export function getKnockKneesDisplayName(exerciseId: string, fallbackName: string): string {
  return KNOCK_KNEES_DISPLAY_NAMES[exerciseId] || fallbackName;
}

/** Exact approved Knock Knees exercise prescriptions, scaled sensibly by available time (no extra exercises). */
export function getKnockKneesPrescriptions(minutesPerDay: number): PlanExercise[] {
  const safeMins = Number.isFinite(minutesPerDay) ? minutesPerDay : 25;
  const isExpress = safeMins <= 18;
  const isExtended = safeMins >= 32;

  const warmupSets = isExpress ? 1 : 2;
  const mainSets = isExpress ? 2 : 3;
  const mainRest = isExpress ? 40 : isExtended ? 60 : 45;
  const warmupRest = isExpress ? 20 : isExtended ? 30 : 25;

  return [
    // Warm-up & Mobility
    {
      exerciseId: 'butterfly-stretch',
      sets: warmupSets,
      reps: '20–30 sec',
      restSeconds: warmupRest,
      tempoNote: 'Sit tall, knees relax outward, calm steady breaths.',
    },
    {
      exerciseId: 'calf-ankle-mobility',
      sets: 1,
      reps: '10–15 / side',
      restSeconds: warmupRest,
      tempoNote: 'Slow ankle circles or wall knee-to-wall glide with heel flat.',
    },
    {
      exerciseId: 'towel-scrunches',
      sets: warmupSets,
      reps: '30–45 sec',
      restSeconds: warmupRest,
      tempoNote: 'Heels stay flat; gently draw towel with toes & foot arch.',
    },
    // Main Strengthening Exercises
    {
      exerciseId: 'side-lying-clamshell',
      sets: mainSets,
      reps: '12–15 / side · 2s hold',
      restSeconds: mainRest,
      tempoNote: 'Hips stacked vertically, heels touching, 2-second top hold.',
    },
    {
      exerciseId: 'side-lying-hip-abduction',
      sets: mainSets,
      reps: '12–15 / side',
      restSeconds: mainRest,
      tempoNote: 'Top leg straight, toes forward, lift smoothly with outer hip.',
    },
    {
      exerciseId: 'glute-bridge',
      sets: mainSets,
      reps: '12–15 · 2s squeeze',
      restSeconds: mainRest,
      tempoNote: 'Feet flat, knees aligned forward, 2-second glute squeeze at top.',
    },
    {
      exerciseId: 'wall-banded-squat',
      sets: mainSets,
      reps: '10–12 reps',
      restSeconds: isExtended ? 65 : mainRest + 5,
      tempoNote: isExtended
        ? 'Slow 3s lower, knees track over middle toes, light band optional.'
        : 'Knees track over middle toes, pain-free depth, light band optional.',
    },
    {
      exerciseId: 'lateral-step-downs',
      sets: mainSets,
      reps: '8–10 / leg',
      restSeconds: isExtended ? 65 : mainRest + 5,
      tempoNote: 'Slow 2–3s controlled lower, pelvis level, light heel tap.',
    },
  ];
}

export function buildKnockKneesPlan(params: {
  startDate: string;
  profile: UserProfile;
  minutesPerDay: number;
  hasKneePain?: string;
  kneePainLocation?: string;
}): TrainingPlan {
  const nowIso = new Date().toISOString();
  const safeMins = [15, 25, 35].includes(Math.round(params.minutesPerDay))
    ? Math.round(params.minutesPerDay)
    : params.minutesPerDay <= 18
      ? 15
      : params.minutesPerDay >= 32
        ? 35
        : 25;

  const painStatus = params.hasKneePain || 'no_pain';
  const hasPain = painStatus === 'mild_pain' || painStatus === 'frequent_pain';
  const painLocLabel = params.kneePainLocation
    ? KNOCK_KNEES_PAIN_LOCATION_LABELS[params.kneePainLocation] || ''
    : '';

  const baseExercises = getKnockKneesPrescriptions(safeMins);

  const painNote =
    painStatus === 'frequent_pain'
      ? `You noted frequent knee discomfort${painLocLabel ? ` (${painLocLabel})` : ''}. Keep movements very gentle and pain-free, and consider a professional assessment before increasing load.`
      : painStatus === 'mild_pain'
        ? `You noted mild knee discomfort${painLocLabel ? ` (${painLocLabel})` : ''}. Stay in a comfortable range, skip any exercise that triggers sharp pain, and focus on slow control.`
        : 'Focus on smooth, controlled movement with knees tracking gently over middle toes.';

  // Strict non-consecutive weekly rhythm: Mon (1), Wed (3), Fri (5); Recovery on Tue (2), Thu (4), Sat (6), Sun (7)
  const sessions: { dayNumber: number; programDay: number; weekDay: number; title: string; note: string }[] = [
    {
      dayNumber: 1,
      programDay: 1,
      weekDay: 1,
      title: 'Session 1 · Full Routine',
      note: `Start the week with calm, controlled form across all 8 exercises. ${painNote}`,
    },
    {
      dayNumber: 2,
      programDay: 3,
      weekDay: 3,
      title: 'Session 2 · Full Routine',
      note: `Midweek session after your recovery day. Notice smooth hip and arch control. ${painNote}`,
    },
    {
      dayNumber: 3,
      programDay: 5,
      weekDay: 5,
      title: 'Session 3 · Full Routine',
      note: `Final weekly session before weekend recovery. Keep reps clean and unhurried. ${painNote}`,
    },
  ];

  // Align week's Mon-Sun dates starting from params.startDate (without shifting UTC)
  const days: PlanDay[] = sessions.map((s) => ({
    id: `knock-knees-w1-d${s.weekDay}`,
    dayNumber: s.dayNumber,
    programDay: s.programDay,
    weekDay: s.weekDay,
    scheduledDate: addDaysIso(params.startDate, s.programDay - 1),
    title: s.title,
    sessionType: 'strength',
    estimatedMinutes: safeMins,
    coachingNote: s.note,
    exercises: baseExercises.map((ex) => ({ ...ex })),
    completed: false,
  }));

  const targetFocus = hasPain
    ? 'Gentle pain-free hip, glute, core & foot arch control'
    : 'Consistent outer hip, glute, core & foot arch strengthening';

  return {
    id: `plan-knock-knees-${Date.now()}`,
    goalId: 'knee_alignment',
    goalTitle: KNOCK_KNEES_GOAL_TITLE,
    planTitle: 'Knock Knees Weekly Routine',
    durationMonths: 1,
    startDate: params.startDate,
    targetFocus,
    experienceLevel: params.profile.experience || 'beginner',
    daysPerWeek: 3,
    progressionStrategy: KNOCK_KNEES_GUIDANCE.progressionNote,
    summary: KNOCK_KNEES_GUIDANCE.whyIncluded,
    objectives: [
      'Strengthen outer hips and glutes for steadier knee control.',
      'Build gentle core and foot arch support.',
      'Move with slow, pain-free technique on non-consecutive days.',
    ],
    recoveryConsiderations: [
      'At least one recovery day between every training session.',
      'Consistency over several weeks matters more than pushing intensity.',
    ],
    progressionCriteria: [
      'Improve form and steadiness before increasing reps or hold time.',
      'Add a light resistance band only when bodyweight feels smooth and pain-free.',
    ],
    safetyCaveat: KNOCK_KNEES_SAFETY_POINTS.join(' '),
    checkpoints: [],
    weeks: [
      {
        weekNumber: 1,
        focus: 'Repeatable Weekly Routine',
        progressionFocus: KNOCK_KNEES_GUIDANCE.progressionNote,
        recoveryGuidance:
          'Recovery days (at least one between sessions) let outer hips, glutes, knees, and foot arches adapt comfortably. Light walking or gentle stretching is optional.',
        days,
      },
    ],
    source: 'local_engine',
    status: 'active',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}
