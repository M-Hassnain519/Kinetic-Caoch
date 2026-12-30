import type {
  AssessmentRecord,
  CoachingNotification,
  GoalId,
  TrainingPlan,
  UserProfile,
  WorkoutLog,
} from '../types/fitness';
import { sanitizeAppSettings, type AppSettings } from './appSettings';

const VALID_GOAL_IDS = new Set<GoalId>([
  'pushups',
  'pullups',
  'lower_body',
  'core',
  'knee_alignment',
  'carrying_angle',
  'flat_feet',
  'mobility',
]);

export interface KineticBackupPayload {
  app: 'kinetic-coach';
  version: number;
  exportedAt: string;
  profile?: Partial<UserProfile>;
  plans: TrainingPlan[];
  workouts: WorkoutLog[];
  assessments: AssessmentRecord[];
  notifications: CoachingNotification[];
  settings?: AppSettings;
}

export interface BackupValidationSummary {
  exportedAt: string | null;
  plansCount: number;
  workoutsCount: number;
  assessmentsCount: number;
  notificationsCount: number;
  hasProfile: boolean;
  hasSettings: boolean;
}

export type BackupValidationResult =
  | {
      ok: true;
      data: KineticBackupPayload;
      summary: BackupValidationSummary;
    }
  | {
      ok: false;
      error: string;
    };

