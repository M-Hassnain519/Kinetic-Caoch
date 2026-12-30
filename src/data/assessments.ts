import type { AssessmentVisualKey } from '../components/AssessmentVisual';
import type {
  AssessmentProgramKey,
  AssessmentRecord,
  ExperienceLevel,
  GoalId,
  PlanDurationMonths,
  ProgramDifficulty,
} from '../types/fitness';

export type AssessmentFieldType =
  | 'number'
  | 'select'
  | 'multiselect'
  | 'text'
  | 'duration'
  | 'difficulty';

export interface AssessmentOption {
  value: string;
  label: string;
  /** Optional concise supporting line (1 short phrase max) */
  sub?: string;
  /** Matching illustration from AssessmentVisual library */
  visual?: AssessmentVisualKey;
  /** When selected, clears all other options in a multiselect group */
  exclusive?: boolean;
}

export interface AssessmentFieldDef {
  id: string;
  type: AssessmentFieldType;
  label: string;
  helper?: string;
  required?: boolean;
  placeholder?: string;
  unit?: string;
  min?: number;
  max?: number;
  maxLength?: number;
  /** Preferred layout hint for selection cards */
  layout?: 'grid2' | 'grid3' | 'list';
  /** Optional compact visual reference beside a numeric input */
  visualRef?: AssessmentVisualKey;
  /** Optional quick-tap suggestion chips for short text goals */
  suggestions?: string[];
  options?: AssessmentOption[];
  /** Calm advisory message shown when a specific option value is selected */
  advisoryWhen?: {
    values: string[];
    message: string;
  };
}

export interface AssessmentStepDef {
  id: string;
  title: string;
  description?: string;
  fields: AssessmentFieldDef[];
}

export interface GoalAssessmentFlow {
  programKey: AssessmentProgramKey;
  goalId: GoalId;
  title: string;
  shortTitle: string;
  /** Non-diagnostic / functional-support reminder shown clearly where relevant */
  disclaimer?: string;
  steps: AssessmentStepDef[];
  /** Keys summarized on the final review screen */
  summaryFields: { id: string; label: string; suffix?: string }[];
}

const EXPERIENCE_OPTIONS: AssessmentOption[] = [
  {
    value: 'beginner',
    label: 'Beginner',
    sub: '0–6 months',
    visual: 'level_beginner',
  },
  {
    value: 'intermediate',
    label: 'Intermediate',
    sub: '6–24 months',
    visual: 'level_intermediate',
  },
  {
    value: 'advanced',
    label: 'Advanced',
    sub: '2+ years',
    visual: 'level_advanced',
  },
];

const DAYS_PER_WEEK_OPTIONS: AssessmentOption[] = [
  { value: '2', label: '2 days', sub: 'Light start' },
  { value: '3', label: '3 days', sub: 'Balanced' },
  { value: '4', label: '4 days', sub: 'Steady' },
  { value: '5', label: '5 days', sub: 'Frequent' },
];

const MINUTES_PER_DAY_OPTIONS: AssessmentOption[] = [
  { value: '15', label: '15 min' },
  { value: '25', label: '25 min' },
  { value: '40', label: '40 min' },
  { value: '55', label: '55+ min' },
];

export const DURATION_OPTIONS: { value: PlanDurationMonths; label: string; sub: string }[] = [
  { value: 1, label: '1 Month', sub: '30 days' },
  { value: 2, label: '2 Months', sub: '60 days' },
  { value: 3, label: '3 Months', sub: '90 days' },
];

export const DIFFICULTY_OPTIONS: {
  value: ProgramDifficulty;
  label: string;
  sub: string;
}[] = [
  { value: 'beginner', label: 'Beginner', sub: 'Gentle pace, extra rest' },
  { value: 'normal', label: 'Normal', sub: 'Balanced weekly build' },
  { value: 'challenging', label: 'Challenging', sub: 'Higher load, safe recovery' },
];

/** Backward-compatible display labels for retired/consolidated legacy values */
const LEGACY_VALUE_LABELS: Record<string, string> = {
  wall_or_incline: 'Wall or incline push-ups',
  partial_floor: 'Partial floor push-ups',
  controlled_floor: 'Standard push-ups',
  strict_paused: 'Strict paused push-ups',
  conservative: 'Beginner',
  moderate: 'Normal',
};

