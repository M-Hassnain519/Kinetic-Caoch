import type { AssessmentProgramKey, ExerciseItem, GoalId } from '../types/fitness';

export const IMAGE_ASSETS = {
  hero: '/src/assets/images/hero_athletic_training_1798273537924.jpg',
  pushup: '/src/assets/images/ex_pushup_form_1798273537905.jpg',
  pullup: '/src/assets/images/ex_pullup_form_1798273538322.jpg',
  squat: '/src/assets/images/ex_squat_form_1798273540520.jpg',
  plank: '/src/assets/images/ex_core_plank_1798273539026.jpg',
  mobility: '/src/assets/images/ex_mobility_flow_1798273539582.jpg',
} as const;

/** Goal-specific standardized foundational programmes (3 distinct, non-overlapping 6-exercise pools). */
export const FUNCTIONAL_SUPPORT_GOAL_IDS: readonly GoalId[] = [
  'knee_alignment',
  'carrying_angle',
  'flat_feet',
] as const;

export const FUNCTIONAL_SUPPORT_PROGRAM_KEYS: readonly AssessmentProgramKey[] = [
  'knee_support',
  'carrying_angle',
  'flat_feet',
] as const;

export type FunctionalSupportGoalId = 'knee_alignment' | 'carrying_angle' | 'flat_feet';

export const FUNCTIONAL_SUPPORT_EXERCISE_IDS: Record<FunctionalSupportGoalId, readonly string[]> = {
  // Knock Knees repeatable weekly library: 3 warm-up & mobility + 5 main strengthening exercises
  knee_alignment: [
    'butterfly-stretch',
    'calf-ankle-mobility',
    'towel-scrunches',
    'side-lying-clamshell',
    'side-lying-hip-abduction',
    'glute-bridge',
    'wall-banded-squat',
    'lateral-step-downs',
  ],
  // Upper-limb strength, shoulder and arm function, and mobility
  carrying_angle: [
    'scapular-pushup',
    'wall-pushup',
    'doorway-towel-row',
    'carrying-angle-grip-check',
    'thoracic-open-book',
    'bird-dog',
  ],
  // Foot and ankle strength, balance, and functional support
  flat_feet: [
    'short-foot-doming',
    'toe-yoga',
    'calf-raise',
    'half-kneeling-hip-ankle',
    'standing-march',
    'glute-bridge-march',
  ],
} as const;

export const FUNCTIONAL_SUPPORT_EDUCATIONAL_NOTES: Record<FunctionalSupportGoalId, string> = {
  knee_alignment:
    'Uses the dedicated Knock Knees weekly routine targeting outer hips, glutes, core, and foot arches. This supports controlled movement and comfort — it does not diagnose medical conditions or promise structural bone changes.',
  carrying_angle:
    'Uses a dedicated Carrying Angle foundation of upper-limb strength, shoulder and arm control, and mobility exercises. Natural elbow carrying angle varies widely and cannot be altered by exercise.',
  flat_feet:
    'Uses a dedicated Flat Feet foundation of foot, ankle, and calf strength, balance, and functional support exercises. It does not diagnose pes planus or guarantee structural arch correction.',
};

export const FULL_BODY_EXERCISE_IDS: readonly string[] = [
  'wall-pushup',
  'knee-pushup',
  'incline-pushup',
  'strict-pushup',
  'wide-pushup',
  'pause-pushup',
  'inverted-row',
  'doorway-towel-row',
  'dead-hang',
  'scapular-pullup',
  'bodyweight-squat',
  'squat-pulse',
  'reverse-lunge',
  'split-squat',
  'glute-bridge',
  'glute-bridge-march',
  'single-leg-glute-bridge',
  'wall-sit',
  'calf-raise',
  'forearm-plank',
  'dead-bug',
  'bird-dog',
  'side-plank',
  'superman-hold',
  'bear-crawl-hold',
  'standing-march',
  'half-kneeling-hip-ankle',
  'thoracic-open-book',
] as const;

export const PUSHUP_APPROVED_WARMUP_IDS: readonly string[] = [
  'wrist-circles-stretch',
  'arm-circles',
  'arm-crossovers',
  'scapular-pushup',
  'incline-pushup',
  'knee-pushup',
] as const;

export const PUSHUP_APPROVED_MAIN_IDS: readonly string[] = [
  'strict-pushup',
  'diamond-pushup',
  'decline-pushup',
  'pause-pushup',
  'pike-pushup',
] as const;

export const PUSHUP_APPROVED_EXERCISE_IDS: readonly string[] = [
  ...PUSHUP_APPROVED_WARMUP_IDS,
  ...PUSHUP_APPROVED_MAIN_IDS,
] as const;

const PUSHUP_WARMUP_ID_SET = new Set<string>(PUSHUP_APPROVED_WARMUP_IDS);
const PUSHUP_MAIN_ID_SET = new Set<string>(PUSHUP_APPROVED_MAIN_IDS);

export function isPushupWarmupExercise(exerciseId: string): boolean {
  return PUSHUP_WARMUP_ID_SET.has(exerciseId);
}

export function isPushupMainExercise(exerciseId: string): boolean {
  return PUSHUP_MAIN_ID_SET.has(exerciseId);
}

/**
 * Approved Pull-up v2 adaptive exercise library (strictly 3 warm-ups + 6 main).
 * Legacy Pull-up IDs (doorway-towel-row, scapular-pullup, inverted-row,
 * band-assisted-pullup, chin-up) remain in EXERCISE_LIBRARY for legacy plans
 * and other goals (Full Body, Carrying Angle), but are excluded from new v2 Pull-up plans.
 */
export const PULLUP_APPROVED_WARMUP_IDS: readonly string[] = [
  'arm-swings',
  'shoulder-shrugs',
  'short-dead-hang',
] as const;

export const PULLUP_APPROVED_MAIN_IDS: readonly string[] = [
  'strict-pullup',
  'negative-pullup',
  'dead-hang',
  'top-hold-pullup',
  'pause-negatives',
  'explosive-pullup',
] as const;

export const PULLUP_APPROVED_EXERCISE_IDS: readonly string[] = [
  ...PULLUP_APPROVED_WARMUP_IDS,
  ...PULLUP_APPROVED_MAIN_IDS,
] as const;

export const PULLUP_ADVANCED_MAIN_IDS: readonly string[] = [
  'explosive-pullup',
] as const;

const PULLUP_WARMUP_ID_SET = new Set<string>(PULLUP_APPROVED_WARMUP_IDS);
const PULLUP_MAIN_ID_SET = new Set<string>(PULLUP_APPROVED_MAIN_IDS);

export function isPullupWarmupExercise(exerciseId: string): boolean {
  return PULLUP_WARMUP_ID_SET.has(exerciseId);
}

export function isPullupMainExercise(exerciseId: string): boolean {
  return PULLUP_MAIN_ID_SET.has(exerciseId);
}

