export type GoalId =
  | 'pushups'
  | 'pullups'
  | 'lower_body'
  | 'core'
  | 'knee_alignment'
  | 'carrying_angle'
  | 'flat_feet'
  | 'mobility';

export type GoalCategory = 'strength' | 'functional';

export type ExperienceLevel = 'beginner' | 'intermediate' | 'advanced';

export type ProgramDifficulty = 'beginner' | 'normal' | 'challenging';

export type PlanDurationMonths = 1 | 2 | 3;

export type ThemePreference = 'light' | 'dark' | 'system';

export type UnitPreference = 'metric' | 'imperial';

export type AppRoute = 'home' | 'goals' | 'plans' | 'progress' | 'profile' | 'workout';

export type ExerciseCategory =
  | 'push'
  | 'pull'
  | 'lower_body'
  | 'core'
  | 'balance'
  | 'mobility'
  | 'support';

export type MovementPattern =
  | 'horizontal_push'
  | 'vertical_push'
  | 'horizontal_pull'
  | 'vertical_pull'
  | 'squat'
  | 'hinge'
  | 'lunge'
  | 'core_anti_extension'
  | 'core_lateral'
  | 'calf_ankle'
  | 'hip_abduction'
  | 'shoulder_control'
  | 'mobility_flow'
  | 'grip_hang'
  | 'foot_intrinsic';

export type PrescriptionMode = 'reps' | 'time' | 'distance';

export type VisualAssetKey =
  | 'img_pushup'
  | 'img_pullup'
  | 'img_squat'
  | 'img_plank'
  | 'img_mobility'
  | 'svg_incline_pushup'
  | 'svg_dead_hang'
  | 'svg_row'
  | 'svg_glute_bridge'
  | 'svg_split_squat'
  | 'svg_dead_bug'
  | 'svg_side_plank'
  | 'svg_knee_alignment'
  | 'svg_clamshell'
  | 'svg_carrying_angle'
  | 'svg_flat_feet'
  | 'svg_calf_raise'
  | 'svg_thoracic';

export interface ExerciseItem {
  id: string;
  name: string;
  goalIds: GoalId[];
  primaryMuscles: string[];
  difficulty: ExperienceLevel;
  equipment: 'none' | 'pullup_bar' | 'chair_or_bench' | 'resistance_band' | 'towel_or_mat' | 'wall';
  equipmentLabel: string;
  /** Optional strict equipment tags required to perform this exercise safely */
  requiredEquipment?: string[];
  category?: ExerciseCategory;
  movementPattern?: MovementPattern;
  prerequisites?: string[];
  recommendedRestSeconds?: number;
  prescriptionMode?: PrescriptionMode;
  substitutions?: string[];
  visualKey: VisualAssetKey;
  /** Reserved for future 3D rigged male character integration */
  futureModel3dId?: string;
  instructions: string[];
  techniqueCues: string[];
  commonMistakes: string[];
  safetyNotes: string;
  defaultRepsLabel: string;
  isTimeBased?: boolean;
}

export interface AssessmentQuestion {
  id: string;
  section?: 'ability' | 'target' | 'schedule' | 'history';
  label: string;
  helper?: string;
  type: 'number' | 'select' | 'multiselect' | 'text' | 'boolean';
  required?: boolean;
  min?: number;
  max?: number;
  placeholder?: string;
  options?: { value: string; label: string }[];
  defaultValue?: string | number | boolean | string[];
}

export interface GoalDefinition {
  id: GoalId;
  title: string;
  shortTitle: string;
  category: GoalCategory;
  summary: string;
  focusAreas: string[];
  visualKey: VisualAssetKey;
  isEducationalPrimary?: boolean;
  medicalLimitationNote: string;
  hasRepBenchmark?: boolean;
  benchmarkUnit?: string;
  assessmentQuestions: AssessmentQuestion[];
}

export interface PlanExercise {
  exerciseId: string;
  sets: number;
  reps: string;
  restSeconds: number;
  tempoNote: string;
}