export const GOAL_ASSESSMENT_FLOWS: Record<AssessmentProgramKey, GoalAssessmentFlow> = {
  /* ───────────────────────── 1. PUSH-UPS ───────────────────────── */
  pushups: {
    programKey: 'pushups',
    goalId: 'pushups',
    title: 'Push-ups Assessment',
    shortTitle: 'Push-ups',
    steps: [
      {
        id: 'ability',
        title: 'Your push-up starting point',
        description: 'Pick the variation you can do with clean form and enter your best single set.',
        fields: [
          {
            id: 'formVariation',
            type: 'select',
            label: 'Which push-up matches your clean form?',
            required: true,
            layout: 'grid2',
            options: [
              {
                value: 'wall',
                label: 'Wall push-up',
                sub: 'Hands on wall',
                visual: 'pushup_wall',
              },
              {
                value: 'incline',
                label: 'Incline push-up',
                sub: 'Hands elevated',
                visual: 'pushup_incline',
              },
              {
                value: 'knee',
                label: 'Knee push-up',
                sub: 'Knees on mat',
                visual: 'pushup_knee',
              },
              {
                value: 'standard',
                label: 'Standard push-up',
                sub: 'Full floor plank',
                visual: 'pushup_standard',
              },
            ],
          },
          {
            id: 'currentMaxReps',
            type: 'number',
            label: 'Max clean reps in one set',
            helper: 'Enter 0 if starting on wall, incline, or knees.',
            required: true,
            min: 0,
            max: 150,
            placeholder: 'e.g., 0, 8, 15',
            unit: 'reps',
          },
        ],
      },
      {
        id: 'experience_gear',
        title: 'Experience & equipment',
        fields: [
          {
            id: 'experience',
            type: 'select',
            label: 'Strength training experience',
            required: true,
            layout: 'grid3',
            options: EXPERIENCE_OPTIONS,
          },
          {
            id: 'equipment',
            type: 'multiselect',
            label: 'What can you use?',
            helper: 'Select all that apply.',
            required: true,
            layout: 'grid2',
            options: [
              {
                value: 'none',
                label: 'No equipment',
                sub: 'Bodyweight & floor',
                visual: 'equip_none',
                exclusive: true,
              },
              {
                value: 'towel_or_mat',
                label: 'Exercise mat',
                sub: 'Knee & floor comfort',
                visual: 'equip_mat',
              },
              {
                value: 'chair_or_bench',
                label: 'Chair or bench',
                sub: 'Incline support',
                visual: 'equip_chair',
              },
              {
                value: 'wall',
                label: 'Flat wall',
                sub: 'Gentle pressing angle',
                visual: 'equip_wall',
              },
            ],
          },
        ],
      },
      {
        id: 'schedule',
        title: 'Schedule & duration',
        fields: [
          {
            id: 'durationMonths',
            type: 'duration',
            label: 'Programme duration',
            required: true,
          },
          {
            id: 'daysPerWeek',
            type: 'select',
            label: 'Training days per week',
            helper: 'Includes rest days between pressing sessions.',
            required: true,
            layout: 'grid2',
            options: DAYS_PER_WEEK_OPTIONS,
          },
          {
            id: 'minutesPerDay',
            type: 'select',
            label: 'Time per session',
            required: true,
            layout: 'grid2',
            options: MINUTES_PER_DAY_OPTIONS,
          },
        ],
      },
      {
        id: 'intensity_target',
        title: 'Pace, target & notes',
        fields: [
          {
            id: 'difficulty',
            type: 'difficulty',
            label: 'Training intensity',
            helper: 'Controls weekly workload while keeping rest days safe.',
            required: true,
          },
          {
            id: 'targetPerformance',
            type: 'text',
            label: 'Your push-up target',
            required: true,
            maxLength: 140,
            placeholder: 'e.g., 15 strict push-ups',
            suggestions: [
              'First 5 floor push-ups',
              '15 clean push-ups',
              'Stronger chest & arms',
            ],
          },
          {
            id: 'painOrLimitations',
            type: 'text',
            label: 'Wrist, elbow, or shoulder notes',
            helper: 'Leave blank if pain-free.',
            required: false,
            maxLength: 240,
            placeholder: 'e.g., mild wrist stiffness on floor',
          },
        ],
      },
    ],
    summaryFields: [
      { id: 'formVariation', label: 'Starting form' },
      { id: 'currentMaxReps', label: 'Current max', suffix: 'reps' },
      { id: 'experience', label: 'Experience' },
      { id: 'equipment', label: 'Equipment' },
      { id: 'daysPerWeek', label: 'Days / week' },
      { id: 'minutesPerDay', label: 'Session length', suffix: 'min' },
      { id: 'targetPerformance', label: 'Target' },
      { id: 'painOrLimitations', label: 'Notes' },
    ],
  },

  /* ───────────────────────── 2. PULL-UPS ───────────────────────── */
  pullups: {
    programKey: 'pullups',
    goalId: 'pullups',
    title: 'Pull-ups Assessment',
    shortTitle: 'Pull-ups',
    steps: [
      {
        id: 'pull_ability',
        title: 'Your pulling starting point',
        description: 'Choose the closest level and log your clean rep baseline.',
        fields: [
          {
            id: 'pullAbility',
            type: 'select',
            label: 'What can you do cleanly right now?',
            required: true,
            layout: 'grid2',
            options: [
              {
                value: 'hang_only',
                label: 'Hang or building up',
                sub: 'No pull-up yet',
                visual: 'pullup_hang',
              },
              {
                value: 'assisted',
                label: 'Assisted or rows',
                sub: 'Band or low bar',
                visual: 'pullup_assisted',
              },
              {
                value: 'negative',
                label: 'Slow lowers',
                sub: 'Partial or negatives',
                visual: 'pullup_negative',
              },
              {
                value: 'strict',
                label: 'Strict pull-ups',
                sub: 'Chin over bar',
                visual: 'pullup_strict',
              },
            ],
          },
          {
            id: 'currentMaxReps',
            type: 'number',
            label: 'Max strict pull-ups in one set',
            helper: 'No swinging. Enter 0 if working toward your first rep.',
            required: true,
            min: 0,
            max: 60,
            placeholder: 'e.g., 0, 3, 8',
            unit: 'reps',
          },
        ],
      },
      {
        id: 'hang_comfort',
        title: 'Grip hold & joint comfort',
        fields: [
          {
            id: 'deadHangSeconds',
            type: 'number',
            label: 'Comfortable dead-hang hold',
            helper: 'Enter 0 if you cannot hang yet or have no bar.',
            required: true,
            min: 0,
            max: 180,
            placeholder: 'e.g., 20',
            unit: 'sec',
          },
          {
            id: 'gripComfort',
            type: 'select',
            label: 'How do elbows and shoulders feel hanging?',
            required: true,
            layout: 'list',
            options: [
              { value: 'comfortable', label: 'Comfortable on the bar' },
              { value: 'mild_tightness', label: 'Mild tightness or grip fatigue' },
              { value: 'tender', label: 'Tender — keep volume gentle' },
            ],
            advisoryWhen: {
              values: ['tender'],
              message:
                'If elbow or shoulder tenderness lingers during daily tasks, consider checking with a healthcare professional before adding pulling volume.',
            },
          },
        ],
      },
      {
        id: 'equipment_exp',
        title: 'Bar, gear & experience',
        fields: [
          {
            id: 'equipment',
            type: 'multiselect',
            label: 'What equipment can you use?',
            helper: 'Select all that apply.',
            required: true,
            layout: 'grid2',
            options: [
              {
                value: 'pullup_bar',
                label: 'Pull-up bar',
                sub: 'Overhead bar',
                visual: 'equip_bar',
              },
              {
                value: 'resistance_band',
                label: 'Resistance band',
                sub: 'Assisted reps',
                visual: 'equip_band',
              },
              {
                value: 'low_bar_rings',
                label: 'Low bar / rings',
                sub: 'Bodyweight rows',
                visual: 'equip_rings',
              },
              {
                value: 'chair_or_bench',
                label: 'Chair or bench',
                sub: 'Step-up assist',
                visual: 'equip_chair',
              },
              {
                value: 'none',
                label: 'No bar yet',
                sub: 'Floor prep only',
                visual: 'equip_none',
                exclusive: true,
              },
            ],
          },
          {
            id: 'experience',
            type: 'select',
            label: 'Pulling experience',
            required: true,
            layout: 'grid3',
            options: EXPERIENCE_OPTIONS,
          },
        ],
      },
      {
        id: 'schedule',
        title: 'Schedule & duration',
        fields: [
          {
            id: 'durationMonths',
            type: 'duration',
            label: 'Programme duration',
            required: true,
          },
          {
            id: 'daysPerWeek',
            type: 'select',
            label: 'Training days per week',
            helper: 'Rest days protect your elbows and grip.',
            required: true,
            layout: 'grid2',
            options: DAYS_PER_WEEK_OPTIONS,
          },
          {
            id: 'minutesPerDay',
            type: 'select',
            label: 'Time per session',
            required: true,
            layout: 'grid2',
            options: MINUTES_PER_DAY_OPTIONS,
          },
        ],
      },
      {
        id: 'intensity_target',
        title: 'Pace, target & notes',
        fields: [
          {
            id: 'difficulty',
            type: 'difficulty',
            label: 'Training intensity',
            helper: 'Controls sets, holds, and rest periods safely.',
            required: true,
          },
          {
            id: 'targetPerformance',
            type: 'text',
            label: 'Your pull-up target',
            required: true,
            maxLength: 140,
            placeholder: 'e.g., first strict pull-up',
            suggestions: [
              'First strict pull-up',
              '5 clean pull-ups',
              'Stronger grip & back',
            ],
          },
          {
            id: 'painOrLimitations',
            type: 'text',
            label: 'Past injuries or notes',
            helper: 'Leave blank if pain-free.',
            required: false,
            maxLength: 240,
            placeholder: 'e.g., sensitive right elbow',
          },
        ],
      },
    ],
    summaryFields: [
      { id: 'pullAbility', label: 'Starting level' },
      { id: 'currentMaxReps', label: 'Current max', suffix: 'reps' },
      { id: 'deadHangSeconds', label: 'Dead hang', suffix: 'sec' },
      { id: 'gripComfort', label: 'Hanging comfort' },
      { id: 'equipment', label: 'Equipment' },
      { id: 'experience', label: 'Experience' },
      { id: 'daysPerWeek', label: 'Days / week' },
      { id: 'minutesPerDay', label: 'Session length', suffix: 'min' },
      { id: 'targetPerformance', label: 'Target' },
      { id: 'painOrLimitations', label: 'Notes' },
    ],
  },

  /* ───────────────────────── 3. KNEE SUPPORT ───────────────────────── */
  knee_support: {
    programKey: 'knee_support',
    goalId: 'knee_alignment',
    title: 'Knee Support Assessment',
    shortTitle: 'Knee Support',
    disclaimer:
      'Builds lower-limb strength, hip control, and balance. This is not a medical diagnosis and does not promise structural alignment changes.',
    steps: [
      {
        id: 'comfort_limits',
        title: 'Everyday knee comfort',
        fields: [
          {
            id: 'dailyComfort',
            type: 'select',
            label: 'How do your knees feel day to day?',
            required: true,
            layout: 'grid2',
            options: [
              {
                value: 'comfortable',
                label: 'Comfortable',
                sub: 'Walking & stairs feel fine',
                visual: 'comfort_good',
              },
              {
                value: 'fatigue_after_standing',
                label: 'Mild fatigue',
                sub: 'After long standing',
                visual: 'comfort_mild',
              },
              {
                value: 'stairs_or_squats',
                label: 'Stairs or squats',
                sub: 'Some discomfort',
                visual: 'comfort_stairs',
              },
              {
                value: 'sensitive',
                label: 'Sensitive',
                sub: 'Keep sessions gentle',
                visual: 'comfort_sensitive',
              },
            ],
          },
          {
            id: 'functionalLimitations',
            type: 'multiselect',
            label: 'Any movements that feel unsteady?',
            helper: 'Select all that apply.',
            required: true,
            layout: 'list',
            options: [
              { value: 'stairs', label: 'Climbing or descending stairs' },
              { value: 'squatting', label: 'Squatting or bending low' },
              { value: 'single_leg', label: 'Single-leg balance or lunges' },
              { value: 'long_walks', label: 'Long walks or standing' },
              { value: 'none_major', label: 'None — general support only', exclusive: true },
            ],
          },
        ],
      },
      {
        id: 'safety_check',
        title: 'Quick safety check',
        fields: [
          {
            id: 'symptoms',
            type: 'multiselect',
            label: 'Do you notice any of these?',
            helper: 'Select all that apply.',
            required: true,
            layout: 'list',
            options: [
              { value: 'mild_ache', label: 'Mild ache after activity' },
              { value: 'stiffness', label: 'Morning or sitting stiffness' },
              { value: 'clicking', label: 'Painless clicking' },
              { value: 'sharp_or_swelling', label: 'Sharp pain, locking, or swelling' },
              { value: 'no_symptoms', label: 'No pain or swelling', exclusive: true },
            ],
            advisoryWhen: {
              values: ['sharp_or_swelling'],
              message:
                'Sharp pain, locking, or swelling should be checked by a doctor or physiotherapist before loaded knee training.',
            },
          },
          {
            id: 'clinicalEvaluation',
            type: 'select',
            label: 'Have you seen a clinician for this?',
            required: true,
            layout: 'list',
            options: [
              { value: 'not_needed', label: 'No persistent pain at present' },
              { value: 'cleared', label: 'Yes — cleared for gentle exercise' },
              { value: 'not_yet', label: 'Not yet — keep mild & supportive' },
            ],
          },
        ],
      },
      {
        id: 'activity_equipment',
        title: 'Activity & equipment',
        fields: [
          {
            id: 'activityHistory',
            type: 'select',
            label: 'Weekly lower-body activity',
            required: true,
            layout: 'grid2',
            options: [
              {
                value: 'mostly_seated',
                label: 'Mostly seated',
                sub: 'Low daily movement',
                visual: 'activity_seated',
              },
              {
                value: 'light_walking',
                label: 'Regular walks',
                sub: 'Light errands',
                visual: 'activity_walk',
              },
              {
                value: 'recreational',
                label: 'Occasional',
                sub: 'Casual workouts',
                visual: 'activity_moderate',
              },
              {
                value: 'active',
                label: 'Active',
                sub: 'Regular sports',
                visual: 'activity_active',
              },
            ],
          },
          {
            id: 'equipment',
            type: 'multiselect',
            label: 'Available support gear',
            helper: 'Select all that apply.',
            required: true,
            layout: 'grid2',
            options: [
              {
                value: 'none',
                label: 'Bodyweight & wall',
                sub: 'No extra gear',
                visual: 'equip_wall',
                exclusive: true,
              },
              {
                value: 'towel_or_mat',
                label: 'Exercise mat',
                sub: 'Floor comfort',
                visual: 'equip_mat',
              },
              {
                value: 'resistance_band',
                label: 'Mini band',
                sub: 'Hip activation',
                visual: 'equip_band',
              },
              {
                value: 'chair_or_bench',
                label: 'Sturdy chair',
                sub: 'Balance support',
                visual: 'equip_chair',
              },
            ],
          },
        ],
      },
      {
        id: 'schedule',
        title: 'Schedule & duration',
        fields: [
          {
            id: 'durationMonths',
            type: 'duration',
            label: 'Programme duration',
            required: true,
          },
          {
            id: 'daysPerWeek',
            type: 'select',
            label: 'Practice days per week',
            required: true,
            layout: 'grid2',
            options: DAYS_PER_WEEK_OPTIONS,
          },
          {
            id: 'minutesPerDay',
            type: 'select',
            label: 'Time per session',
            required: true,
            layout: 'grid3',
            options: MINUTES_PER_DAY_OPTIONS.slice(0, 3),
          },
        ],
      },
      {
        id: 'intensity_target',
        title: 'Pace, target & notes',
        fields: [
          {
            id: 'difficulty',
            type: 'difficulty',
            label: 'Training intensity',
            helper: 'Keeps the same 6 support exercises while adjusting sets, holds, and rest.',
            required: true,
          },
          {
            id: 'targetPerformance',
            type: 'text',
            label: 'Your knee support goal',
            required: true,
            maxLength: 140,
            placeholder: 'e.g., steadier control on stairs',
            suggestions: [
              'Steadier stairs & squats',
              'Better hip & leg control',
              'More confident balance',
            ],
          },
          {
            id: 'painOrLimitations',
            type: 'text',
            label: 'Past knee injuries or notes',
            helper: 'Leave blank if none.',
            required: false,
            maxLength: 240,
            placeholder: 'e.g., avoid deep kneeling',
          },
        ],
      },
    ],
    summaryFields: [
      { id: 'dailyComfort', label: 'Daily comfort' },
      { id: 'functionalLimitations', label: 'Unsteady movements' },
      { id: 'symptoms', label: 'Symptoms' },
      { id: 'clinicalEvaluation', label: 'Clinical check' },
      { id: 'activityHistory', label: 'Activity level' },
      { id: 'equipment', label: 'Equipment' },
      { id: 'daysPerWeek', label: 'Days / week' },
      { id: 'minutesPerDay', label: 'Session length', suffix: 'min' },
      { id: 'targetPerformance', label: 'Target' },
      { id: 'painOrLimitations', label: 'Notes' },
    ],
  },

  /* ───────────────────────── 4. CARRYING ANGLE ───────────────────────── */
  carrying_angle: {
    programKey: 'carrying_angle',
    goalId: 'carrying_angle',
    title: 'Carrying Angle Assessment',
    shortTitle: 'Carrying Angle',
    disclaimer:
      'Builds upper-limb strength, shoulder mobility, and comfortable grip habits. Natural elbow carrying angle varies widely and cannot be changed by exercise.',
    steps: [
      {
        id: 'elbow_comfort',
        title: 'Elbow & grip comfort',
        fields: [
          {
            id: 'elbowComfort',
            type: 'select',
            label: 'How do your elbows feel when pressing or pulling?',
            required: true,
            layout: 'grid2',
            options: [
              {
                value: 'comfortable',
                label: 'Comfortable',
                sub: 'No irritation',
                visual: 'comfort_good',
              },
              {
                value: 'straight_bar_awkward',
                label: 'Awkward on bars',
                sub: 'Fixed straight grip',
                visual: 'comfort_bar_awkward',
              },
              {
                value: 'inner_outer_fatigue',
                label: 'Mild fatigue',
                sub: 'After arm work',
                visual: 'comfort_mild',
              },
              {
                value: 'tender',
                label: 'Tender',
                sub: 'Keep loading gentle',
                visual: 'comfort_sensitive',
              },
            ],
          },
          {
            id: 'elbowSymptoms',
            type: 'multiselect',
            label: 'Any sensations around elbow or forearm?',
            helper: 'Select all that apply.',
            required: true,
            layout: 'list',
            options: [
              { value: 'grip_strain', label: 'Wrist or forearm strain on straight bars' },
              { value: 'tight_extension', label: 'Stiffness straightening the arm' },
              { value: 'tingling_or_sharp', label: 'Sharp pain, numbness, or tingling' },
              { value: 'none', label: 'No symptoms — general comfort focus', exclusive: true },
            ],
            advisoryWhen: {
              values: ['tingling_or_sharp'],
              message:
                'Sharp elbow pain, numbness, or tingling should be evaluated by a healthcare professional before progressive upper-body loading.',
            },
          },
        ],
      },
      {
        id: 'background_check',
        title: 'Upper-body activity & check status',
        fields: [
          {
            id: 'trainingBackground',
            type: 'select',
            label: 'Recent arm and upper-body activity',
            required: true,
            layout: 'grid2',
            options: [
              {
                value: 'none_recent',
                label: 'New to training',
                sub: 'No regular upper body',
                visual: 'activity_seated',
              },
              {
                value: 'light_general',
                label: 'Light everyday',
                sub: 'Occasional sessions',
                visual: 'activity_walk',
              },
              {
                value: 'bodyweight_push_pull',
                label: 'Push & pull',
                sub: 'Bodyweight basics',
                visual: 'activity_push_pull',
              },
              {
                value: 'bar_or_weights',
                label: 'Bars or weights',
                sub: 'Regular lifting',
                visual: 'activity_weights',
              },
            ],
          },
          {
            id: 'clinicalEvaluation',
            type: 'select',
            label: 'Have you seen a clinician for this?',
            required: true,
            layout: 'list',
            options: [
              { value: 'not_needed', label: 'No persistent pain / just learning' },
              { value: 'cleared', label: 'Yes — cleared for gentle training' },
              { value: 'not_yet', label: 'Not yet — keep gentle & supportive' },
            ],
          },
        ],
      },
      {
        id: 'equipment',
        title: 'Grip & equipment available',
        fields: [
          {
            id: 'equipment',
            type: 'multiselect',
            label: 'Which setups can you use?',
            helper: 'Select all that apply.',
            required: true,
            layout: 'grid2',
            options: [
              {
                value: 'none',
                label: 'Floor & wall',
                sub: 'Bodyweight only',
                visual: 'equip_wall',
                exclusive: true,
              },
              {
                value: 'chair_or_bench',
                label: 'Chair or bench',
                sub: 'Elevated angle',
                visual: 'equip_chair',
              },
              {
                value: 'resistance_band',
                label: 'Resistance band',
                sub: 'Neutral grip work',
                visual: 'equip_band',
              },
              {
                value: 'pullup_bar',
                label: 'Bar or straps',
                sub: 'Adjustable grip',
                visual: 'equip_rings',
              },
            ],
          },
        ],
      },
      {
        id: 'schedule',
        title: 'Schedule & duration',
        fields: [
          {
            id: 'durationMonths',
            type: 'duration',
            label: 'Programme duration',
            required: true,
          },
          {
            id: 'daysPerWeek',
            type: 'select',
            label: 'Practice days per week',
            required: true,
            layout: 'grid3',
            options: DAYS_PER_WEEK_OPTIONS.slice(0, 3),
          },
          {
            id: 'minutesPerDay',
            type: 'select',
            label: 'Time per session',
            required: true,
            layout: 'grid3',
            options: MINUTES_PER_DAY_OPTIONS.slice(0, 3),
          },
        ],
      },
      {
        id: 'intensity_target',
        title: 'Pace, target & notes',
        fields: [
          {
            id: 'difficulty',
            type: 'difficulty',
            label: 'Training intensity',
            helper: 'Keeps the same 6 upper-limb exercises while adjusting workload and rest.',
            required: true,
          },
          {
            id: 'targetPerformance',
            type: 'text',
            label: 'Your comfort goal',
            required: true,
            maxLength: 140,
            placeholder: 'e.g., comfortable grips for pressing & pulling',
            suggestions: [
              'More comfortable grip',
              'Shoulder & arm mobility',
              'Steady upper-body strength',
            ],
          },
          {
            id: 'painOrLimitations',
            type: 'text',
            label: 'Past elbow, wrist, or shoulder notes',
            helper: 'Leave blank if none.',
            required: false,
            maxLength: 240,
            placeholder: 'e.g., prefer neutral grip',
          },
        ],
      },
    ],
    summaryFields: [
      { id: 'elbowComfort', label: 'Elbow comfort' },
      { id: 'elbowSymptoms', label: 'Symptoms' },
      { id: 'trainingBackground', label: 'Activity history' },
      { id: 'clinicalEvaluation', label: 'Clinical check' },
      { id: 'equipment', label: 'Equipment' },
      { id: 'daysPerWeek', label: 'Days / week' },
      { id: 'minutesPerDay', label: 'Session length', suffix: 'min' },
      { id: 'targetPerformance', label: 'Target' },
      { id: 'painOrLimitations', label: 'Notes' },
    ],
  },

  /* ───────────────────────── 5. FLAT FEET ───────────────────────── */
  flat_feet: {
    programKey: 'flat_feet',
    goalId: 'flat_feet',
    title: 'Flat Feet Assessment',
    shortTitle: 'Flat Feet',
    disclaimer:
      'Builds foot and ankle strength, calf control, and balance. This is not a diagnosis and does not promise to change structural arch shape.',
    steps: [
      {
        id: 'foot_comfort',
        title: 'Everyday foot comfort',
        fields: [
          {
            id: 'footComfort',
            type: 'select',
            label: 'How do your feet feel standing or walking?',
            required: true,
            layout: 'grid2',
            options: [
              {
                value: 'comfortable',
                label: 'Comfortable',
                sub: 'Good on flat floors',
                visual: 'comfort_good',
              },
              {
                value: 'tires_quickly',
                label: 'Tires quickly',
                sub: 'Standing or balance',
                visual: 'comfort_foot_tire',
              },
              {
                value: 'post_walk_ache',
                label: 'Post-walk ache',
                sub: 'After longer walks',
                visual: 'comfort_foot_ache',
              },
              {
                value: 'sensitive',
                label: 'Sensitive',
                sub: 'Start gentle & seated',
                visual: 'comfort_sensitive',
              },
            ],
          },
          {
            id: 'footSymptoms',
            type: 'multiselect',
            label: 'What do you notice day to day?',
            helper: 'Select all that apply.',
            required: true,
            layout: 'list',
            options: [
              { value: 'arch_fatigue', label: 'Tired arches after standing' },
              { value: 'ankle_stiffness', label: 'Tight calves or stiff ankles' },
              { value: 'balance_difficulty', label: 'Wobbly balance on one foot' },
              { value: 'sharp_heel_or_arch', label: 'Sharp heel, arch, or ankle pain' },
              { value: 'none', label: 'No discomfort — building strength', exclusive: true },
            ],
            advisoryWhen: {
              values: ['sharp_heel_or_arch'],
              message:
                'Sharp heel, arch, or ankle pain should be assessed by a podiatrist, physiotherapist, or doctor before progressing barefoot loading.',
            },
          },
        ],
      },
      {
        id: 'load_check',
        title: 'Daily standing & check status',
        fields: [
          {
            id: 'dailyLoad',
            type: 'select',
            label: 'Typical time on your feet each day',
            required: true,
            layout: 'grid2',
            options: [
              {
                value: 'mostly_seated',
                label: 'Mostly seated',
                sub: 'Under 2 hrs standing',
                visual: 'activity_seated',
              },
              {
                value: 'moderate',
                label: 'Mixed day',
                sub: '2–5 hrs on feet',
                visual: 'activity_walk',
              },
              {
                value: 'high_standing',
                label: 'Long shifts',
                sub: '5+ hrs standing',
                visual: 'activity_standing',
              },
              {
                value: 'running_sports',
                label: 'Running & sports',
                sub: 'Higher impact',
                visual: 'activity_run',
              },
            ],
          },
          {
            id: 'clinicalEvaluation',
            type: 'select',
            label: 'Insole or clinical check status',
            required: true,
            layout: 'list',
            options: [
              { value: 'not_needed', label: 'No persistent pain at present' },
              { value: 'uses_orthotics', label: 'Use insoles or cleared by clinician' },
              { value: 'not_yet', label: 'Not yet evaluated — keep gentle' },
            ],
          },
        ],
      },
      {
        id: 'equipment',
        title: 'Support items available',
        fields: [
          {
            id: 'equipment',
            type: 'multiselect',
            label: 'What do you have available?',
            helper: 'Select all that apply.',
            required: true,
            layout: 'grid2',
            options: [
              {
                value: 'none',
                label: 'Flat floor only',
                sub: 'Barefoot basics',
                visual: 'equip_none',
                exclusive: true,
              },
              {
                value: 'towel_or_mat',
                label: 'Towel or mat',
                sub: 'Arch & grip drills',
                visual: 'equip_mat',
              },
              {
                value: 'resistance_band',
                label: 'Light band',
                sub: 'Ankle control',
                visual: 'equip_band',
              },
              {
                value: 'chair_or_bench',
                label: 'Sturdy chair',
                sub: 'Seated or balance',
                visual: 'equip_chair',
              },
            ],
          },
        ],
      },
      {
        id: 'schedule',
        title: 'Schedule & duration',
        fields: [
          {
            id: 'durationMonths',
            type: 'duration',
            label: 'Programme duration',
            required: true,
          },
          {
            id: 'daysPerWeek',
            type: 'select',
            label: 'Practice days per week',
            required: true,
            layout: 'grid2',
            options: DAYS_PER_WEEK_OPTIONS,
          },
          {
            id: 'minutesPerDay',
            type: 'select',
            label: 'Time per session',
            required: true,
            layout: 'grid3',
            options: MINUTES_PER_DAY_OPTIONS.slice(0, 3),
          },
        ],
      },
      {
        id: 'intensity_target',
        title: 'Pace, target & notes',
        fields: [
          {
            id: 'difficulty',
            type: 'difficulty',
            label: 'Training intensity',
            helper: 'Keeps the same 6 foot and ankle exercises while scaling holds and rest.',
            required: true,
          },
          {
            id: 'targetPerformance',
            type: 'text',
            label: 'Your foot function goal',
            required: true,
            maxLength: 140,
            placeholder: 'e.g., less fatigue on longer walks',
            suggestions: [
              'Less foot fatigue walking',
              'Steadier one-foot balance',
              'Stronger ankles & calves',
            ],
          },
          {
            id: 'painOrLimitations',
            type: 'text',
            label: 'Past foot or ankle injuries',
            helper: 'Leave blank if none.',
            required: false,
            maxLength: 240,
            placeholder: 'e.g., old ankle sprain',
          },
        ],
      },
    ],
    summaryFields: [
      { id: 'footComfort', label: 'Foot comfort' },
      { id: 'footSymptoms', label: 'Symptoms' },
      { id: 'dailyLoad', label: 'Daily standing' },
      { id: 'clinicalEvaluation', label: 'Clinical check' },
      { id: 'equipment', label: 'Equipment' },
      { id: 'daysPerWeek', label: 'Days / week' },
      { id: 'minutesPerDay', label: 'Session length', suffix: 'min' },
      { id: 'targetPerformance', label: 'Target' },
      { id: 'painOrLimitations', label: 'Notes' },
    ],
  },

  /* ───────────────────────── 6. FULL BODY WORKOUT ───────────────────────── */
  full_body: {
    programKey: 'full_body',
    goalId: 'lower_body',
    title: 'Full Body Workout Assessment',
    shortTitle: 'Full Body Workout',
    steps: [
      {
        id: 'baselines',
        title: 'Quick strength check',
        description: 'Enter comfortable numbers — daily workouts stay below your peak max.',
        fields: [
          {
            id: 'currentPushups',
            type: 'number',
            label: 'Max push-ups (one set)',
            helper: 'Enter 0 if starting on wall, incline, or knees.',
            required: true,
            min: 0,
            max: 150,
            placeholder: 'e.g., 10',
            unit: 'reps',
            visualRef: 'pushup_standard',
          },
          {
            id: 'currentSquats',
            type: 'number',
            label: 'Controlled squats (one set)',
            helper: 'Heels flat, pain-free depth. Enter 0 if using a chair.',
            required: true,
            min: 0,
            max: 250,
            placeholder: 'e.g., 15',
            unit: 'reps',
            visualRef: 'ref_squat',
          },
          {
            id: 'plankSeconds',
            type: 'number',
            label: 'Forearm plank hold',
            helper: 'Stop before hips sag. Enter 0 if new to planks.',
            required: true,
            min: 0,
            max: 600,
            placeholder: 'e.g., 30',
            unit: 'sec',
            visualRef: 'ref_plank',
          },
        ],
      },
      {
        id: 'experience_focus',
        title: 'Experience & main focus',
        fields: [
          {
            id: 'experience',
            type: 'select',
            label: 'Overall training experience',
            required: true,
            layout: 'grid3',
            options: EXPERIENCE_OPTIONS,
          },
          {
            id: 'trainingFocus',
            type: 'select',
            label: 'What matters most right now?',
            required: true,
            layout: 'grid2',
            options: [
              {
                value: 'balanced_strength',
                label: 'Balanced strength',
                sub: 'Push, pull & legs',
                visual: 'focus_strength',
              },
              {
                value: 'stamina',
                label: 'Stamina & pace',
                sub: 'Work capacity',
                visual: 'focus_endurance',
              },
              {
                value: 'mobility_core',
                label: 'Core & mobility',
                sub: 'Control & posture',
                visual: 'focus_mobility',
              },
              {
                value: 'joint_friendly',
                label: 'Gentle habit',
                sub: 'Low-impact routine',
                visual: 'focus_gentle',
              },
            ],
          },
        ],
      },
      {
        id: 'equipment',
        title: 'Available equipment',
        fields: [
          {
            id: 'equipment',
            type: 'multiselect',
            label: 'What can you use?',
            helper: 'Select all that apply.',
            required: true,
            layout: 'grid2',
            options: [
              {
                value: 'none',
                label: 'Bodyweight only',
                sub: 'No extra gear',
                visual: 'equip_none',
                exclusive: true,
              },
              {
                value: 'towel_or_mat',
                label: 'Exercise mat',
                sub: 'Floor & core work',
                visual: 'equip_mat',
              },
              {
                value: 'resistance_band',
                label: 'Resistance band',
                sub: 'Extra tension',
                visual: 'equip_band',
              },
              {
                value: 'chair_or_bench',
                label: 'Chair or bench',
                sub: 'Step & incline',
                visual: 'equip_chair',
              },
              {
                value: 'pullup_bar',
                label: 'Pull-up bar',
                sub: 'Vertical pulling',
                visual: 'equip_bar',
              },
            ],
          },
        ],
      },
      {
        id: 'schedule',
        title: 'Schedule & duration',
        fields: [
          {
            id: 'durationMonths',
            type: 'duration',
            label: 'Programme duration',
            required: true,
          },
          {
            id: 'daysPerWeek',
            type: 'select',
            label: 'Training days per week',
            required: true,
            layout: 'grid2',
            options: DAYS_PER_WEEK_OPTIONS,
          },
          {
            id: 'minutesPerDay',
            type: 'select',
            label: 'Time per session',
            required: true,
            layout: 'grid2',
            options: MINUTES_PER_DAY_OPTIONS,
          },
        ],
      },
      {
        id: 'intensity_target',
        title: 'Pace, target & notes',
        fields: [
          {
            id: 'difficulty',
            type: 'difficulty',
            label: 'Training intensity',
            helper: 'Adjusts sets, reps, holds, and rest without daily max-outs.',
            required: true,
          },
          {
            id: 'targetPerformance',
            type: 'text',
            label: 'Your full-body target',
            required: true,
            maxLength: 140,
            placeholder: 'e.g., consistent strength & energy each week',
            suggestions: [
              'Consistent weekly strength',
              'Better stamina & fitness',
              'Stronger core & posture',
            ],
          },
          {
            id: 'painOrLimitations',
            type: 'text',
            label: 'Injuries or movement notes',
            helper: 'Leave blank if pain-free.',
            required: false,
            maxLength: 240,
            placeholder: 'e.g., avoid deep lunges on left knee',
          },
        ],
      },
    ],
    summaryFields: [
      { id: 'currentPushups', label: 'Push-ups max', suffix: 'reps' },
      { id: 'currentSquats', label: 'Squats baseline', suffix: 'reps' },
      { id: 'plankSeconds', label: 'Plank hold', suffix: 'sec' },
      { id: 'experience', label: 'Experience' },
      { id: 'trainingFocus', label: 'Main focus' },
      { id: 'equipment', label: 'Equipment' },
      { id: 'daysPerWeek', label: 'Days / week' },
      { id: 'minutesPerDay', label: 'Session length', suffix: 'min' },
      { id: 'targetPerformance', label: 'Target' },
      { id: 'painOrLimitations', label: 'Notes' },
    ],
  },
};