export const EXERCISE_LIBRARY: ExerciseItem[] = [
  // =========================================================
  // PUSH-UPS WARM-UP (Approved Push-up warm-up movements)
  // =========================================================
  {
    id: 'wrist-circles-stretch',
    name: 'Wrist Circles & Stretches',
    goalIds: ['pushups'],
    primaryMuscles: ['Wrists', 'Forearms', 'Hands'],
    difficulty: 'beginner',
    equipment: 'none',
    equipmentLabel: 'Bodyweight',
    category: 'mobility',
    movementPattern: 'mobility_flow',
    recommendedRestSeconds: 20,
    prescriptionMode: 'time',
    visualKey: 'img_mobility',
    instructions: [
      'Hold both arms comfortably in front of your chest with loose fists or open palms.',
      'Draw slow, smooth circles with both wrists for half the time, then reverse direction.',
      'Finish by gently extending one palm forward and lightly stretching your fingers back.',
    ],
    techniqueCues: [
      'Move slowly through your comfortable range without forcing stiffness.',
      'Shake your hands out softly before placing them on the floor.',
    ],
    commonMistakes: [
      'Spinning the wrists rapidly without control.',
      'Pulling fingers back sharply into discomfort.',
    ],
    safetyNotes: 'Keep circles gentle and pain-free, especially on early morning sessions.',
    defaultRepsLabel: '30 sec',
    isTimeBased: true,
  },
  {
    id: 'arm-circles',
    name: 'Arm Circles',
    goalIds: ['pushups'],
    primaryMuscles: ['Shoulders', 'Upper back', 'Chest'],
    difficulty: 'beginner',
    equipment: 'none',
    equipmentLabel: 'Bodyweight',
    category: 'mobility',
    movementPattern: 'shoulder_control',
    recommendedRestSeconds: 20,
    prescriptionMode: 'time',
    visualKey: 'img_mobility',
    instructions: [
      'Stand tall with feet hip-width apart and arms lifted out to your sides at shoulder height.',
      'Draw steady small-to-medium circles forward for 15 seconds.',
      'Reverse smoothly and draw controlled circles backward for 15 seconds.',
    ],
    techniqueCues: [
      'Keep your neck relaxed and shoulders down away from your ears.',
      'Brace your core gently so your ribs do not flare.',
    ],
    commonMistakes: [
      'Shrugging the shoulders up toward the ears.',
      'Swinging wildly instead of controlling the circle.',
    ],
    safetyNotes: 'Keep circle size smaller if you feel any pinching in the front of your shoulder.',
    defaultRepsLabel: '30 sec',
    isTimeBased: true,
  },
  {
    id: 'arm-crossovers',
    name: 'Arm Crossovers / Chest Openers',
    goalIds: ['pushups'],
    primaryMuscles: ['Chest', 'Front shoulders', 'Upper back'],
    difficulty: 'beginner',
    equipment: 'none',
    equipmentLabel: 'Bodyweight',
    category: 'mobility',
    movementPattern: 'mobility_flow',
    recommendedRestSeconds: 20,
    prescriptionMode: 'time',
    visualKey: 'img_mobility',
    instructions: [
      'Stand tall and open both arms wide at chest height with palms facing forward.',
      'Sweep both arms smoothly across your chest in a light hug, alternating which arm is on top.',
      'Open back wide to gently stretch the chest and squeeze your shoulder blades together.',
    ],
    techniqueCues: [
      'Breathe in as you open wide, breathe out as your arms cross.',
      'Keep movements smooth and rhythmic rather than bouncing back.',
    ],
    commonMistakes: [
      'Throwing the arms backward with an arched lower back.',
      'Dropping elbows low instead of keeping them near chest level.',
    ],
    safetyNotes: 'Move only into a comfortable stretch across your chest and shoulders.',
    defaultRepsLabel: '30 sec',
    isTimeBased: true,
  },

  // =========================================================
  // PUSH-UPS (Shared IDs kept intact for other goals & legacy plans)
  // =========================================================
  {
    id: 'wall-pushup',
    name: 'Wall Push-up',
    goalIds: ['lower_body'],
    primaryMuscles: ['Chest', 'Shoulders', 'Triceps'],
    difficulty: 'beginner',
    equipment: 'wall',
    equipmentLabel: 'Flat wall',
    category: 'push',
    movementPattern: 'horizontal_push',
    recommendedRestSeconds: 45,
    prescriptionMode: 'reps',
    substitutions: ['incline-pushup'],
    visualKey: 'svg_incline_pushup',
    instructions: [
      'Stand facing a flat wall about an arm length away.',
      'Place both palms flat on the wall at chest height, shoulder-width apart.',
      'Keep your body straight and slowly bend your elbows to bring your chest toward the wall.',
      'Press smoothly back until your arms are straight.',
    ],
    techniqueCues: [
      'Step closer for an easier rep, or slightly farther back for more challenge.',
      'Keep your heels down and neck relaxed.',
    ],
    commonMistakes: [
      'Letting your lower back arch as your chest moves forward.',
      'Flaring elbows straight up toward your ears.',
    ],
    safetyNotes: 'Easy starting option if floor push-ups feel too heavy or bother your wrists.',
    defaultRepsLabel: '10–15 reps',
  },
  {
    id: 'incline-pushup',
    name: 'Incline Push-up',
    goalIds: ['pushups', 'lower_body'],
    primaryMuscles: ['Chest', 'Triceps', 'Front shoulders', 'Core'],
    difficulty: 'beginner',
    equipment: 'chair_or_bench',
    equipmentLabel: 'Sturdy bench or table edge',
    requiredEquipment: ['chair_or_bench'],
    category: 'push',
    movementPattern: 'horizontal_push',
    prerequisites: ['wall-pushup'],
    recommendedRestSeconds: 60,
    prescriptionMode: 'reps',
    substitutions: ['wall-pushup', 'knee-pushup'],
    visualKey: 'svg_incline_pushup',
    futureModel3dId: 'male_pushup_incline_v1',
    instructions: [
      'Place hands firmly on a sturdy bench, counter, or table edge.',
      'Walk your feet back so your body makes one straight line from head to heels.',
      'Lower your chest slowly toward the edge with elbows slightly tucked.',
      'Press back up until your arms are straight while keeping your core firm.',
    ],
    techniqueCues: [
      'A higher surface is easier; a lower surface makes each rep harder.',
      'Keep shoulders down away from your ears.',
    ],
    commonMistakes: [
      'Letting your hips dip toward the floor.',
      'Using a light chair that can slide or tip.',
    ],
    safetyNotes: 'Check that the surface is solid and cannot slip before starting your set.',
    defaultRepsLabel: '8–10 easy reps',
  },
  {
    id: 'knee-pushup',
    name: 'Knee Push-up',
    goalIds: ['pushups', 'lower_body'],
    primaryMuscles: ['Chest', 'Triceps', 'Front shoulders', 'Core'],
    difficulty: 'beginner',
    equipment: 'towel_or_mat',
    equipmentLabel: 'Floor (mat or folded towel optional)',
    category: 'push',
    movementPattern: 'horizontal_push',
    prerequisites: ['wall-pushup'],
    recommendedRestSeconds: 60,
    prescriptionMode: 'reps',
    substitutions: ['wall-pushup', 'eccentric-pushup'],
    visualKey: 'img_pushup',
    instructions: [
      'Kneel on a soft surface with hands slightly wider than your shoulders.',
      'Keep a straight line from your head through your hips to your knees.',
      'Lower your chest steadily toward the floor with elbows angled slightly back.',
      'Press firmly back to the top without bending at the waist.',
    ],
    techniqueCues: [
      'Squeeze your glutes lightly so your hips stay lined up.',
      'Fold a towel under your knees if the floor feels hard.',
    ],
    commonMistakes: [
      'Leaving hips back above your knees like a tabletop.',
      'Dropping your head down before your chest lowers.',
    ],
    safetyNotes: 'Pad your knees if needed and stop if you feel sharp wrist or shoulder pain.',
    defaultRepsLabel: '8–10 easy reps',
  },
  {
    id: 'eccentric-pushup',
    name: 'Slow Lower Push-up',
    goalIds: [],
    primaryMuscles: ['Chest', 'Triceps', 'Shoulders', 'Core'],
    difficulty: 'beginner',
    equipment: 'none',
    equipmentLabel: 'Bodyweight',
    category: 'push',
    movementPattern: 'horizontal_push',
    prerequisites: ['knee-pushup'],
    recommendedRestSeconds: 75,
    prescriptionMode: 'reps',
    substitutions: ['knee-pushup', 'wall-pushup'],
    visualKey: 'img_pushup',
    futureModel3dId: 'male_pushup_tempo_v1',
    instructions: [
      'Start in a strong high-plank position with hands under your shoulders.',
      'Lower your chest slowly over 3 to 5 seconds while keeping your body straight.',
      'Touch the floor softly, place your knees down to reset to the top, and repeat.',
    ],
    techniqueCues: [
      'Move at the same steady speed all the way down.',
      'Breathe out gently as you brace before each rep.',
    ],
    commonMistakes: [
      'Dropping quickly during the last third of the rep.',
      'Letting your hips sag before your chest reaches the floor.',
    ],
    safetyNotes: 'Keep sets short and controlled so your form stays clean on every rep.',
    defaultRepsLabel: '4–6 reps (4s lower)',
  },
  {
    id: 'scapular-pushup',
    name: 'Scapular Push-up',
    goalIds: ['pushups', 'knee_alignment', 'carrying_angle', 'flat_feet'],
    primaryMuscles: ['Upper back', 'Shoulder stabilizers', 'Core'],
    difficulty: 'beginner',
    equipment: 'none',
    equipmentLabel: 'Bodyweight',
    category: 'support',
    movementPattern: 'shoulder_control',
    recommendedRestSeconds: 45,
    prescriptionMode: 'reps',
    substitutions: ['wall-pushup'],
    visualKey: 'img_pushup',
    instructions: [
      'Hold a high plank (or kneeling plank) with straight arms.',
      'Keep your elbows straight and let your shoulder blades glide together slightly.',
      'Push the floor away so your upper back fills out and shoulder blades spread apart.',
    ],
    techniqueCues: [
      'The movement is small — keep your arms straight the whole time.',
      'Great for building smooth, steady shoulder control.',
    ],
    commonMistakes: [
      'Bending your elbows or shrugging shoulders up to your ears.',
      'Letting your lower back dip instead of moving your upper back.',
    ],
    safetyNotes: 'Keep every rep slow and smooth with no bouncing. Works well from knees or against a wall.',
    defaultRepsLabel: '8–10 reps',
  },
  {
    id: 'strict-pushup',
    name: 'Standard Push-up',
    goalIds: ['pushups', 'lower_body'],
    primaryMuscles: ['Chest', 'Front shoulders', 'Triceps', 'Core'],
    difficulty: 'intermediate',
    equipment: 'none',
    equipmentLabel: 'Bodyweight',
    category: 'push',
    movementPattern: 'horizontal_push',
    prerequisites: ['knee-pushup', 'eccentric-pushup'],
    recommendedRestSeconds: 90,
    prescriptionMode: 'reps',
    substitutions: ['knee-pushup', 'eccentric-pushup', 'incline-pushup'],
    visualKey: 'img_pushup',
    futureModel3dId: 'male_pushup_strict_v1',
    instructions: [
      'Start in a strong high plank with hands slightly wider than shoulders and fingers spread.',
      'Brace your stomach and glutes so your body makes one straight line from head to heels.',
      'Lower your chest smoothly until your elbows bend to about 90 degrees, angled slightly back.',
      'Press evenly through your hands until your arms are straight again.',
    ],
    techniqueCues: [
      'Look slightly ahead of your fingertips to keep your neck straight.',
      'Take about 2 seconds to lower before pressing up.',
    ],
    commonMistakes: [
      'Letting hips sag down or stick up too high.',
      'Flaring elbows wide straight out to the sides.',
      'Stopping halfway down instead of using a steady full range.',
    ],
    safetyNotes:
      'Stop if you feel sharp wrist or shoulder pain. Switch to knee, wall, or incline push-ups to reduce load.',
    defaultRepsLabel: '6–12 reps',
  },
  {
    id: 'wide-pushup',
    name: 'Wide-Hand Push-up',
    goalIds: ['lower_body'],
    primaryMuscles: ['Chest', 'Front shoulders', 'Core'],
    difficulty: 'intermediate',
    equipment: 'none',
    equipmentLabel: 'Bodyweight',
    category: 'push',
    movementPattern: 'horizontal_push',
    prerequisites: ['strict-pushup'],
    recommendedRestSeconds: 90,
    prescriptionMode: 'reps',
    substitutions: ['strict-pushup', 'knee-pushup'],
    visualKey: 'img_pushup',
    instructions: [
      'Set up in a high plank with hands placed about one hand-width wider than usual.',
      'Keep your body in a straight line and turn fingers slightly outward for wrist comfort.',
      'Lower your chest smoothly between your hands with control.',
      'Press steadily back up to straight arms.',
    ],
    techniqueCues: [
      'Do not go so wide that your shoulders feel pinched.',
      'Control the bottom inch without bouncing.',
    ],
    commonMistakes: [
      'Placing hands way too wide and shortening the range of motion.',
      'Letting the lower back arch on the press up.',
    ],
    safetyNotes: 'Narrow your hands back to regular width if you feel front-shoulder discomfort.',
    defaultRepsLabel: '6–10 reps',
  },
  {
    id: 'pause-pushup',
    name: 'Tempo / Pause Push-up',
    goalIds: ['pushups', 'lower_body'],
    primaryMuscles: ['Chest', 'Triceps', 'Shoulders', 'Core'],
    difficulty: 'intermediate',
    equipment: 'none',
    equipmentLabel: 'Bodyweight',
    category: 'push',
    movementPattern: 'horizontal_push',
    prerequisites: ['strict-pushup'],
    recommendedRestSeconds: 90,
    prescriptionMode: 'reps',
    substitutions: ['strict-pushup', 'eccentric-pushup'],
    visualKey: 'img_pushup',
    instructions: [
      'Start in a firm high plank just like a regular push-up.',
      'Lower smoothly until your chest hovers just above the floor.',
      'Hold steady for 2 full seconds without resting your body on the ground.',
      'Press cleanly back to the top.',
    ],
    techniqueCues: [
      'Keep breathing calmly during the bottom pause.',
      'Builds strength and clean control right where push-ups feel hardest.',
    ],
    commonMistakes: [
      'Resting your belly on the floor during the pause.',
      'Counting the pause too fast.',
    ],
    safetyNotes: 'Stop the set before your lower back dips during the pause.',
    defaultRepsLabel: '4–8 reps (2s pause)',
  },
  {
    id: 'diamond-pushup',
    name: 'Diamond / Close-Grip Push-up',
    goalIds: ['pushups'],
    primaryMuscles: ['Triceps', 'Inner chest', 'Front shoulders'],
    difficulty: 'advanced',
    equipment: 'none',
    equipmentLabel: 'Bodyweight',
    category: 'push',
    movementPattern: 'horizontal_push',
    prerequisites: ['strict-pushup', 'pause-pushup'],
    recommendedRestSeconds: 90,
    prescriptionMode: 'reps',
    substitutions: ['strict-pushup', 'knee-pushup'],
    visualKey: 'img_pushup',
    instructions: [
      'Place hands closer than shoulder width at a comfortable angle under your chest.',
      'Keep elbows close to your ribs as you lower your body straight down.',
      'Press firmly back up to straight arms.',
    ],
    techniqueCues: [
      'Widen your hands a few centimeters if a strict diamond bothers your wrists or elbows.',
      'Keep your core tight so your torso stays level.',
    ],
    commonMistakes: [
      'Forcing an uncomfortable hand angle.',
      'Letting elbows flare out wide on the way up.',
    ],
    safetyNotes:
      'Skip or widen hands if your elbows feel pinched; natural elbow angles vary between people.',
    defaultRepsLabel: '6–10 reps',
  },
  {
    id: 'pike-pushup',
    name: 'Pike Push-up',
    goalIds: ['pushups'],
    primaryMuscles: ['Shoulders', 'Triceps', 'Upper chest', 'Core'],
    difficulty: 'advanced',
    equipment: 'none',
    equipmentLabel: 'Bodyweight',
    category: 'push',
    movementPattern: 'vertical_push',
    prerequisites: ['strict-pushup'],
    recommendedRestSeconds: 90,
    prescriptionMode: 'reps',
    substitutions: ['strict-pushup', 'scapular-pushup'],
    visualKey: 'img_pushup',
    instructions: [
      'Start in a high plank, then walk your feet forward and lift your hips high into an upside-down V shape.',
      'Lower the top of your head gently down and slightly forward between your hands.',
      'Press firmly through your shoulders back up to the starting position.',
    ],
    techniqueCues: [
      'Bend your knees slightly if your hamstrings feel tight.',
      'Keep elbows pointing back rather than straight out to the sides.',
    ],
    commonMistakes: [
      'Dropping your head straight down between your palms instead of slightly forward.',
      'Moving too fast without control at the bottom.',
    ],
    safetyNotes: 'Only attempt once you can perform solid regular push-ups comfortably without shoulder strain.',
    defaultRepsLabel: '5–8 reps',
  },
  {
    id: 'decline-pushup',
    name: 'Decline Push-up',
    goalIds: ['pushups'],
    primaryMuscles: ['Upper chest', 'Shoulders', 'Triceps', 'Core'],
    difficulty: 'advanced',
    equipment: 'chair_or_bench',
    equipmentLabel: 'Sturdy bench or step',
    requiredEquipment: ['chair_or_bench'],
    category: 'push',
    movementPattern: 'horizontal_push',
    prerequisites: ['strict-pushup'],
    recommendedRestSeconds: 90,
    prescriptionMode: 'reps',
    substitutions: ['strict-pushup', 'pause-pushup'],
    visualKey: 'img_pushup',
    instructions: [
      'Place your toes on a sturdy step or bench and hands flat on the floor under your shoulders.',
      'Brace your core so your back stays flat without dipping.',
      'Lower your chest smoothly toward the floor and press evenly back up.',
    ],
    techniqueCues: [
      'Start with a low step before trying a higher bench.',
      'Keep your gaze slightly ahead of your hands.',
    ],
    commonMistakes: [
      'Allowing the lower back to sag under the extra angle.',
      'Using an unstable surface behind you.',
    ],
    safetyNotes: 'Confirm the step or bench cannot slide backward before placing your feet on it.',
    defaultRepsLabel: '6–10 reps',
  },

  // =========================================================
  // PULL-UPS (9 variations — bar, band, bench, and home towel)
  // =========================================================
  {
    id: 'doorway-towel-row',
    name: 'Towel Row (Home Prep)',
    goalIds: ['pullups', 'lower_body'],
    primaryMuscles: ['Upper back', 'Lats', 'Biceps', 'Grip'],
    difficulty: 'beginner',
    equipment: 'towel_or_mat',
    equipmentLabel: 'Strong towel wrapped on sturdy post or door',
    category: 'pull',
    movementPattern: 'horizontal_pull',
    recommendedRestSeconds: 60,
    prescriptionMode: 'reps',
    substitutions: ['scapular-pushup'],
    visualKey: 'svg_row',
    instructions: [
      'Loop a thick towel securely around a solid vertical post or firmly latched door anchor.',
      'Hold both ends with straight arms, lean slightly back, and keep your body straight.',
      'Pull your chest toward your hands by squeezing your shoulder blades together.',
      'Lower smoothly back to straight arms.',
    ],
    techniqueCues: [
      'Walk your feet slightly closer to the anchor to make it harder, or farther back for easier reps.',
      'Keep wrists neutral and shoulders relaxed down.',
    ],
    commonMistakes: [
      'Pulling only with your arms without moving your shoulder blades.',
      'Letting your hips drift backward.',
    ],
    safetyNotes: 'Always test that the anchor and towel cannot slip before leaning your weight back.',
    defaultRepsLabel: '10–15 reps',
  },
  {
    id: 'dead-hang',
    name: 'Active Dead Hang',
    goalIds: ['pullups', 'mobility', 'lower_body'],
    primaryMuscles: ['Grip & forearms', 'Upper back', 'Shoulder stabilizers'],
    difficulty: 'beginner',
    equipment: 'pullup_bar',
    equipmentLabel: 'Pull-up bar',
    requiredEquipment: ['pullup_bar'],
    category: 'pull',
    movementPattern: 'grip_hang',
    recommendedRestSeconds: 60,
    prescriptionMode: 'time',
    substitutions: ['doorway-towel-row'],
    visualKey: 'svg_dead_hang',
    instructions: [
      'Grip the bar firmly with palms facing away or facing each other.',
      'Step gently off your support so your arms are straight.',
      'Pull your shoulders slightly down away from your ears and breathe calmly.',
    ],
    techniqueCues: [
      'Use a neutral grip (palms facing in) if it feels more comfortable on your wrists or elbows.',
      'Breathe slowly instead of holding your breath.',
    ],
    commonMistakes: [
      'Dropping suddenly onto relaxed shoulders.',
      'Jumping down hard when your grip gets tired.',
    ],
    safetyNotes: 'Step down onto a solid surface instead of dropping heavily from the bar.',
    defaultRepsLabel: '20–45 sec',
    isTimeBased: true,
  },
  {
    id: 'scapular-pullup',
    name: 'Scapular Pull-up',
    goalIds: ['pullups', 'lower_body'],
    primaryMuscles: ['Lower trapezius', 'Lats', 'Upper back'],
    difficulty: 'beginner',
    equipment: 'pullup_bar',
    equipmentLabel: 'Pull-up bar',
    requiredEquipment: ['pullup_bar'],
    category: 'pull',
    movementPattern: 'shoulder_control',
    prerequisites: ['dead-hang'],
    recommendedRestSeconds: 60,
    prescriptionMode: 'reps',
    substitutions: ['doorway-towel-row'],
    visualKey: 'img_pullup',
    instructions: [
      'Hang from the bar with completely straight arms.',
      'Without bending your elbows, pull your shoulder blades down so your body lifts slightly.',
      'Pause 1 second at the top, then relax smoothly back down.',
    ],
    techniqueCues: [
      'Keep your elbows straight — only your shoulders move.',
      'Helps teach the smooth start of every strict pull-up.',
    ],
    commonMistakes: [
      'Bending the arms to lift your body higher.',
      'Swinging your legs back and forth.',
    ],
    safetyNotes: 'Move smoothly within a comfortable, pain-free shoulder range.',
    defaultRepsLabel: '6–10 reps',
  },
  {
    id: 'inverted-row',
    name: 'Bodyweight Inverted Row',
    goalIds: ['pullups', 'lower_body'],
    primaryMuscles: ['Upper back', 'Lats', 'Rear shoulders', 'Biceps'],
    difficulty: 'beginner',
    equipment: 'chair_or_bench',
    equipmentLabel: 'Low bar, rings, or sturdy row setup',
    requiredEquipment: ['chair_or_bench'],
    category: 'pull',
    movementPattern: 'horizontal_pull',
    recommendedRestSeconds: 75,
    prescriptionMode: 'reps',
    substitutions: ['doorway-towel-row'],
    visualKey: 'svg_row',
    instructions: [
      'Set up beneath a waist-high bar, rings, or sturdy support with heels on the floor.',
      'Keep your core firm so your body forms one straight line.',
      'Pull your chest smoothly up toward the bar and squeeze your shoulder blades back.',
      'Lower evenly over 2 seconds until your arms are straight.',
    ],
    techniqueCues: [
      'Bend your knees to make each rep easier; straighten legs for more challenge.',
      'Keep your wrists straight and neck relaxed.',
    ],
    commonMistakes: [
      'Letting your hips sag behind your body.',
      'Shrugging shoulders up toward your neck.',
    ],
    safetyNotes: 'Test the setup carefully before hanging your body weight from it.',
    defaultRepsLabel: '8–12 reps',
  },
  {
    id: 'band-assisted-pullup',
    name: 'Band-Assisted Pull-up',
    goalIds: ['pullups'],
    primaryMuscles: ['Lats', 'Upper back', 'Biceps', 'Core'],
    difficulty: 'beginner',
    equipment: 'resistance_band',
    equipmentLabel: 'Pull-up bar + resistance band',
    requiredEquipment: ['pullup_bar', 'resistance_band'],
    category: 'pull',
    movementPattern: 'vertical_pull',
    prerequisites: ['dead-hang', 'scapular-pullup'],
    recommendedRestSeconds: 90,
    prescriptionMode: 'reps',
    substitutions: ['negative-pullup', 'inverted-row', 'doorway-towel-row'],
    visualKey: 'img_pullup',
    instructions: [
      'Loop a sturdy resistance band tightly over the pull-up bar.',
      'Place one foot or knee securely inside the band loop while gripping the bar.',
      'Pull your chest smoothly upward until your chin clears the bar.',
      'Lower slowly to straight arms with full control.',
    ],
    techniqueCues: [
      'Use a thicker band for more help and a lighter band as you get stronger.',
      'Keep legs steady so you do not bounce off the bottom.',
    ],
    commonMistakes: [
      'Letting the band snap you up fast without back effort.',
      'Forgetting to step off the band carefully before letting go.',
    ],
    safetyNotes: 'Inspect the band for cracks or tears before every session and step out safely.',
    defaultRepsLabel: '5–8 reps',
  },
  {
    id: 'top-hold-pullup',
    name: 'Chin-Over-Bar Isometric Hold',
    goalIds: ['pullups'],
    primaryMuscles: ['Lats', 'Biceps', 'Upper back', 'Grip'],
    difficulty: 'intermediate',
    equipment: 'pullup_bar',
    equipmentLabel: 'Pull-up bar + step',
    requiredEquipment: ['pullup_bar'],
    category: 'pull',
    movementPattern: 'vertical_pull',
    prerequisites: ['dead-hang', 'scapular-pullup'],
    recommendedRestSeconds: 90,
    prescriptionMode: 'time',
    substitutions: ['dead-hang', 'inverted-row'],
    visualKey: 'img_pullup',
    instructions: [
      'Use a sturdy step to raise your chin cleanly above the bar.',
      'Hold your shoulders down and back, elbows bent, and legs quiet.',
      'Keep breathing evenly for the hold, then step down slowly.',
    ],
    techniqueCues: [
      'Think about pulling your chest toward the bar to keep tension in your back.',
      'Short clean holds beat struggling with a strained neck.',
    ],
    commonMistakes: [
      'Tilting your chin up desperately while shoulders drop.',
      'Dropping straight down off the bar when tired.',
    ],
    safetyNotes: 'Stop the hold as soon as you cannot keep your chin level without straining your neck.',
    defaultRepsLabel: '10–20 sec',
    isTimeBased: true,
  },
  {
    id: 'negative-pullup',
    name: 'Slow Negative Pull-up',
    goalIds: ['pullups'],
    primaryMuscles: ['Lats', 'Biceps', 'Upper back', 'Grip'],
    difficulty: 'intermediate',
    equipment: 'pullup_bar',
    equipmentLabel: 'Pull-up bar + step',
    requiredEquipment: ['pullup_bar'],
    category: 'pull',
    movementPattern: 'vertical_pull',
    prerequisites: ['dead-hang', 'scapular-pullup'],
    recommendedRestSeconds: 105,
    prescriptionMode: 'reps',
    substitutions: ['band-assisted-pullup', 'inverted-row', 'doorway-towel-row'],
    visualKey: 'img_pullup',
    instructions: [
      'Use a sturdy step or box to start with your chin cleanly over the bar.',
      'Lift your feet gently and hold the top for 1 second.',
      'Lower yourself smoothly over 3 to 5 even seconds all the way to straight arms.',
    ],
    techniqueCues: [
      'Keep the same slow speed through the middle and bottom part of the rep.',
      'Keep your legs still without kicking downward.',
    ],
    commonMistakes: [
      'Doing too many slow lowers in one week (causes heavy soreness).',
      'Dropping quickly during the final quarter.',
    ],
    safetyNotes: 'Keep negative sets modest (2–4 reps) and take at least 48 hours between hard pulling days.',
    defaultRepsLabel: '3–5 reps (4s lower)',
  },
  {
    id: 'chin-up',
    name: 'Underhand Chin-up',
    goalIds: ['pullups'],
    primaryMuscles: ['Biceps', 'Lats', 'Upper back', 'Forearms'],
    difficulty: 'intermediate',
    equipment: 'pullup_bar',
    equipmentLabel: 'Pull-up bar',
    requiredEquipment: ['pullup_bar'],
    category: 'pull',
    movementPattern: 'vertical_pull',
    prerequisites: ['negative-pullup'],
    recommendedRestSeconds: 105,
    prescriptionMode: 'reps',
    substitutions: ['band-assisted-pullup', 'negative-pullup', 'inverted-row'],
    visualKey: 'img_pullup',
    instructions: [
      'Grip the bar at shoulder width with palms facing toward you.',
      'Start from a steady straight-arm hang, then pull your elbows down toward your sides.',
      'Lift until your chin clears the bar smoothly without swinging.',
      'Lower all the way down to straight arms before the next rep.',
    ],
    techniqueCues: [
      'Often feels smoother for building toward wider overhand pull-ups.',
      'Keep ribs down and feet slightly forward for steady posture.',
    ],
    commonMistakes: [
      'Stopping halfway down between reps.',
      'Swinging your knees up to get momentum.',
    ],
    safetyNotes: 'Use a slightly narrower or neutral grip if your wrists or inner elbows feel strained.',
    defaultRepsLabel: '3–8 reps',
  },
  {
    id: 'strict-pullup',
    name: 'Strict Bodyweight Pull-up',
    goalIds: ['pullups'],
    primaryMuscles: ['Latissimus dorsi', 'Upper back', 'Biceps', 'Forearms'],
    difficulty: 'intermediate',
    equipment: 'pullup_bar',
    equipmentLabel: 'Pull-up bar',
    requiredEquipment: ['pullup_bar'],
    category: 'pull',
    movementPattern: 'vertical_pull',
    prerequisites: ['negative-pullup', 'chin-up'],
    recommendedRestSeconds: 120,
    prescriptionMode: 'reps',
    substitutions: ['band-assisted-pullup', 'negative-pullup', 'inverted-row'],
    visualKey: 'img_pullup',
    futureModel3dId: 'male_pullup_strict_v1',
    instructions: [
      'Grip the bar slightly wider than shoulder width with palms facing away.',
      'From a steady straight-arm hang, draw shoulder blades down, then pull elbows toward your ribs.',
      'Bring your chin cleanly over the bar without reaching your neck up.',
      'Lower smoothly all the way back to straight arms before the next rep.',
    ],
    techniqueCues: [
      'Think of pulling your chest toward the bar.',
      'Keep your body quiet with no swinging.',
    ],
    commonMistakes: [
      'Partial reps that never return to straight arms.',
      'Kicking legs upward for momentum.',
    ],
    safetyNotes: 'Build up gradually from hangs, rows, and negatives if you cannot do 3 strict reps yet.',
    defaultRepsLabel: '3–8 reps',
  },
  // Approved Pull-up v2 warm-ups (3)
  {
    id: 'arm-swings',
    name: 'Arm Swings',
    goalIds: ['pullups'],
    primaryMuscles: ['Shoulders', 'Upper back', 'Lats', 'Chest'],
    difficulty: 'beginner',
    equipment: 'none',
    equipmentLabel: 'Bodyweight',
    category: 'mobility',
    movementPattern: 'shoulder_control',
    recommendedRestSeconds: 20,
    prescriptionMode: 'time',
    visualKey: 'img_mobility',
    instructions: [
      'Stand tall with feet hip-width apart and ribs stacked gently over your hips.',
      'Swing both arms smoothly forward and overhead, then sweep back down alongside your hips.',
      'Keep your torso quiet and gradually expand the range as your shoulders warm up.',
    ],
    techniqueCues: [
      'Lead with smooth rhythm rather than throwing your arms behind your ears.',
      'Keep shoulders relaxed down and breathe evenly through every sweep.',
    ],
    commonMistakes: [
      'Arching your lower back sharply when arms reach overhead.',
      'Shrugging the shoulders up toward your neck.',
    ],
    safetyNotes: 'Use a smaller overhead arc if you feel any pinching across the front of your shoulder.',
    defaultRepsLabel: '30 sec',
    isTimeBased: true,
  },
  {
    id: 'shoulder-shrugs',
    name: 'Shoulder Shrugs',
    goalIds: ['pullups'],
    primaryMuscles: ['Upper trapezius', 'Scapular stabilizers', 'Upper back'],
    difficulty: 'beginner',
    equipment: 'none',
    equipmentLabel: 'Bodyweight',
    category: 'mobility',
    movementPattern: 'shoulder_control',
    recommendedRestSeconds: 20,
    prescriptionMode: 'reps',
    visualKey: 'img_mobility',
    instructions: [
      'Stand tall with arms hanging long and relaxed at your sides.',
      'Draw both shoulders straight up toward your ears smoothly and hold for 1 second.',
      'Lower your shoulders slowly down away from your ears to settle your upper back.',
    ],
    techniqueCues: [
      'Move straight up and straight down — avoid rolling the shoulders forcefully.',
      'Exhale as you depress your shoulder blades to prime pulling posture.',
    ],
    commonMistakes: [
      'Jutting the chin forward as the shoulders rise.',
      'Dropping the shoulders down abruptly instead of lowering smoothly.',
    ],
    safetyNotes: 'Keep range smooth and pain-free to warm the neck, traps, and shoulder girdle.',
    defaultRepsLabel: '10–12 reps',
  },
  {
    id: 'short-dead-hang',
    name: 'Short Dead Hang',
    goalIds: ['pullups'],
    primaryMuscles: ['Grip & forearms', 'Shoulder stabilizers', 'Lats'],
    difficulty: 'beginner',
    equipment: 'pullup_bar',
    equipmentLabel: 'Pull-up bar',
    requiredEquipment: ['pullup_bar'],
    category: 'pull',
    movementPattern: 'grip_hang',
    recommendedRestSeconds: 30,
    prescriptionMode: 'time',
    visualKey: 'svg_dead_hang',
    instructions: [
      'Grip the bar firmly at slightly wider than shoulder width.',
      'Step gently off your support into a light, straight-arm hang for 10 to 15 seconds.',
      'Keep your shoulders gently engaged down and stop well before grip fatigue.',
    ],
    techniqueCues: [
      'Strictly a brief warm-up hang — save heavy grip endurance for the main workout.',
      'Breathe slowly and step down smoothly when the timer finishes.',
    ],
    commonMistakes: [
      'Turning this warm-up into a maximal grip failure hold.',
      'Dropping off the bar hard onto flat feet.',
    ],
    safetyNotes: 'Keep holds submaximal (10–15 sec) and step down with control.',
    defaultRepsLabel: '10–15 sec',
    isTimeBased: true,
  },
  // Approved Pull-up v2 main additions (2)
  {
    id: 'pause-negatives',
    name: 'Pause Negatives',
    goalIds: ['pullups'],
    primaryMuscles: ['Lats', 'Biceps', 'Upper back', 'Forearms'],
    difficulty: 'intermediate',
    equipment: 'pullup_bar',
    equipmentLabel: 'Pull-up bar + step',
    requiredEquipment: ['pullup_bar'],
    category: 'pull',
    movementPattern: 'vertical_pull',
    prerequisites: ['dead-hang', 'negative-pullup'],
    recommendedRestSeconds: 120,
    prescriptionMode: 'reps',
    visualKey: 'img_pullup',
    instructions: [
      'Use a sturdy step to start with your chin cleanly over the pull-up bar.',
      'Hold steady at the top for 2 seconds with shoulders down and elbows tucked.',
      'Lower halfway (90° elbow bend), pause cleanly for 2 seconds, then lower to straight arms.',
    ],
    techniqueCues: [
      'Stay rigid and still during every pause — resist drifting straight down.',
      'End the set as soon as you cannot hold the mid-range pause with control.',
    ],
    commonMistakes: [
      'Skipping the mid-range pause and dropping rapidly through the bottom half.',
      'Performing too many pause reps and provoking heavy elbow soreness.',
    ],
    safetyNotes: 'Keep total reps low (2–4 reps per set) with generous rest and stop before form breaks.',
    defaultRepsLabel: '2–3 reps (2s pauses)',
  },
  {
    id: 'explosive-pullup',
    name: 'Fast / Explosive Pull-ups',
    goalIds: ['pullups'],
    primaryMuscles: ['Latissimus dorsi', 'Upper back', 'Biceps', 'Core'],
    difficulty: 'advanced',
    equipment: 'pullup_bar',
    equipmentLabel: 'Pull-up bar',
    requiredEquipment: ['pullup_bar'],
    category: 'pull',
    movementPattern: 'vertical_pull',
    prerequisites: ['strict-pullup', 'pause-negatives'],
    recommendedRestSeconds: 120,
    prescriptionMode: 'reps',
    visualKey: 'img_pullup',
    instructions: [
      'Start from a dead-still straight-arm hang with shoulders actively set.',
      'Pull powerfully with maximum bar speed until upper chest or collarbone approaches the bar.',
      'Lower smoothly and quietly back to straight arms before resetting for the next rep.',
    ],
    techniqueCues: [
      'Advanced users only: stop the set immediately when rep speed slows noticeably.',
      'Use strict back-and-arm drive — never swing or kip with the hips or legs.',
    ],
    commonMistakes: [
      'Grinding out slow fatigued reps instead of stopping while crisp and fast.',
      'Using momentum kicks or failing to return to straight arms.',
    ],
    safetyNotes: 'Reserved for athletes with strong strict pull-up control (8+ consecutive strict reps). Avoid if elbows or shoulders feel tender.',
    defaultRepsLabel: '2–4 crisp reps',
  },

  // =========================================================
  // LOWER BODY & BALANCE (10 variations)
  // =========================================================
  {
    id: 'bodyweight-squat',
    name: 'Controlled Bodyweight Squat',
    goalIds: ['lower_body', 'knee_alignment', 'carrying_angle', 'flat_feet'],
    primaryMuscles: ['Quads', 'Glutes', 'Inner thighs', 'Calves'],
    difficulty: 'beginner',
    equipment: 'none',
    equipmentLabel: 'Bodyweight',
    category: 'lower_body',
    movementPattern: 'squat',
    recommendedRestSeconds: 60,
    prescriptionMode: 'reps',
    substitutions: ['wall-sit'],
    visualKey: 'img_squat',
    futureModel3dId: 'male_squat_bw_v1',
    instructions: [
      'Stand with feet about shoulder-width apart and toes turned slightly outward.',
      'Keep weight balanced evenly across the front of your foot and heel.',
      'Sit your hips back and bend your knees smoothly so knees point over your middle toes.',
      'Push evenly through both feet to stand tall again.',
    ],
    techniqueCues: [
      'Reach arms forward to help balance and keep your chest upright.',
      'Only go as low as feels smooth with heels flat on the floor.',
    ],
    commonMistakes: [
      'Letting knees cave inward as you stand up.',
      'Lifting your heels off the floor.',
    ],
    safetyNotes: 'Adjust stance width and depth to what feels comfortable on your hips and knees.',
    defaultRepsLabel: '10–15 reps',
  },
  {
    id: 'squat-pulse',
    name: 'Bottom-Range Squat Pulse',
    goalIds: ['lower_body'],
    primaryMuscles: ['Quads', 'Glutes', 'Hips'],
    difficulty: 'intermediate',
    equipment: 'none',
    equipmentLabel: 'Bodyweight',
    category: 'lower_body',
    movementPattern: 'squat',
    prerequisites: ['bodyweight-squat'],
    recommendedRestSeconds: 75,
    prescriptionMode: 'reps',
    substitutions: ['bodyweight-squat', 'wall-sit'],
    visualKey: 'img_squat',
    instructions: [
      'Lower into a comfortable squat with heels flat and knees tracking over toes.',
      'Raise smoothly just a few centimeters, then lower back down slowly.',
      'Stay steady in the bottom half for the set, then stand tall to rest.',
    ],
    techniqueCues: [
      'Smooth, small pulses build control without bouncing.',
      'Keep your chest lifted and breathing steady.',
    ],
    commonMistakes: [
      'Bouncing quickly with loose knees.',
      'Letting heels lift off the ground.',
    ],
    safetyNotes: 'Use a higher squat depth if your knees feel sensitive.',
    defaultRepsLabel: '10–14 slow pulses',
  },
  {
    id: 'reverse-lunge',
    name: 'Controlled Reverse Lunge',
    goalIds: ['lower_body'],
    primaryMuscles: ['Glutes', 'Quads', 'Hamstrings', 'Balance'],
    difficulty: 'beginner',
    equipment: 'none',
    equipmentLabel: 'Bodyweight',
    category: 'lower_body',
    movementPattern: 'lunge',
    prerequisites: ['bodyweight-squat'],
    recommendedRestSeconds: 60,
    prescriptionMode: 'reps',
    substitutions: ['bodyweight-squat', 'glute-bridge'],
    visualKey: 'svg_split_squat',
    instructions: [
      'Stand tall with feet hip-width apart.',
      'Step one foot comfortably backward and lower your back knee gently toward the floor.',
      'Keep your front foot flat and knee steady over your middle toes.',
      'Press through your front foot to stand back up, then switch legs.',
    ],
    techniqueCues: [
      'Lightly touch a wall or doorframe if you want help with balance.',
      'Take a shorter step for easier knee comfort.',
    ],
    commonMistakes: [
      'Stepping straight behind the front heel like a tightrope.',
      'Letting the front knee wobble inward.',
    ],
    safetyNotes: 'Stop if you feel sharp knee pain; switch to regular squats or glute bridges.',
    defaultRepsLabel: '8–10 reps / leg',
  },
  {
    id: 'split-squat',
    name: 'Split Squat',
    goalIds: ['lower_body', 'knee_alignment'],
    primaryMuscles: ['Quads', 'Glutes', 'Hamstrings'],
    difficulty: 'intermediate',
    equipment: 'none',
    equipmentLabel: 'Bodyweight',
    category: 'lower_body',
    movementPattern: 'lunge',
    prerequisites: ['bodyweight-squat', 'reverse-lunge'],
    recommendedRestSeconds: 75,
    prescriptionMode: 'reps',
    substitutions: ['reverse-lunge', 'bodyweight-squat'],
    visualKey: 'svg_split_squat',
    instructions: [
      'Step into a long staggered stance with feet slightly apart side-to-side for balance.',
      'Lower your back knee straight down smoothly while your front knee stays steady over your toes.',
      'Pause lightly above the floor and drive up evenly through your front foot.',
    ],
    techniqueCues: [
      'Keep your whole front foot flat from heel to big toe.',
      'Think of standing on train tracks rather than a tightrope.',
    ],
    commonMistakes: [
      'Front knee drifting inward as you stand up.',
      'Stance too short so your front heel pops up.',
    ],
    safetyNotes: 'Hold onto a wall lightly while getting used to the balance.',
    defaultRepsLabel: '8–12 reps / leg',
  },
  {
    id: 'glute-bridge',
    name: 'Glute Bridge (Pause Hold)',
    goalIds: ['lower_body', 'core', 'knee_alignment', 'carrying_angle', 'flat_feet'],
    primaryMuscles: ['Glutes', 'Hamstrings', 'Lower back support'],
    difficulty: 'beginner',
    equipment: 'towel_or_mat',
    equipmentLabel: 'Floor (mat optional)',
    category: 'lower_body',
    movementPattern: 'hinge',
    recommendedRestSeconds: 60,
    prescriptionMode: 'reps',
    visualKey: 'svg_glute_bridge',
    instructions: [
      'Lie on your back with knees bent and feet flat on the floor, hip-width apart.',
      'Gently tighten your stomach, press through your whole feet, and lift your hips into a straight line.',
      'Hold for 2 seconds squeezing your glutes, then lower slowly back to the floor.',
    ],
    techniqueCues: [
      'Avoid arching your lower back hard at the top.',
      'Keep knees pointing straight forward instead of falling inward.',
    ],
    commonMistakes: [
      'Pushing only through your toes.',
      'Rushing through reps without pausing at the top.',
    ],
    safetyNotes: 'Safe, gentle foundation for hip and leg strength. Works comfortably on a carpet or towel.',
    defaultRepsLabel: '12–15 reps',
  },
  {
    id: 'glute-bridge-march',
    name: 'Glute Bridge March',
    goalIds: ['lower_body', 'core'],
    primaryMuscles: ['Glutes', 'Hamstrings', 'Deep core'],
    difficulty: 'intermediate',
    equipment: 'towel_or_mat',
    equipmentLabel: 'Floor (mat optional)',
    category: 'lower_body',
    movementPattern: 'hinge',
    prerequisites: ['glute-bridge'],
    recommendedRestSeconds: 60,
    prescriptionMode: 'reps',
    substitutions: ['glute-bridge'],
    visualKey: 'svg_glute_bridge',
    instructions: [
      'Lift into a steady glute bridge with hips level.',
      'Keeping your hips still and high, slowly lift one bent knee slightly off the floor.',
      'Set that foot back down quietly and switch sides.',
    ],
    techniqueCues: [
      'Pretend a glass of water is balancing on your hips — keep them level.',
      'Take your time on each switch.',
    ],
    commonMistakes: [
      'Letting one side of your hip drop downward.',
      'Rushing back and forth quickly.',
    ],
    safetyNotes: 'Reset your hips back down to the floor if your hamstrings start to cramp.',
    defaultRepsLabel: '8–10 reps / side',
  },
  {
    id: 'single-leg-glute-bridge',
    name: 'Single-Leg Glute Bridge',
    goalIds: ['lower_body'],
    primaryMuscles: ['Glutes', 'Hamstrings', 'Core stability'],
    difficulty: 'advanced',
    equipment: 'towel_or_mat',
    equipmentLabel: 'Floor (mat optional)',
    category: 'lower_body',
    movementPattern: 'hinge',
    prerequisites: ['glute-bridge', 'glute-bridge-march'],
    recommendedRestSeconds: 75,
    prescriptionMode: 'reps',
    substitutions: ['glute-bridge-march', 'glute-bridge'],
    visualKey: 'svg_glute_bridge',
    instructions: [
      'Lie on your back with one foot flat on the floor and the other knee tucked softly toward your chest.',
      'Press through the grounded heel and midfoot to lift your hips cleanly.',
      'Pause 1 second at the top, lower smoothly, and finish all reps before switching legs.',
    ],
    techniqueCues: [
      'Keep your ribs down and hips square to the ceiling.',
      'Build up slowly after mastering double-leg bridges.',
    ],
    commonMistakes: [
      'Twisting your hips sideways while lifting.',
      'Overarching your lower back for extra height.',
    ],
    safetyNotes: 'Return to double-leg bridges if you feel hamstring cramping or back strain.',
    defaultRepsLabel: '8–12 reps / leg',
  },
  {
    id: 'wall-sit',
    name: 'Isometric Wall Sit',
    goalIds: ['lower_body', 'knee_alignment'],
    primaryMuscles: ['Quads', 'Glutes', 'Knee support muscles'],
    difficulty: 'beginner',
    equipment: 'wall',
    equipmentLabel: 'Flat wall',
    category: 'lower_body',
    movementPattern: 'squat',
    recommendedRestSeconds: 60,
    prescriptionMode: 'time',
    substitutions: ['bodyweight-squat'],
    visualKey: 'img_squat',
    instructions: [
      'Slide your back down a smooth wall until your knees sit comfortably bent.',
      'Place ankles right underneath or slightly ahead of your knees.',
      'Keep even foot pressure and breathe calmly while holding still.',
    ],
    techniqueCues: [
      'A higher wall sit feels easier on the knees when starting out.',
      'Keep knees lined quietly over your middle toes.',
    ],
    commonMistakes: [
      'Pushing your hands down into your thighs to cheat the hold.',
      'Letting your knees cave together as you tire.',
    ],
    safetyNotes: 'Raise your hips higher if you notice any kneecap discomfort.',
    defaultRepsLabel: '30–60 sec',
    isTimeBased: true,
  },
  {
    id: 'calf-raise',
    name: 'Controlled Standing Calf Raise',
    goalIds: ['lower_body', 'knee_alignment', 'carrying_angle', 'flat_feet'],
    primaryMuscles: ['Calves', 'Ankle stabilizers', 'Foot muscles'],
    difficulty: 'beginner',
    equipment: 'wall',
    equipmentLabel: 'Flat floor (wall optional for balance)',
    category: 'lower_body',
    movementPattern: 'calf_ankle',
    recommendedRestSeconds: 45,
    prescriptionMode: 'reps',
    visualKey: 'svg_calf_raise',
    instructions: [
      'Stand near a wall for light fingertip balance if helpful.',
      'Press smoothly through the front of your feet to lift your heels high.',
      'Pause 1 second at the top, then lower slowly over 3 seconds back to the floor.',
    ],
    techniqueCues: [
      'Keep your weight centered across your big toe and middle toes instead of rolling outward.',
      'Control the lowering phase for steady ankle strength.',
    ],
    commonMistakes: [
      'Bouncing rapidly up and down.',
      'Leaning your hips backward instead of rising tall.',
    ],
    safetyNotes: 'Stay on flat ground if your calves or ankles feel tight or sensitive.',
    defaultRepsLabel: '12–15 reps',
  },
  {
    id: 'standing-march',
    name: 'Slow Standing Balance March',
    goalIds: ['lower_body', 'mobility'],
    primaryMuscles: ['Hip flexors', 'Outer hips', 'Core', 'Balance'],
    difficulty: 'beginner',
    equipment: 'none',
    equipmentLabel: 'Bodyweight',
    category: 'balance',
    movementPattern: 'hip_abduction',
    recommendedRestSeconds: 45,
    prescriptionMode: 'reps',
    visualKey: 'svg_knee_alignment',
    instructions: [
      'Stand tall with hands on your hips (or one fingertip on a wall for support).',
      'Slowly lift one knee to hip height while keeping your standing leg steady.',
      'Pause 2 seconds with calm balance, lower softly, and switch legs.',
    ],
    techniqueCues: [
      'Keep the top of your head tall and avoid leaning sideways.',
      'Press gently through your standing big toe to steady the foot.',
    ],
    commonMistakes: [
      'Swinging the leg up fast instead of lifting smoothly.',
      'Letting the standing hip pop outward.',
    ],
    safetyNotes: 'Use a wall or chair nearby anytime balance feels shaky.',
    defaultRepsLabel: '8–10 reps / side',
  },

  // =========================================================
  // CORE STRENGTH (6 variations)
  // =========================================================
  {
    id: 'forearm-plank',
    name: 'Forearm Hollow Plank',
    goalIds: ['core', 'lower_body'],
    primaryMuscles: ['Abs', 'Deep core', 'Glutes', 'Shoulders'],
    difficulty: 'beginner',
    equipment: 'towel_or_mat',
    equipmentLabel: 'Floor (mat optional)',
    category: 'core',
    movementPattern: 'core_anti_extension',
    recommendedRestSeconds: 60,
    prescriptionMode: 'time',
    substitutions: ['bird-dog', 'dead-bug'],
    visualKey: 'img_plank',
    futureModel3dId: 'male_plank_forearm_v1',
    instructions: [
      'Rest elbows directly underneath your shoulders with forearms flat.',
      'Step feet back, squeeze your glutes, and keep a straight line from head to heels.',
      'Breathe steadily while lightly bracing your stomach.',
    ],
    techniqueCues: [
      'A shorter straight plank beats a long sagging one.',
      'Stop as soon as your lower back begins to dip.',
    ],
    commonMistakes: [
      'Shrugging shoulders up toward your ears.',
      'Sticking your hips way up in the air.',
    ],
    safetyNotes: 'Drop down to your knees if your lower back feels strained.',
    defaultRepsLabel: '30–45 sec',
    isTimeBased: true,
  },
  {
    id: 'dead-bug',
    name: 'Controlled Dead Bug',
    goalIds: ['core', 'lower_body'],
    primaryMuscles: ['Deep core', 'Abs', 'Hip stabilizers'],
    difficulty: 'beginner',
    equipment: 'towel_or_mat',
    equipmentLabel: 'Floor (mat optional)',
    category: 'core',
    movementPattern: 'core_anti_extension',
    recommendedRestSeconds: 45,
    prescriptionMode: 'reps',
    visualKey: 'svg_dead_bug',
    instructions: [
      'Lie on your back with arms pointing straight up and knees bent above your hips.',
      'Exhale gently so your lower back rests softly flat against the floor.',
      'Slowly reach opposite arm and leg away while keeping your back flat.',
      'Bring them smoothly back together and switch sides.',
    ],
    techniqueCues: [
      'Only reach as far as you can keep your lower back resting gently down.',
      'Match each reach with a slow exhale.',
    ],
    commonMistakes: [
      'Moving too fast using leg swing.',
      'Letting your lower back arch off the floor.',
    ],
    safetyNotes: 'Keep the extending knee slightly bent if full extension pulls on your back.',
    defaultRepsLabel: '6–10 reps / side',
  },
  {
    id: 'bird-dog',
    name: 'Bird-Dog Reach',
    goalIds: ['core', 'lower_body', 'mobility'],
    primaryMuscles: ['Deep core', 'Lower back support', 'Glutes', 'Shoulders'],
    difficulty: 'beginner',
    equipment: 'towel_or_mat',
    equipmentLabel: 'Floor (mat optional)',
    category: 'core',
    movementPattern: 'core_anti_extension',
    recommendedRestSeconds: 45,
    prescriptionMode: 'reps',
    visualKey: 'svg_dead_bug',
    instructions: [
      'Start on hands and knees with wrists under shoulders and knees under hips.',
      'Slowly reach one arm straight forward and the opposite leg straight back.',
      'Pause 2 seconds keeping your back flat, return softly, and switch sides.',
    ],
    techniqueCues: [
      'Keep your eyes looking down at the floor to stay aligned.',
      'Aim for length instead of kicking your leg up high.',
    ],
    commonMistakes: [
      'Twisting your hips sideways while extending.',
      'Arching your lower back sharply.',
    ],
    safetyNotes: 'Fold a towel under your knees if kneeling feels uncomfortable.',
    defaultRepsLabel: '6–10 reps / side',
  },
  {
    id: 'superman-hold',
    name: 'Gentle Back Extension Hold',
    goalIds: ['core', 'lower_body'],
    primaryMuscles: ['Upper back', 'Lower back', 'Glutes'],
    difficulty: 'beginner',
    equipment: 'towel_or_mat',
    equipmentLabel: 'Floor (mat optional)',
    category: 'core',
    movementPattern: 'hinge',
    recommendedRestSeconds: 45,
    prescriptionMode: 'time',
    substitutions: ['bird-dog', 'glute-bridge'],
    visualKey: 'svg_glute_bridge',
    instructions: [
      'Lie face down with arms relaxed overhead and gaze straight down at the floor.',
      'Gently lift your chest, arms, and feet just a few centimeters off the floor.',
      'Breathe steadily for a short hold, then lower softly back down.',
    ],
    techniqueCues: [
      'Keep the lift gentle and controlled — no need to bend far back.',
      'Squeeze your glutes lightly to support your hips.',
    ],
    commonMistakes: [
      'Looking up and straining your neck.',
      'Jerking upward fast instead of lifting smoothly.',
    ],
    safetyNotes: 'Skip or lift only your upper body if your lower back feels pinched.',
    defaultRepsLabel: '15–25 sec',
    isTimeBased: true,
  },
  {
    id: 'side-plank',
    name: 'Side Plank',
    goalIds: ['core', 'lower_body'],
    primaryMuscles: ['Side core', 'Outer hips', 'Shoulder stabilizers'],
    difficulty: 'intermediate',
    equipment: 'towel_or_mat',
    equipmentLabel: 'Floor (mat optional)',
    category: 'core',
    movementPattern: 'core_lateral',
    prerequisites: ['forearm-plank'],
    recommendedRestSeconds: 60,
    prescriptionMode: 'time',
    substitutions: ['bird-dog', 'side-lying-clamshell'],
    visualKey: 'svg_side_plank',
    instructions: [
      'Lie on your side with your forearm resting directly under your shoulder.',
      'Stack your hips and lift until your body forms a straight line.',
      'Keep your chin tucked gently and breathe evenly before switching sides.',
    ],
    techniqueCues: [
      'Bend your bottom knee for a simpler, shoulder-friendly version.',
      'Press the floor firmly away through your forearm.',
    ],
    commonMistakes: [
      'Letting your top hip tip forward or backward.',
      'Letting your shoulder shrug up toward your ear.',
    ],
    safetyNotes: 'Drop your bottom knee down anytime your shoulder gets tired before your core.',
    defaultRepsLabel: '20–40 sec / side',
    isTimeBased: true,
  },
  {
    id: 'bear-crawl-hold',
    name: 'Hovering Tabletop Hold',
    goalIds: ['core', 'lower_body'],
    primaryMuscles: ['Deep core', 'Shoulders', 'Quads'],
    difficulty: 'intermediate',
    equipment: 'towel_or_mat',
    equipmentLabel: 'Floor (mat optional)',
    category: 'core',
    movementPattern: 'core_anti_extension',
    prerequisites: ['forearm-plank', 'bird-dog'],
    recommendedRestSeconds: 60,
    prescriptionMode: 'time',
    substitutions: ['bird-dog', 'forearm-plank'],
    visualKey: 'img_plank',
    instructions: [
      'Start on hands and knees with toes tucked under.',
      'Push firmly through your hands and lift your knees just 2–4 centimeters off the floor.',
      'Hold completely still with a flat back and calm breathing.',
    ],
    techniqueCues: [
      'Keep knees low — just hovering above the floor.',
      'Spread your fingers to steady your wrists.',
    ],
    commonMistakes: [
      'Lifting hips up too high.',
      'Holding your breath while bracing.',
    ],
    safetyNotes: 'Lower your knees softly if wrists or shoulders feel strained.',
    defaultRepsLabel: '20–30 sec',
    isTimeBased: true,
  },

  // =========================================================
  // FUNCTIONAL SUPPORT & MOBILITY (8 original IDs preserved!)
  // =========================================================
  {
    id: 'side-lying-clamshell',
    name: 'Side-Lying Hip Clamshell',
    goalIds: ['knee_alignment', 'carrying_angle', 'flat_feet', 'lower_body'],
    primaryMuscles: ['Outer hips', 'Glute stabilizers'],
    difficulty: 'beginner',
    equipment: 'towel_or_mat',
    equipmentLabel: 'Floor (mat optional)',
    category: 'support',
    movementPattern: 'hip_abduction',
    recommendedRestSeconds: 45,
    prescriptionMode: 'reps',
    visualKey: 'svg_clamshell',
    instructions: [
      'Lie on your side with hips and knees bent comfortably and heels touching.',
      'Keep your top hip stacked straight above the bottom hip.',
      'Lift the top knee smoothly using your outer hip, pause 2 seconds, and lower slowly.',
    ],
    techniqueCues: [
      'A smaller clean lift beats rolling your whole waist backward.',
      'Feel gentle work along the back-side of your upper hip.',
    ],
    commonMistakes: [
      'Letting your top hip roll back toward the floor.',
      'Moving fast without pausing at the top.',
    ],
    safetyNotes:
      'Builds comfortable hip muscle control — it does not structurally change bone shape.',
    defaultRepsLabel: '12–15 reps / side',
  },
  {
    id: 'spanish-tempo-hinge',
    name: 'Single-Leg Balance Knee Track',
    goalIds: ['lower_body', 'mobility'],
    primaryMuscles: ['Outer hip', 'Quads', 'Foot & ankle stabilizers'],
    difficulty: 'beginner',
    equipment: 'none',
    equipmentLabel: 'Bodyweight',
    category: 'balance',
    movementPattern: 'lunge',
    recommendedRestSeconds: 45,
    prescriptionMode: 'reps',
    visualKey: 'svg_knee_alignment',
    instructions: [
      'Stand on one foot with a soft knee and balanced weight across the whole foot.',
      'Bend the standing knee slightly while keeping your kneecap lined over your middle toes.',
      'Hold 2 seconds with level hips, then stand tall again.',
    ],
    techniqueCues: [
      'Keep your free hip level instead of dropping it sideways.',
      'Use a light fingertip touch on a wall for steady control.',
    ],
    commonMistakes: [
      'Letting the knee wobble inward.',
      'Curving your toes tightly to grab the floor.',
    ],
    safetyNotes: 'Stop if you feel sharp joint pain, catching, or swelling.',
    defaultRepsLabel: '8–10 reps / side',
  },
  {
    id: 'carrying-angle-grip-check',
    name: 'Elbow-Friendly Grip Exploration',
    goalIds: ['mobility'],
    primaryMuscles: ['Forearms', 'Biceps', 'Shoulder stabilizers'],
    difficulty: 'beginner',
    equipment: 'none',
    equipmentLabel: 'Bodyweight',
    category: 'support',
    movementPattern: 'shoulder_control',
    recommendedRestSeconds: 45,
    prescriptionMode: 'reps',
    visualKey: 'svg_carrying_angle',
    instructions: [
      'Stand tall with arms relaxed at your sides and palms facing forward to notice your natural arm angle.',
      'Slowly bend and straighten both elbows comfortably without forcing your wrists flat.',
      'Compare neutral palms-in positions with slightly angled positions to see what feels smoothest.',
    ],
    techniqueCues: [
      'Natural elbow carrying angle varies widely from person to person.',
      'Focus on comfortable, pain-free joint angles during everyday movement.',
    ],
    commonMistakes: [
      'Trying to force your elbows straight into an uncomfortable angle.',
      'Locking wrists stiffly on straight bars.',
    ],
    safetyNotes:
      'Speak with a clinician if you notice sudden changes in arm angle, numbness, tingling, or lasting elbow pain.',
    defaultRepsLabel: '8–10 slow reps',
  },
  {
    id: 'band-external-rotation',
    name: 'Supported Forearm Rotation',
    goalIds: ['mobility', 'pushups', 'pullups'],
    primaryMuscles: ['Shoulder stabilizers', 'Forearm muscles'],
    difficulty: 'beginner',
    equipment: 'resistance_band',
    equipmentLabel: 'Light resistance band',
    requiredEquipment: ['resistance_band'],
    category: 'support',
    movementPattern: 'shoulder_control',
    recommendedRestSeconds: 45,
    prescriptionMode: 'reps',
    substitutions: ['scapular-pushup'],
    visualKey: 'svg_carrying_angle',
    instructions: [
      'Hold a small folded towel between your elbow and side with your arm bent at 90 degrees.',
      'Rotate your forearm gently outward while keeping your elbow tucked.',
      'Pause 1 second and return slowly to the start.',
    ],
    techniqueCues: [
      'Keep your wrist straight and neck relaxed.',
      'Use light resistance focused on smooth control.',
    ],
    commonMistakes: [
      'Letting your elbow drift away from your ribs.',
      'Twisting your whole body to pull the band.',
    ],
    safetyNotes: 'Never push through sharp shoulder or elbow discomfort.',
    defaultRepsLabel: '12 reps / side',
  },
  {
    id: 'short-foot-doming',
    name: 'Short Foot Arch Control',
    goalIds: ['mobility'],
    primaryMuscles: ['Intrinsic foot muscles', 'Arch stabilizers'],
    difficulty: 'beginner',
    equipment: 'none',
    equipmentLabel: 'Barefoot seated or standing',
    category: 'support',
    movementPattern: 'foot_intrinsic',
    recommendedRestSeconds: 45,
    prescriptionMode: 'time',
    visualKey: 'svg_flat_feet',
    instructions: [
      'Sit barefoot with knees bent and feet flat on the floor.',
      'Without curling or lifting your toes, gently draw the ball of your big toe slightly closer to your heel.',
      'Hold that gentle lift for 5 seconds, then relax fully.',
    ],
    techniqueCues: [
      'The motion is very small — keep all toes flat and relaxed.',
      'Practice seated first before trying it standing.',
    ],
    commonMistakes: [
      'Curling your toes hard into the floor.',
      'Lifting the base of your big toe off the ground.',
    ],
    safetyNotes:
      'Supports active foot strength and endurance, but does not guarantee structural arch changes.',
    defaultRepsLabel: '8–10 holds (5s each)',
    isTimeBased: true,
  },
  {
    id: 'toe-yoga',
    name: 'Big-Toe & Lesser-Toe Separation',
    goalIds: ['mobility'],
    primaryMuscles: ['Foot muscles', 'Toe control'],
    difficulty: 'beginner',
    equipment: 'none',
    equipmentLabel: 'Barefoot',
    category: 'support',
    movementPattern: 'foot_intrinsic',
    recommendedRestSeconds: 30,
    prescriptionMode: 'reps',
    visualKey: 'svg_flat_feet',
    instructions: [
      'Place one foot flat barefoot on the floor.',
      'Lift only your big toe while the four smaller toes stay resting down.',
      'Switch by setting your big toe down and lifting the four smaller toes.',
    ],
    techniqueCues: [
      'Feels tricky at first — take slow, calm reps.',
      'Keep your ankle steady without rolling sideways.',
    ],
    commonMistakes: [
      'Rolling your whole foot outward.',
      'Holding your breath while concentrating.',
    ],
    safetyNotes: 'Pause and relax your foot if the sole cramps.',
    defaultRepsLabel: '8 cycles / foot',
  },
  {
    id: 'half-kneeling-hip-ankle',
    name: 'Half-Kneeling Hip & Ankle Flow',
    goalIds: ['mobility', 'knee_alignment', 'carrying_angle', 'flat_feet', 'lower_body'],
    primaryMuscles: ['Hip flexors', 'Ankles', 'Calves'],
    difficulty: 'beginner',
    equipment: 'towel_or_mat',
    equipmentLabel: 'Floor (towel or mat under knee)',
    category: 'mobility',
    movementPattern: 'mobility_flow',
    recommendedRestSeconds: 45,
    prescriptionMode: 'reps',
    visualKey: 'img_mobility',
    futureModel3dId: 'male_mobility_lunge_v1',
    instructions: [
      'Kneel on one padded knee with your other foot flat in front of you.',
      'Gently squeeze your back glute to feel an easy opening in the front of the hip.',
      'Glide your front knee smoothly forward over your toes while keeping your front heel flat.',
      'Return slowly and repeat while breathing calmly.',
    ],
    techniqueCues: [
      'Stay tall through your chest instead of arching your lower back.',
      'Keep the stretch gentle and comfortable, never forced.',
    ],
    commonMistakes: [
      'Letting your front heel pop off the floor.',
      'Bouncing quickly forward and back.',
    ],
    safetyNotes: 'Fold a towel under your back knee for comfort.',
    defaultRepsLabel: '8 reps / side',
  },
  {
    id: 'thoracic-open-book',
    name: 'Upper-Back Open-Book Rotation',
    goalIds: ['mobility', 'pushups', 'pullups', 'lower_body'],
    primaryMuscles: ['Upper back', 'Chest', 'Shoulders'],
    difficulty: 'beginner',
    equipment: 'towel_or_mat',
    equipmentLabel: 'Floor (mat optional)',
    category: 'mobility',
    movementPattern: 'mobility_flow',
    recommendedRestSeconds: 45,
    prescriptionMode: 'reps',
    visualKey: 'svg_thoracic',
    instructions: [
      'Lie on your side with bent knees stacked cleanly together.',
      'Reach both arms straight out in front of your chest.',
      'Lift your top hand up and across in a wide arc, turning your chest gently while knees stay together.',
      'Exhale softly for 2 seconds in the open position, then return smoothly.',
    ],
    techniqueCues: [
      'Only rotate as far as your knees stay stacked together.',
      'Move slowly through your upper back rather than pulling with your arm.',
    ],
    commonMistakes: [
      'Letting your top knee slide back off the bottom knee.',
      'Moving fast without steady breathing.',
    ],
    safetyNotes: 'Rest your head on a folded towel or small pillow for neck comfort.',
    defaultRepsLabel: '6–8 slow reps / side',
  },

  // =========================================================
  // KNOCK KNEES DEDICATED EXERCISES (6 new + Clamshells & Glute Bridge = 8 total)
  // =========================================================
  {
    id: 'butterfly-stretch',
    name: 'Butterfly Stretch',
    goalIds: ['knee_alignment'],
    primaryMuscles: ['Inner thighs', 'Hips', 'Groin mobility'],
    difficulty: 'beginner',
    equipment: 'towel_or_mat',
    equipmentLabel: 'Floor (mat optional)',
    category: 'mobility',
    movementPattern: 'mobility_flow',
    recommendedRestSeconds: 25,
    prescriptionMode: 'time',
    visualKey: 'img_mobility',
    instructions: [
      'Sit tall on the floor with your knees bent outward and the soles of your feet touching gently.',
      'Hold your ankles or shins lightly and relax your shoulders down away from your ears.',
      'Let your knees soften comfortably toward the floor and breathe calmly for 20–30 seconds.',
    ],
    techniqueCues: [
      'Keep your spine tall instead of rounding your lower back forward.',
      'Never press your knees down forcefully — relax into a gentle, pain-free stretch.',
    ],
    commonMistakes: [
      'Bouncing knees rapidly up and down.',
      'Forcing knees lower than feels comfortable in the inner knee or groin.',
    ],
    safetyNotes: 'Place rolled towels under your knees for gentle support if hips feel tight.',
    defaultRepsLabel: '20–30 seconds',
    isTimeBased: true,
  },
  {
    id: 'calf-ankle-mobility',
    name: 'Calf & Ankle Mobility',
    goalIds: ['knee_alignment'],
    primaryMuscles: ['Ankle joints', 'Calves', 'Foot stabilizers'],
    difficulty: 'beginner',
    equipment: 'wall',
    equipmentLabel: 'Flat floor or wall',
    category: 'mobility',
    movementPattern: 'calf_ankle',
    recommendedRestSeconds: 25,
    prescriptionMode: 'reps',
    visualKey: 'img_mobility',
    instructions: [
      'Stand facing a wall with one foot forward (or sit comfortably for slow ankle circles).',
      'Keeping your front heel flat on the floor, gently glide your knee toward the wall over your middle toes.',
      'Return smoothly and complete 10–15 slow reps per side (or 10–15 slow controlled ankle circles each way).',
    ],
    techniqueCues: [
      'Keep the front heel firmly glued down throughout the entire forward glide.',
      'Aim your kneecap straight over your second and third toes — do not let it cave inward.',
    ],
    commonMistakes: [
      'Letting the heel lift off the floor to reach further.',
      'Rushing through circles or letting the arch collapse inward.',
    ],
    safetyNotes: 'Use a gentle, pain-free range. Stop if you feel sharp pinching in the front of the ankle or knee.',
    defaultRepsLabel: '10–15 per side',
  },
  {
    id: 'towel-scrunches',
    name: 'Towel Scrunches',
    goalIds: ['knee_alignment'],
    primaryMuscles: ['Foot arches', 'Intrinsic foot muscles', 'Lower leg stabilizers'],
    difficulty: 'beginner',
    equipment: 'towel_or_mat',
    equipmentLabel: 'Small flat towel & chair/floor',
    category: 'support',
    movementPattern: 'foot_intrinsic',
    recommendedRestSeconds: 25,
    prescriptionMode: 'time',
    visualKey: 'svg_flat_feet',
    instructions: [
      'Sit comfortably with bare feet flat on a small towel laid smoothly on the floor.',
      'Keep your heels grounded and gently draw the towel toward you by flexing your toes and engaging the arch.',
      'Relax your foot completely between pulls and repeat steadily for 30–45 seconds.',
    ],
    techniqueCues: [
      'Keep your ankles calm and knees pointing straight ahead.',
      'Focus on smooth, steady arch work rather than cramping your toes aggressively.',
    ],
    commonMistakes: [
      'Lifting the heel off the floor while scrunching.',
      'Letting the knees fall inward toward each other.',
    ],
    safetyNotes: 'Rest your foot flat if the arch begins to cramp; shake out gently before continuing.',
    defaultRepsLabel: '30–45 seconds',
    isTimeBased: true,
  },
  {
    id: 'side-lying-hip-abduction',
    name: 'Side-Lying Hip Abduction',
    goalIds: ['knee_alignment'],
    primaryMuscles: ['Outer hips', 'Gluteus medius', 'Core'],
    difficulty: 'beginner',
    equipment: 'towel_or_mat',
    equipmentLabel: 'Floor (mat optional)',
    category: 'support',
    movementPattern: 'hip_abduction',
    recommendedRestSeconds: 45,
    prescriptionMode: 'reps',
    visualKey: 'svg_clamshell',
    instructions: [
      'Lie on your side with your bottom knee bent for balance and your top leg straight in line with your torso.',
      'Keep your hips stacked vertically and toes pointing straight forward (not tilted toward the ceiling).',
      'Slowly lift the straight top leg about 30–40 degrees with your outer hip, pause briefly, and lower with control.',
    ],
    techniqueCues: [
      'Lead slightly with your heel so your outer hip does the work instead of your front thigh.',
      'Keep your waist steady and avoid rolling backward or hiking your hip up.',
    ],
    commonMistakes: [
      'Pointing toes upward to swing the leg higher.',
      'Dropping the leg down quickly instead of lowering slowly.',
    ],
    safetyNotes: 'Rest your head comfortably on your bottom arm or a folded towel. Lower range if your hip pinches.',
    defaultRepsLabel: '12–15 per side',
  },
  {
    id: 'wall-banded-squat',
    name: 'Wall Squat / Banded Squat',
    goalIds: ['knee_alignment'],
    primaryMuscles: ['Glutes', 'Outer hips', 'Quads', 'Core'],
    difficulty: 'beginner',
    equipment: 'wall',
    equipmentLabel: 'Flat wall (light mini-band optional)',
    category: 'lower_body',
    movementPattern: 'squat',
    recommendedRestSeconds: 50,
    prescriptionMode: 'reps',
    visualKey: 'img_squat',
    instructions: [
      'Stand with your back against a smooth wall and feet hip-width apart (optional light mini-band just above knees).',
      'Brace your core lightly, keep your whole feet grounded, and slide down into a comfortable partial squat.',
      'Keep your knees gently lined over your middle toes without letting them cave inward, then press smoothly back up.',
    ],
    techniqueCues: [
      'Spread even pressure across heel, big toe, and little toe throughout every rep.',
      'Stay in a comfortable, pain-free depth — shallow controlled reps beat deep wobbly ones.',
    ],
    commonMistakes: [
      'Letting knees drift inward toward each other as you stand up.',
      'Dropping heels off the floor or pushing hands into thighs.',
    ],
    safetyNotes: 'Start with a lighter depth and no band if your knees feel sensitive. Stop for any sharp pain.',
    defaultRepsLabel: '10–12 reps',
  },
  {
    id: 'lateral-step-downs',
    name: 'Lateral Step-Downs',
    goalIds: ['knee_alignment'],
    primaryMuscles: ['Outer hips', 'Glutes', 'Quads', 'Foot arches'],
    difficulty: 'beginner',
    equipment: 'chair_or_bench',
    equipmentLabel: 'Low sturdy step (wall optional for balance)',
    category: 'lower_body',
    movementPattern: 'lunge',
    recommendedRestSeconds: 50,
    prescriptionMode: 'reps',
    visualKey: 'svg_knee_alignment',
    instructions: [
      'Stand side-on near the edge of a low sturdy step (10–15 cm) with one foot grounded flat and the other hanging free.',
      'Keep your pelvis level and slowly bend your standing knee, keeping the kneecap tracked over your middle toes.',
      'Lightly tap your free heel to the floor, then drive calmly back up through the standing foot without rushing.',
    ],
    techniqueCues: [
      'Use a fingertip touch on a wall so balance never distracts from clean knee tracking.',
      'Move slowly on the way down (about 2–3 seconds) — avoid plopping onto the lower foot.',
    ],
    commonMistakes: [
      'Standing knee collapsing inward as you lower.',
      'Dropping the free hip downward or pushing off hard with the bottom foot.',
    ],
    safetyNotes: 'Use a lower step (even a thick book or bottom stair) if you feel discomfort or unsteadiness.',
    defaultRepsLabel: '8–10 per leg',
  },
];