export interface PlanDay {
  id: string;
  dayNumber: number;
  /** Exact sequential programme day (1..30, 1..60, or 1..90) */
  programDay?: number;
  /** 1 = Monday .. 7 = Sunday within the plan week */
  weekDay?: number;
  /** ISO calendar date YYYY-MM-DD */
  scheduledDate?: string;
  title: string;
  sessionType: 'strength' | 'skill' | 'mobility' | 'recovery';
  estimatedMinutes: number;
  coachingNote: string;
  exercises: PlanExercise[];
  completed?: boolean;
  completedAt?: string;
  adaptationNote?: string;
  /** User-controlled pending recommendation awaiting explicit accept/decline (syncs via plan.weeks) */
  pendingAdaptation?: AdaptationResult | null;
  /** ID of the immutable WorkoutLog that produced the current pendingAdaptation */
  pendingAdaptationSourceWorkoutId?: string;
  /** Record of an adaptation the user explicitly accepted and applied to this future session */
  appliedAdaptation?: {
    headline: string;
    adjustmentType: AdaptationResult['adjustmentType'];
    appliedAt: string;
    source: 'ai' | 'local_engine';
    sourceWorkoutId?: string;
  };
  /** Record of an adaptation the user explicitly declined (keeps original session unchanged) */
  declinedAdaptation?: {
    headline: string;
    adjustmentType: AdaptationResult['adjustmentType'];
    declinedAt: string;
    source: 'ai' | 'local_engine';
    sourceWorkoutId?: string;
  };
  /** Optional Weekly Adaptive Push-up test fields (nested inside plan.weeks — zero new top-level Firestore keys) */
  isWeeklyTest?: boolean;
  testTargetReps?: number;
  previousMaxReps?: number;
  recordedTestMaxReps?: number;
  recordedTestAt?: string;
  testSkipped?: boolean;
  testSkippedReason?: string;
  /** Bounded recent decision history keyed to immutable workout IDs for accurate status reporting */
  adaptationDecisions?: AdaptationDecisionRecord[];
}

export interface AdaptationDecisionRecord {
  sourceWorkoutId?: string;
  status: 'accepted' | 'declined';
  headline: string;
  adjustmentType: AdaptationResult['adjustmentType'];
  decidedAt: string;
  source: 'ai' | 'local_engine';
}

export interface PushupWeeklyAnalysis {
  completedWorkouts: number;
  plannedWorkouts: number;
  skippedExercises: number;
  avgRpe?: number;
  painReported: boolean;
  fatigueReported?: boolean;
  repDeltaVsPrevious?: number | null;
}

export interface PushupWeekMeta {
  version: 2;
  initialMaxReps: number;
  targetReps: number;
  minutesPerDay: number;
  previousMaxReps: number;
  achievedMaxReps?: number;
  testStatus: 'pending' | 'completed' | 'missed_continued';
  generatedAt: string;
  generatedBy: 'ai' | 'local_engine';
  adaptationSummary?: string;
  weeklyAnalysis?: PushupWeeklyAnalysis;
  equipment?: string[];
  experience?: ExperienceLevel;
  profileSnapshot?: {
    age: number;
    heightCm?: number;
    weightKg?: number;
    gender?: GenderOption;
  };
}

export interface PullupWeeklyAnalysis {
  completedWorkouts: number;
  plannedWorkouts: number;
  skippedExercises: number;
  avgRpe?: number;
  painReported: boolean;
  fatigueReported?: boolean;
  repDeltaVsPrevious?: number | null;
}

export interface PullupWeekMeta {
  version: 2;
  initialMaxReps: number;
  targetReps: number;
  minutesPerDay: number;
  previousMaxReps: number;
  achievedMaxReps?: number;
  testStatus: 'pending' | 'completed' | 'missed_continued';
  generatedAt: string;
  generatedBy: 'ai' | 'local_engine';
  adaptationSummary?: string;
  weeklyAnalysis?: PullupWeeklyAnalysis;
  equipment?: string[];
  experience?: ExperienceLevel;
  profileSnapshot?: {
    age: number;
    heightCm?: number;
    weightKg?: number;
    gender?: GenderOption;
  };
}

export interface PlanWeek {
  weekNumber: number;
  focus: string;
  progressionFocus?: string;
  recoveryGuidance?: string;
  adaptivePushup?: PushupWeekMeta;
  adaptivePullup?: PullupWeekMeta;
  days: PlanDay[];
}