export function buildBackupPayload(input: {
  profile: UserProfile;
  plans: TrainingPlan[];
  workouts: WorkoutLog[];
  assessments: AssessmentRecord[];
  notifications: CoachingNotification[];
  settings: AppSettings;
}): KineticBackupPayload {
  return {
    app: 'kinetic-coach',
    version: 2,
    exportedAt: new Date().toISOString(),
    profile: input.profile,
    plans: input.plans,
    workouts: input.workouts,
    assessments: input.assessments,
    notifications: input.notifications,
    settings: input.settings,
  };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function isValidPlan(item: unknown): item is TrainingPlan {
  if (!isPlainObject(item)) return false;
  if (typeof item.id !== 'string' || !item.id.trim()) return false;
  if (typeof item.goalId !== 'string' || !VALID_GOAL_IDS.has(item.goalId as GoalId)) return false;
  if (typeof item.goalTitle !== 'string' || !item.goalTitle.trim()) return false;
  if (!Array.isArray(item.weeks) || item.weeks.length === 0 || item.weeks.length > 16) return false;
  if (item.durationMonths !== 1 && item.durationMonths !== 2 && item.durationMonths !== 3) return false;
  return item.weeks.every(
    (w) =>
      isPlainObject(w) &&
      typeof w.weekNumber === 'number' &&
      Array.isArray(w.days) &&
      w.days.every((d) => isPlainObject(d) && typeof d.id === 'string' && Array.isArray(d.exercises)),
  );
}

function isValidWorkout(item: unknown): item is WorkoutLog {
  if (!isPlainObject(item)) return false;
  if (typeof item.id !== 'string' || !item.id.trim()) return false;
  if (typeof item.planId !== 'string' || !item.planId.trim()) return false;
  if (typeof item.goalId !== 'string' || !VALID_GOAL_IDS.has(item.goalId as GoalId)) return false;
  if (typeof item.dayId !== 'string' || !item.dayId.trim()) return false;
  if (typeof item.dayTitle !== 'string' || !item.dayTitle.trim()) return false;
  if (!Array.isArray(item.exercises) || item.exercises.length === 0) return false;
  if (!isPlainObject(item.feedback)) return false;
  if (typeof item.createdAt !== 'string' || Number.isNaN(Date.parse(item.createdAt))) return false;
  return true;
}

function isValidAssessment(item: unknown): item is AssessmentRecord {
  if (!isPlainObject(item)) return false;
  if (typeof item.id !== 'string' || !item.id.trim()) return false;
  if (typeof item.goalId !== 'string' || !VALID_GOAL_IDS.has(item.goalId as GoalId)) return false;
  if (item.durationMonths !== 1 && item.durationMonths !== 2 && item.durationMonths !== 3) return false;
  if (!isPlainObject(item.answers)) return false;
  if (typeof item.createdAt !== 'string' || Number.isNaN(Date.parse(item.createdAt))) return false;
  return true;
}

function isValidNotification(item: unknown): item is CoachingNotification {
  if (!isPlainObject(item)) return false;
  return (
    typeof item.id === 'string' &&
    typeof item.title === 'string' &&
    typeof item.body === 'string' &&
    typeof item.read === 'boolean' &&
    typeof item.createdAt === 'string'
  );
}

function sanitizeProfilePatch(raw: unknown): Partial<UserProfile> | undefined {
  if (!isPlainObject(raw)) return undefined;
  const out: Partial<UserProfile> = {};
  if (typeof raw.displayName === 'string' && raw.displayName.trim()) {
    out.displayName = raw.displayName.trim().slice(0, 100);
  }
  if (typeof raw.age === 'number' && Number.isFinite(raw.age) && raw.age >= 13 && raw.age <= 100) {
    out.age = Math.round(raw.age);
  }
  if (typeof raw.weightKg === 'number' && Number.isFinite(raw.weightKg) && raw.weightKg >= 20 && raw.weightKg <= 350) {
    out.weightKg = Math.round(raw.weightKg * 10) / 10;
  }
  if (typeof raw.heightCm === 'number' && Number.isFinite(raw.heightCm) && raw.heightCm >= 80 && raw.heightCm <= 260) {
    out.heightCm = Math.round(raw.heightCm * 10) / 10;
  }
  if (
    raw.gender === 'female' ||
    raw.gender === 'male' ||
    raw.gender === 'non_binary' ||
    raw.gender === 'prefer_not_to_say'
  ) {
    out.gender = raw.gender;
  }
  if (raw.experience === 'beginner' || raw.experience === 'intermediate' || raw.experience === 'advanced') {
    out.experience = raw.experience;
  }
  if (Array.isArray(raw.equipment)) {
    const cleanEq = raw.equipment.filter((e): e is string => typeof e === 'string').slice(0, 12);
    if (cleanEq.length > 0) out.equipment = cleanEq;
  }
  if (raw.units === 'metric' || raw.units === 'imperial') out.units = raw.units;
  if (raw.theme === 'light' || raw.theme === 'dark' || raw.theme === 'system') out.theme = raw.theme;
  if (raw.language === 'English' || raw.language === 'English (UK)') out.language = raw.language;
  return Object.keys(out).length > 0 ? out : undefined;
}

export function validateBackupJson(rawText: string): BackupValidationResult {
  if (!rawText || rawText.trim().length === 0) {
    return { ok: false, error: 'The selected file is empty.' };
  }
  if (rawText.length > 5_000_000) {
    return { ok: false, error: 'Backup file is too large (maximum 5 MB).' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'Invalid JSON file. Choose a valid Kinetic Coach export.' };
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, error: 'Unexpected backup format. Expected a JSON object.' };
  }

  // Reject unrelated JSON objects cleanly (accepts both v1 exports without `app` tag and v2 exports)
  const hasKnownKey =
    parsed.app === 'kinetic-coach' ||
    'plans' in parsed ||
    'workouts' in parsed ||
    'assessments' in parsed ||
    'profile' in parsed;

  if (!hasKnownKey) {
    return { ok: false, error: 'This file does not look like a Kinetic Coach backup.' };
  }
  if ('app' in parsed && parsed.app !== 'kinetic-coach') {
    return { ok: false, error: 'This backup belongs to a different application.' };
  }

  const rawPlans = parsed.plans ?? [];
  const rawWorkouts = parsed.workouts ?? [];
  const rawAssessments = parsed.assessments ?? [];
  const rawNotifications = parsed.notifications ?? [];

  if (!Array.isArray(rawPlans) || !Array.isArray(rawWorkouts) || !Array.isArray(rawAssessments)) {
    return { ok: false, error: 'Backup arrays (plans, workouts, or assessments) are invalid.' };
  }

  const plans = rawPlans.filter(isValidPlan);
  const workouts = rawWorkouts.filter(isValidWorkout);
  const assessments = rawAssessments.filter(isValidAssessment);
  const notifications = Array.isArray(rawNotifications)
    ? rawNotifications.filter(isValidNotification)
    : [];

  if (rawPlans.length > 0 && plans.length === 0) {
    return { ok: false, error: 'No valid training programmes could be read from this file.' };
  }
  if (rawWorkouts.length > 0 && workouts.length === 0) {
    return { ok: false, error: 'No valid workout logs could be read from this file.' };
  }
  if (rawAssessments.length > 0 && assessments.length === 0) {
    return { ok: false, error: 'No valid assessment records could be read from this file.' };
  }

  const profile = sanitizeProfilePatch(parsed.profile);
  const settings = isPlainObject(parsed.settings) ? sanitizeAppSettings(parsed.settings) : undefined;
  const exportedAt =
    typeof parsed.exportedAt === 'string' && !Number.isNaN(Date.parse(parsed.exportedAt))
      ? parsed.exportedAt
      : null;

  if (
    plans.length === 0 &&
    workouts.length === 0 &&
    assessments.length === 0 &&
    !profile &&
    !settings
  ) {
    return { ok: false, error: 'Backup contains no restorable Kinetic Coach data.' };
  }

  return {
    ok: true,
    data: {
      app: 'kinetic-coach',
      version: typeof parsed.version === 'number' ? parsed.version : 1,
      exportedAt: exportedAt || new Date().toISOString(),
      profile,
      plans,
      workouts,
      assessments,
      notifications,
      settings,
    },
    summary: {
      exportedAt,
      plansCount: plans.length,
      workoutsCount: workouts.length,
      assessmentsCount: assessments.length,
      notificationsCount: notifications.length,
      hasProfile: Boolean(profile),
      hasSettings: Boolean(settings),
    },
  };
}