export function getExerciseById(id: string): ExerciseItem | undefined {
  return EXERCISE_LIBRARY.find((ex) => ex.id === id);
}

/**
 * Determine whether the user's selected equipment permits an exercise safely.
 * Floor/carpet/towel and flat walls are treated as universally available in a home setting;
 * specialty items (pullup_bar, chair_or_bench, resistance_band) require explicit selection.
 */
export function canPerformExerciseWithEquipment(
  exercise: ExerciseItem,
  selectedEquipment: string[],
): boolean {
  const required = exercise.requiredEquipment;
  if (!required || required.length === 0) return true;

  const owned = new Set(
    (selectedEquipment || []).map((item) => item.trim().toLowerCase()).filter(Boolean),
  );
  // If user chose explicit "none" with no other gear, reject all specialty-equipment exercises.
  if (owned.size === 0 || (owned.size === 1 && owned.has('none'))) {
    return false;
  }

  for (const req of required) {
    if (req === 'chair_or_bench' && exercise.id === 'inverted-row') {
      if (owned.has('chair_or_bench') || owned.has('low_bar_rings')) continue;
      return false;
    }
    if (!owned.has(req)) {
      return false;
    }
  }
  return true;
}

export function filterExercisesByEquipment(
  pool: ExerciseItem[],
  selectedEquipment: string[],
): ExerciseItem[] {
  const filtered = pool.filter((ex) => canPerformExerciseWithEquipment(ex, selectedEquipment));
  if (filtered.length > 0) return filtered;
  // Ultimate safety fallback: pure bodyweight/floor exercises from the library
  return pool.filter((ex) => !ex.requiredEquipment || ex.requiredEquipment.length === 0);
}