export interface PlanCheckpoint {
  week: number;
  label: string;
  guidance: string;
}

export interface TrainingPlan {
  id: string;
  goalId: GoalId;
  goalTitle: string;
  planTitle: string;
  durationMonths: PlanDurationMonths;
  startDate?: string;
  targetFocus?: string;
  experienceLevel?: ExperienceLevel;
  /** Local client metadata for selected difficulty; omitted from Firestore top-level document for strict rules compatibility */
  difficulty?: ProgramDifficulty;
  daysPerWeek?: number;
  progressionStrategy?: string;
  summary: string;
  objectives: string[];
  recoveryConsiderations: string[];
  progressionCriteria: string[];
  safetyCaveat: string;
  checkpoints: PlanCheckpoint[];
  weeks: PlanWeek[];
  source: 'ai' | 'local_engine';
  status: 'active' | 'completed' | 'paused';
  createdAt: string;
  updatedAt: string;
}

export type AssessmentProgramKey =
  | 'pushups'
  | 'pullups'
  | 'knee_support'
  | 'carrying_angle'
  | 'flat_feet'
  | 'full_body';

export interface AssessmentDraft {
  programKey: AssessmentProgramKey;
  stepIndex: number;
  durationMonths: PlanDurationMonths;
  difficulty?: ProgramDifficulty;
  answers: Record<string, string | string[]>;
  updatedAt: string;
}

export interface AssessmentRecord {
  id: string;
  goalId: GoalId;
  durationMonths: PlanDurationMonths;
  answers: Record<string, string | number | boolean | string[]>;
  createdAt: string;
}

export type ExerciseMetricType = 'reps' | 'time' | 'distance' | 'unknown';

export interface LoggedSet {
  setNumber: number;
  targetReps: string;
  actualReps: string;
  actualValue?: number;
  unit?: string;
  completed: boolean;
}

export type ExerciseCompletionStatus = 'completed' | 'partial' | 'skipped' | 'unstarted';

export interface LoggedExercise {
  exerciseId: string;
  name: string;
  targetSets: number;
  targetReps: string;
  prescribedSets?: number;
  prescribedReps?: string;
  prescribedRestSeconds?: number;
  completedSetsCount?: number;
  status?: ExerciseCompletionStatus;
  metricType?: ExerciseMetricType;
  unit?: string;
  isRangeTarget?: boolean;
  skipped?: boolean;
  sets: LoggedSet[];
}

export type TechniqueQuality = 'strict' | 'mostly_good' | 'fatigued_form' | 'struggled';
export type RecoveryState = 'fresh' | 'normal' | 'sore' | 'fatigued';
export type WorkoutCompletionStatus = 'completed' | 'partial' | 'modified';

export interface PostWorkoutFeedback {
  completedAsPlanned: boolean;
  difficultyRpe: number;
  techniqueQuality: TechniqueQuality;
  recoveryState: RecoveryState;
  painReported: boolean;
  painNotes: string;
  /** Optional Phase 4 metadata (total feedback keys stay <= 10 for firestore.rules) */
  completionStatus?: WorkoutCompletionStatus;
  programDay?: number;
  recordSource?: 'local' | 'cloud';
  completedAt?: string;
}

export type AdaptationDecisionStatus = 'pending' | 'accepted' | 'declined';

export interface AdaptationResult {
  headline: string;
  explanation: string;
  adjustmentType: 'progress' | 'maintain' | 'deload' | 'modify_for_recovery' | 'safety_pause';
  nextSessionGuidance: string;
  recommendedChanges: {
    exerciseId: string;
    newSets: number;
    newReps: string;
    newRestSeconds: number;
    reason: string;
  }[];
  seekProfessionalAdvice: boolean;
  source: 'ai' | 'local_engine';
  /** Optional Phase 4 decision tracking (total adaptation keys stay <= 10 for firestore.rules) */
  status?: AdaptationDecisionStatus;
  targetDayId?: string;
  decidedAt?: string;
}

export interface ExercisePerformanceComparison {
  exerciseId: string;
  name: string;
  metricType: Exclude<ExerciseMetricType, 'unknown'>;
  unit: string;
  previousValue: number;
  previousDate: string;
  latestValue: number;
  latestDate: string;
  delta: number;
  personalBest: number;
  isPersonalBest: boolean;
}