export function resolveProgramKey(goalId: GoalId, isFullBody?: boolean): AssessmentProgramKey {
  if (isFullBody) return 'full_body';
  if (goalId === 'pushups') return 'pushups';
  if (goalId === 'pullups') return 'pullups';
  if (goalId === 'knee_alignment') return 'knee_support';
  if (goalId === 'carrying_angle') return 'carrying_angle';
  if (goalId === 'flat_feet') return 'flat_feet';
  return 'full_body';
}

export function findAssessmentForProgram(
  assessments: AssessmentRecord[],
  programKey: AssessmentProgramKey,
): AssessmentRecord | null {
  const flow = GOAL_ASSESSMENT_FLOWS[programKey];
  return (
    assessments.find((a) => {
      if (a.answers?.recordType === 'reassessment') return false;
      const savedKey = a.answers?.programKey;
      if (typeof savedKey === 'string') {
        return savedKey === programKey;
      }
      if (programKey === 'full_body') return false;
      return a.goalId === flow.goalId;
    }) || null
  );
}

/**
 * Backward-compatible migration helper when loading older saved assessment records
 * or drafts into the redesigned Phase 5 visual assessment flows.
 */
export function normalizeSavedAssessmentAnswers(
  programKey: AssessmentProgramKey,
  raw: Record<string, unknown> | undefined,
  fallbackExperience: ExperienceLevel = 'beginner',
): {
  answers: Record<string, string | string[]>;
  difficulty: ProgramDifficulty;
} {
  const flow = GOAL_ASSESSMENT_FLOWS[programKey];
  const src = raw && typeof raw === 'object' ? raw : {};
  const next: Record<string, string | string[]> = {};

  for (const s of flow.steps) {
    for (const f of s.fields) {
      if (f.type === 'duration' || f.type === 'difficulty') continue;
      const val = src[f.id];
      if (f.type === 'multiselect') {
        next[f.id] = Array.isArray(val) ? val.map(String) : [];
      } else if (val !== undefined && val !== null) {
        let strVal = String(val);
        // Migrate legacy Push-up formVariation values cleanly
        if (programKey === 'pushups' && f.id === 'formVariation') {
          if (strVal === 'wall_or_incline') strVal = 'incline';
          else if (strVal === 'partial_floor') strVal = 'knee';
          else if (strVal === 'controlled_floor' || strVal === 'strict_paused') {
            strVal = 'standard';
          }
        }
        next[f.id] = strVal;
      } else {
        next[f.id] = '';
      }
    }
  }

  // Infer difficulty from explicit saved value, legacy workingCapacity, or profile experience
  const rawDiff = src.difficulty;
  const legacyCap = src.workingCapacity;
  let difficulty: ProgramDifficulty;
  if (rawDiff === 'beginner' || rawDiff === 'normal' || rawDiff === 'challenging') {
    difficulty = rawDiff;
  } else if (legacyCap === 'conservative') {
    difficulty = 'beginner';
  } else if (legacyCap === 'challenging') {
    difficulty = 'challenging';
  } else if (legacyCap === 'moderate') {
    difficulty = 'normal';
  } else if (fallbackExperience === 'beginner') {
    difficulty = 'beginner';
  } else if (fallbackExperience === 'advanced') {
    difficulty = 'challenging';
  } else {
    difficulty = 'normal';
  }

  return { answers: next, difficulty };
}