export function getSubstitutionForExercise(
  exercise: ExerciseItem,
  selectedEquipment: string[],
): ExerciseItem | undefined {
  for (const subId of exercise.substitutions || []) {
    const candidate = getExerciseById(subId);
    if (candidate && canPerformExerciseWithEquipment(candidate, selectedEquipment)) {
      return candidate;
    }
  }
  return undefined;
}

export function resolveFunctionalSupportGoalId(
  goalId: string,
  programKey?: string,
): FunctionalSupportGoalId | null {
  if (programKey === 'knee_support') return 'knee_alignment';
  if (programKey === 'carrying_angle') return 'carrying_angle';
  if (programKey === 'flat_feet') return 'flat_feet';
  if (goalId === 'knee_alignment' || goalId === 'carrying_angle' || goalId === 'flat_feet') {
    return goalId;
  }
  return null;
}

export function isFunctionalSupportGoal(goalId: string, programKey?: string): boolean {
  return resolveFunctionalSupportGoalId(goalId, programKey) !== null;
}

export function getFunctionalSupportExercises(
  goalId: string,
  programKey?: string,
): ExerciseItem[] {
  const resolved = resolveFunctionalSupportGoalId(goalId, programKey);
  if (!resolved) return [];
  return FUNCTIONAL_SUPPORT_EXERCISE_IDS[resolved]
    .map((id) => getExerciseById(id))
    .filter((ex): ex is ExerciseItem => Boolean(ex));
}