export interface GoalConsistencySummary {
  totalLogged: number;
  fullCompletedCount: number;
  partialCount: number;
  modifiedPainCount: number;
  skippedExerciseTotal: number;
  last14DaysLogged: number;
  last28DaysLogged: number;
  plannedSessionsCompleted: number;
  plannedSessionsTotal: number;
  plannedSessionsElapsed: number;
  estimatedMissedSessions: number;
}

export interface AdaptationHistoryContext {
  previousWorkoutsCount: number;
  recentSessions: {
    date: string;
    dayTitle: string;
    status: WorkoutCompletionStatus;
    difficultyRpe: number;
    techniqueQuality: TechniqueQuality;
    recoveryState: RecoveryState;
    painReported: boolean;
    completedSets: number;
    totalSets: number;
    skippedCount: number;
    highlights: string[];
  }[];
  personalBests: {
    name: string;
    metricType: Exclude<ExerciseMetricType, 'unknown'>;
    value: number;
    unit: string;
  }[];
  reassessments: {
    date: string;
    summary: string;
  }[];
  consistency: {
    last14DaysLogged: number;
    last28DaysLogged: number;
    partialSessionsRecent: number;
    missedSessionsEstimated: number;
  };
}

export interface WorkoutLog {
  id: string;
  goalId: GoalId;
  planId: string;
  weekNumber: number;
  dayId: string;
  dayTitle: string;
  durationSeconds: number;
  exercises: LoggedExercise[];
  feedback: PostWorkoutFeedback;
  adaptation?: AdaptationResult;
  bestNumericRep?: number;
  createdAt: string;
}

export interface CoachingNotification {
  id: string;
  goalId?: GoalId;
  title: string;
  body: string;
  kind: 'adaptation' | 'checkpoint' | 'safety' | 'system';
  read: boolean;
  createdAt: string;
}

export type GenderOption = 'female' | 'male' | 'non_binary' | 'prefer_not_to_say';

export interface UserProfile {
  displayName: string;
  email: string;
  age: number;
  weightKg?: number;
  heightCm?: number;
  gender?: GenderOption;
  onboardingCompleted?: boolean;
  experience: ExperienceLevel;
  equipment: string[];
  preferredDaysPerWeek: number;
  preferredMinutesPerDay: number;
  language: string;
  units: UnitPreference;
  theme: ThemePreference;
  activeGoals: GoalId[];
  photoAssessmentConsent: boolean;
  updatedAt: string;
}

export type OnboardingStep =
  | 'welcome'
  | 'account'
  | 'name_age'
  | 'weight'
  | 'height'
  | 'gender';

export interface OnboardingDraft {
  step: OnboardingStep;
  accountChosen: boolean;
  displayName: string;
  age: string;
  weight: string;
  heightCm: string;
  heightFt: string;
  heightIn: string;
  gender: GenderOption | '';
  units: UnitPreference;
}

export interface ActiveWorkoutDraft {
  planId: string;
  goalId: GoalId;
  weekNumber: number;
  dayId: string;
  dayTitle: string;
  startedAt: number;
  elapsedSeconds: number;
  currentExerciseIndex: number;
  exercises: LoggedExercise[];
  paused: boolean;
  /** Unique ID per workout attempt so double-taps/retries never create duplicate logs */
  attemptId?: string;
  /** Epoch ms when an active rest countdown ends */
  restEndAt?: number | null;
  /** Remaining rest seconds frozen while the workout is paused */
  restRemainingPaused?: number;
  /** Short cue describing the active rest interval */
  restLabel?: string;
  /** Sequential programme day (1..28/56/84) */
  programDay?: number;
  /** Current player phase so ready/active/check-in screen survives refresh cleanly */
  phase?: 'ready' | 'active' | 'feedback';
  /** Whether the user explicitly started the workout (prevents timer auto-start on ready screen) */
  started?: boolean;
  /** Epoch ms when the current running timer segment began (null when paused or ready) */
  runStartedAt?: number | null;
  /** Whether a rest interval just finished and the next set/exercise banner should remain visible */
  restCompleted?: boolean;
  /** Message shown when rest completes */
  restCompletedMessage?: string;
}