export function getFieldOptionLabel(field: AssessmentFieldDef, value: string): string {
  return (
    field.options?.find((o) => o.value === value)?.label ||
    LEGACY_VALUE_LABELS[value] ||
    value
  );
}

export function validateAssessmentField(
  field: AssessmentFieldDef,
  raw: string | string[] | PlanDurationMonths | ProgramDifficulty | undefined,
): string | null {
  if (field.type === 'duration') {
    if (raw === 1 || raw === 2 || raw === 3) return null;
    return 'Select 1, 2, or 3 months.';
  }
  if (field.type === 'difficulty') {
    if (raw === 'beginner' || raw === 'normal' || raw === 'challenging') return null;
    return 'Choose Beginner, Normal, or Challenging intensity.';
  }
  if (field.type === 'number') {
    const str = String(raw ?? '').trim();
    if (field.required && str === '') {
      return 'Enter a number (use 0 if starting from zero).';
    }
    if (str === '') return null;
    if (!/^\d+$/.test(str)) {
      return 'Enter a whole number.';
    }
    const num = Number(str);
    if (!Number.isInteger(num)) {
      return 'Enter a whole number.';
    }
    if (field.min !== undefined && num < field.min) {
      return `Value must be at least ${field.min}.`;
    }
    if (field.max !== undefined && num > field.max) {
      return `Value must be ${field.max} or less.`;
    }
    return null;
  }
  if (field.type === 'multiselect') {
    const arr = Array.isArray(raw) ? raw : [];
    if (field.required && arr.length === 0) {
      return 'Select at least one option.';
    }
    return null;
  }
  if (field.type === 'select') {
    if (field.required && !String(raw ?? '').trim()) {
      return 'Please select an option.';
    }
    return null;
  }
  if (field.type === 'text') {
    const str = String(raw ?? '').trim();
    if (field.required && str.length < 2) {
      return 'Please enter a brief goal or pick a suggestion.';
    }
    if (field.maxLength !== undefined && str.length > field.maxLength) {
      return `Keep this under ${field.maxLength} characters.`;
    }
    return null;
  }
  return null;
}

