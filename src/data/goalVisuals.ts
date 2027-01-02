import {
  EXERCISE_LIBRARY,
  FULL_BODY_EXERCISE_IDS,
  FUNCTIONAL_SUPPORT_EXERCISE_IDS,
} from './exercises';
import type { AssessmentProgramKey, GoalId, TrainingPlan } from '../types/fitness';

export type GoalCategoryId = 'all' | 'upper_body' | 'lower_body' | 'strength' | 'support';

export interface GoalVisualTheme {
  image: string;
  /** Primary brand accent hex (used as accents, overlays, borders, bars, indicators) */
  accentHex: string;
  /** High-contrast text color class for light/dark readability */
  accentTextClass: string;
  /** Soft wash for active programme cards */
  activeWashClass: string;
  /** Active/selected ring class matching the goal's accent color */
  activeRingClass: string;
  /** Subtle bottom gradient tint over the photograph */
  imageOverlayClass: string;
  /** Fallback background if image fails to load */
  fallbackBgClass: string;
}

export interface GoalCatalogItem {
  key: AssessmentProgramKey;
  goalId: GoalId;
  title: string;
  shortTitle: string;
  subtitle: string;
  difficultyLabel: string;
  exerciseCount: number;
  categories: Exclude<GoalCategoryId, 'all'>[];
  theme: GoalVisualTheme;
  imagePosition?: string;
  fullBody?: boolean;
  isNumeric: boolean;
  unit?: string;
}

export const HERO_BANNER_IMAGE = '/src/assets/images/kc_banner_challenge_1798634761325.jpg';

const PUSHUP_EXERCISE_COUNT = EXERCISE_LIBRARY.filter((e) =>
  e.goalIds.includes('pushups'),
).length;
const PULLUP_EXERCISE_COUNT = EXERCISE_LIBRARY.filter((e) =>
  e.goalIds.includes('pullups'),
).length;
const KNEE_EXERCISE_COUNT = FUNCTIONAL_SUPPORT_EXERCISE_IDS.knee_alignment.length;
const CARRYING_EXERCISE_COUNT = FUNCTIONAL_SUPPORT_EXERCISE_IDS.carrying_angle.length;
const FLAT_FEET_EXERCISE_COUNT = FUNCTIONAL_SUPPORT_EXERCISE_IDS.flat_feet.length;
const FULL_BODY_EXERCISE_COUNT = FULL_BODY_EXERCISE_IDS.length;