export function getExercisesForGoal(goalId: string): ExerciseItem[] {
  if (isFunctionalSupportGoal(goalId)) {
    return getFunctionalSupportExercises(goalId);
  }
  return EXERCISE_LIBRARY.filter((ex) =>
    ex.goalIds.includes(goalId as ExerciseItem['goalIds'][number]),
  );
}

/**
 * Resolve the exact exercise pool for a goal + programme key + selected user equipment.
 */
export function resolveAvailableExercisesForPlan(params: {
  goalId: GoalId;
  programKey?: string;
  fullBody?: boolean;
  selectedEquipment: string[];
}): ExerciseItem[] {
  let basePool: ExerciseItem[];
  if (params.fullBody || params.programKey === 'full_body') {
    basePool = FULL_BODY_EXERCISE_IDS.map((id) => getExerciseById(id)).filter(
      (ex): ex is ExerciseItem => Boolean(ex),
    );
  } else if (isFunctionalSupportGoal(params.goalId, params.programKey)) {
    // Each functional-support goal uses its own standardized 6-exercise foundation (zero specialty gear required)
    return getFunctionalSupportExercises(params.goalId, params.programKey);
  } else if (params.goalId === 'pushups') {
    basePool = PUSHUP_APPROVED_EXERCISE_IDS.map((id) => getExerciseById(id)).filter(
      (ex): ex is ExerciseItem => Boolean(ex),
    );
  } else if (params.goalId === 'pullups') {
    // New Pull-up v2 adaptive plans strictly use the 9 approved exercises (3 warm-ups + 6 main).
    // Legacy Pull-up entries stay in EXERCISE_LIBRARY for legacy plans & other goals.
    return PULLUP_APPROVED_EXERCISE_IDS.map((id) => getExerciseById(id)).filter(
      (ex): ex is ExerciseItem => Boolean(ex),
    );
  } else {
    basePool = getExercisesForGoal(params.goalId);
  }

  return filterExercisesByEquipment(basePool, params.selectedEquipment);
}