export function buildAssessmentAnswersPayload(
  flow: GoalAssessmentFlow,
  rawAnswers: Record<string, string | string[]>,
  durationMonths: PlanDurationMonths,
  profileAge?: number,
  difficulty?: ProgramDifficulty,
): Record<string, string | number | boolean | string[]> {
  const payload: Record<string, string | number | boolean | string[]> = {
    programKey: flow.programKey,
    durationMonths,
  };
  if (
    difficulty === 'beginner' ||
    difficulty === 'normal' ||
    difficulty === 'challenging'
  ) {
    payload.difficulty = difficulty;
  }
  if (
    typeof profileAge === 'number' &&
    Number.isInteger(profileAge) &&
    profileAge >= 13 &&
    profileAge <= 100
  ) {
    payload.age = profileAge;
  }
  for (const step of flow.steps) {
    for (const field of step.fields) {
      if (field.type === 'duration' || field.type === 'difficulty') continue;
      const val = rawAnswers[field.id];
      if (field.type === 'number') {
        const str = String(val ?? '').trim();
        if (str !== '' && /^\d+$/.test(str)) {
          payload[field.id] = Number(str);
        }
      } else if (field.type === 'multiselect') {
        payload[field.id] = Array.isArray(val) ? val.slice(0, 12).map(String) : [];
      } else {
        const str = String(val ?? '').trim();
        if (str || field.required) {
          payload[field.id] = str.slice(0, field.maxLength || 260);
        }
      }
    }
  }
  return payload;
}