/** Shared visual catalog used by both Home and Progress so all 6 goals share one design language. */
export const GOAL_CATALOG: GoalCatalogItem[] = [
  {
    key: 'pushups',
    goalId: 'pushups',
    title: 'Push-ups',
    shortTitle: 'Push-ups',
    subtitle: 'Pressing power & strict chest control',
    difficultyLabel: 'All levels',
    exerciseCount: PUSHUP_EXERCISE_COUNT,
    categories: ['upper_body', 'strength'],
    imagePosition: 'object-center',
    isNumeric: true,
    unit: 'reps',
    theme: {
      image: '/src/assets/images/kc_card_pushup_1798634761907.jpg',
      accentHex: '#3867F5',
      accentTextClass: 'text-[#2451DB] dark:text-[#86A4FF]',
      activeWashClass: 'from-[#3867F5]/12 to-transparent',
      activeRingClass: 'ring-2 ring-[#3867F5]',
      imageOverlayClass: 'from-[#101B3D]/75 via-[#3867F5]/20 to-transparent',
      fallbackBgClass: 'bg-gradient-to-br from-[#101B3D] to-[#3867F5]',
    },
  },
  {
    key: 'pullups',
    goalId: 'pullups',
    title: 'Pull-ups',
    shortTitle: 'Pull-ups',
    subtitle: 'Upper back, arm & grip strength',
    difficultyLabel: 'All levels',
    exerciseCount: PULLUP_EXERCISE_COUNT,
    categories: ['upper_body', 'strength'],
    imagePosition: 'object-[50%_20%]',
    isNumeric: true,
    unit: 'reps',
    theme: {
      image: '/src/assets/images/kc_card_pullup_1798634762127.jpg',
      accentHex: '#7957D5',
      accentTextClass: 'text-[#5E38B8] dark:text-[#C0ABFF]',
      activeWashClass: 'from-[#7957D5]/12 to-transparent',
      activeRingClass: 'ring-2 ring-[#7957D5]',
      imageOverlayClass: 'from-[#101B3D]/75 via-[#7957D5]/22 to-transparent',
      fallbackBgClass: 'bg-gradient-to-br from-[#101B3D] to-[#7957D5]',
    },
  },
  {
    key: 'knee_support',
    goalId: 'knee_alignment',
    title: 'Knock Knees',
    shortTitle: 'Knock Knees',
    subtitle: 'Outer hips, glutes, core & foot arch control',
    difficultyLabel: 'Weekly',
    exerciseCount: KNEE_EXERCISE_COUNT,
    categories: ['lower_body', 'support'],
    imagePosition: 'object-[50%_20%]',
    isNumeric: false,
    theme: {
      image: '/src/assets/images/kc_card_knee_1798634762085.jpg',
      accentHex: '#0B927A',
      accentTextClass: 'text-[#087360] dark:text-[#5EEAD4]',
      activeWashClass: 'from-[#0B927A]/12 to-transparent',
      activeRingClass: 'ring-2 ring-[#0B927A]',
      imageOverlayClass: 'from-[#101B3D]/72 via-[#0B927A]/20 to-transparent',
      fallbackBgClass: 'bg-gradient-to-br from-[#101B3D] to-[#0B927A]',
    },
  },
  {
    key: 'carrying_angle',
    goalId: 'carrying_angle',
    title: 'Carrying Angle',
    shortTitle: 'Carrying Angle',
    subtitle: 'Shoulder, elbow & arm mobility',
    difficultyLabel: 'Guided',
    exerciseCount: CARRYING_EXERCISE_COUNT,
    categories: ['upper_body', 'support'],
    imagePosition: 'object-[50%_18%]',
    isNumeric: false,
    theme: {
      image: '/src/assets/images/kc_card_carrying_1798634762585.jpg',
      accentHex: '#F07859',
      accentTextClass: 'text-[#C44B2E] dark:text-[#FFA28B]',
      activeWashClass: 'from-[#F07859]/12 to-transparent',
      activeRingClass: 'ring-2 ring-[#F07859]',
      imageOverlayClass: 'from-[#101B3D]/72 via-[#F07859]/18 to-transparent',
      fallbackBgClass: 'bg-gradient-to-br from-[#101B3D] to-[#F07859]',
    },
  },
  {
    key: 'flat_feet',
    goalId: 'flat_feet',
    title: 'Flat Feet',
    shortTitle: 'Flat Feet',
    subtitle: 'Arch support & ankle balance drills',
    difficultyLabel: 'Guided',
    exerciseCount: FLAT_FEET_EXERCISE_COUNT,
    categories: ['lower_body', 'support'],
    imagePosition: 'object-center',
    isNumeric: false,
    theme: {
      image: '/src/assets/images/kc_card_flatfeet_1798634763221.jpg',
      accentHex: '#16A6A0',
      accentTextClass: 'text-[#0B7773] dark:text-[#6EE7E3]',
      activeWashClass: 'from-[#16A6A0]/12 to-transparent',
      activeRingClass: 'ring-2 ring-[#16A6A0]',
      imageOverlayClass: 'from-[#101B3D]/72 via-[#16A6A0]/20 to-transparent',
      fallbackBgClass: 'bg-gradient-to-br from-[#101B3D] to-[#16A6A0]',
    },
  },
  {
    key: 'full_body',
    goalId: 'lower_body',
    title: 'Full Body Workout',
    shortTitle: 'Full Body',
    subtitle: 'Balanced total-body conditioning',
    difficultyLabel: 'All levels',
    exerciseCount: FULL_BODY_EXERCISE_COUNT,
    categories: ['lower_body', 'strength'],
    imagePosition: 'object-[50%_26%]',
    fullBody: true,
    isNumeric: false,
    theme: {
      image: '/src/assets/images/kc_card_fullbody_1798634785344.jpg',
      accentHex: '#E5A52B',
      accentTextClass: 'text-[#9A6700] dark:text-[#FCD06B]',
      activeWashClass: 'from-[#E5A52B]/14 to-transparent',
      activeRingClass: 'ring-2 ring-[#E5A52B]',
      imageOverlayClass: 'from-[#101B3D]/75 via-[#E5A52B]/18 to-transparent',
      fallbackBgClass: 'bg-gradient-to-br from-[#101B3D] to-[#E5A52B]',
    },
  },
];

export const GOAL_CATALOG_BY_KEY: Record<AssessmentProgramKey, GoalCatalogItem> =
  Object.fromEntries(GOAL_CATALOG.map((item) => [item.key, item])) as Record<
    AssessmentProgramKey,
    GoalCatalogItem
  >;

export function findGoalCatalogForPlan(plan: TrainingPlan): GoalCatalogItem {
  if (plan.goalTitle === 'Full Body Workout') {
    return GOAL_CATALOG_BY_KEY.full_body;
  }
  return (
    GOAL_CATALOG.find((item) => !item.fullBody && item.goalId === plan.goalId) ||
    GOAL_CATALOG_BY_KEY.pushups
  );
}
