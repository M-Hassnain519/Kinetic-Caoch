import type {
  ActiveWorkoutDraft,
  AssessmentDraft,
  AssessmentProgramKey,
  AssessmentRecord,
  CoachingNotification,
  OnboardingDraft,
  TrainingPlan,
  UserProfile,
  WorkoutLog,
} from '../types/fitness';
import { sanitizeDocId } from './syncEngine';
import type { SyncOperation } from './syncQueue';

export type StorageScope = 'guest' | `user:${string}`;

const LEGACY_KEYS = {
  profile: 'kinetic_profile_v1',
  plans: 'kinetic_plans_v1',
  workouts: 'kinetic_workouts_v1',
  assessments: 'kinetic_assessments_v1',
  notifications: 'kinetic_notifications_v1',
  draft: 'kinetic_active_workout_draft_v1',
  theme: 'kinetic_theme',
} as const;

const GUEST_MODIFIED_FLAG = 'kinetic_guest_profile_modified_v1';
const GUEST_LEGACY_MIGRATED_FLAG = 'kinetic_guest_legacy_migrated_v1';

export const DEFAULT_PROFILE: UserProfile = {
  displayName: 'Athlete',
  email: '',
  age: 26,
  experience: 'beginner',
  equipment: ['none'],
  preferredDaysPerWeek: 3,
  preferredMinutesPerDay: 25,
  language: 'English',
  units: 'metric',
  theme: 'light',
  activeGoals: ['pushups', 'core'],
  photoAssessmentConsent: false,
  updatedAt: new Date().toISOString(),
};

function keyPrefix(scope: StorageScope): string {
  if (scope === 'guest') return 'kinetic_guest';
  const uid = sanitizeDocId(scope.slice('user:'.length));
  return `kinetic_u_${uid}`;
}

function scopedKeys(scope: StorageScope) {
  const prefix = keyPrefix(scope);
  return {
    profile: `${prefix}_profile_v1`,
    plans: `${prefix}_plans_v1`,
    workouts: `${prefix}_workouts_v1`,
    assessments: `${prefix}_assessments_v1`,
    assessmentDrafts: `${prefix}_assessment_drafts_v1`,
    notifications: `${prefix}_notifications_v1`,
    draft: `${prefix}_draft_v1`,
    onboardingDraft: `${prefix}_onboarding_draft_v1`,
    onboardingDismissed: `${prefix}_onboarding_dismissed_v1`,
  };
}

function queueKey(userId: string): string {
  return `kinetic_sync_queue_v1_${sanitizeDocId(userId)}`;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (err) {
    console.warn('Local storage write failed:', err);
    return false;
  }
}

function removeKey(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore storage errors
  }
}

/**
 * One-time safe migration of pre-Phase-3 flat `kinetic_*_v1` keys into the isolated
 * `kinetic_guest_*` namespace so existing guest users never lose data on upgrade.
 */
function ensureLegacyGuestMigrated(): void {
  try {
    if (localStorage.getItem(GUEST_LEGACY_MIGRATED_FLAG) === '1') return;
    const guest = scopedKeys('guest');
    let migratedAny = false;
    const pairs: [string, string][] = [
      [LEGACY_KEYS.profile, guest.profile],
      [LEGACY_KEYS.plans, guest.plans],
      [LEGACY_KEYS.workouts, guest.workouts],
      [LEGACY_KEYS.assessments, guest.assessments],
      [LEGACY_KEYS.notifications, guest.notifications],
      [LEGACY_KEYS.draft, guest.draft],
    ];
    for (const [legacyKey, guestKey] of pairs) {
      const legacyVal = localStorage.getItem(legacyKey);
      if (legacyVal !== null && localStorage.getItem(guestKey) === null) {
        localStorage.setItem(guestKey, legacyVal);
        migratedAny = true;
      }
      if (legacyVal !== null) {
        localStorage.removeItem(legacyKey);
      }
    }
    if (migratedAny && localStorage.getItem(guest.profile) !== null) {
      localStorage.setItem(GUEST_MODIFIED_FLAG, '1');
    }
    localStorage.setItem(GUEST_LEGACY_MIGRATED_FLAG, '1');
  } catch {
    // ignore storage errors
  }
}

export const userScope = (userId: string): StorageScope => `user:${userId}`;

export const localStore = {
  getProfile(scope: StorageScope = 'guest'): UserProfile {
    if (scope === 'guest') ensureLegacyGuestMigrated();
    const keys = scopedKeys(scope);
    const saved = readJson<Partial<UserProfile> | null>(keys.profile, null);
    if (!saved) {
      let savedTheme: UserProfile['theme'] = DEFAULT_PROFILE.theme;
      try {
        const t = localStorage.getItem(LEGACY_KEYS.theme);
        if (t === 'light' || t === 'dark' || t === 'system') savedTheme = t;
      } catch {
        // ignore
      }
      return { ...DEFAULT_PROFILE, theme: savedTheme };
    }
    return { ...DEFAULT_PROFILE, ...saved };
  },

  saveProfile(profile: UserProfile, scope: StorageScope = 'guest', markGuestModified = true): boolean {
    if (scope === 'guest') ensureLegacyGuestMigrated();
    const keys = scopedKeys(scope);
    const ok = writeJson(keys.profile, profile);
    if (ok && scope === 'guest' && markGuestModified) {
      try {
        localStorage.setItem(GUEST_MODIFIED_FLAG, '1');
      } catch {
        // ignore
      }
    }
    try {
      localStorage.setItem(LEGACY_KEYS.theme, profile.theme);
    } catch {
      // ignore storage errors
    }
    return ok;
  },

  isGuestProfileModified(): boolean {
    ensureLegacyGuestMigrated();
    try {
      return localStorage.getItem(GUEST_MODIFIED_FLAG) === '1';
    } catch {
      return false;
    }
  },

  getPlans(scope: StorageScope = 'guest'): TrainingPlan[] {
    if (scope === 'guest') ensureLegacyGuestMigrated();
    return readJson<TrainingPlan[]>(scopedKeys(scope).plans, []);
  },

  savePlans(plans: TrainingPlan[], scope: StorageScope = 'guest'): boolean {
    if (scope === 'guest') ensureLegacyGuestMigrated();
    return writeJson(scopedKeys(scope).plans, plans);
  },

  getWorkouts(scope: StorageScope = 'guest'): WorkoutLog[] {
    if (scope === 'guest') ensureLegacyGuestMigrated();
    return readJson<WorkoutLog[]>(scopedKeys(scope).workouts, []);
  },

  saveWorkouts(workouts: WorkoutLog[], scope: StorageScope = 'guest'): boolean {
    if (scope === 'guest') ensureLegacyGuestMigrated();
    return writeJson(scopedKeys(scope).workouts, workouts);
  },

  getAssessments(scope: StorageScope = 'guest'): AssessmentRecord[] {
    if (scope === 'guest') ensureLegacyGuestMigrated();
    return readJson<AssessmentRecord[]>(scopedKeys(scope).assessments, []);
  },

  saveAssessments(records: AssessmentRecord[], scope: StorageScope = 'guest'): boolean {
    if (scope === 'guest') ensureLegacyGuestMigrated();
    return writeJson(scopedKeys(scope).assessments, records);
  },

  getNotifications(scope: StorageScope = 'guest'): CoachingNotification[] {
    if (scope === 'guest') ensureLegacyGuestMigrated();
    return readJson<CoachingNotification[]>(scopedKeys(scope).notifications, []);
  },

  saveNotifications(items: CoachingNotification[], scope: StorageScope = 'guest'): boolean {
    if (scope === 'guest') ensureLegacyGuestMigrated();
    return writeJson(scopedKeys(scope).notifications, items);
  },

  getWorkoutDraft(scope: StorageScope = 'guest'): ActiveWorkoutDraft | null {
    if (scope === 'guest') ensureLegacyGuestMigrated();
    return readJson<ActiveWorkoutDraft | null>(scopedKeys(scope).draft, null);
  },

  saveWorkoutDraft(draft: ActiveWorkoutDraft | null, scope: StorageScope = 'guest'): boolean {
    if (scope === 'guest') ensureLegacyGuestMigrated();
    const key = scopedKeys(scope).draft;
    if (!draft) {
      removeKey(key);
      return true;
    }
    return writeJson(key, draft);
  },

  getSyncQueue(userId: string): SyncOperation[] {
    return readJson<SyncOperation[]>(queueKey(userId), []);
  },

  saveSyncQueue(userId: string, queue: SyncOperation[]): boolean {
    if (queue.length === 0) {
      removeKey(queueKey(userId));
      return true;
    }
    return writeJson(queueKey(userId), queue);
  },

  clearSyncQueue(userId: string): void {
    removeKey(queueKey(userId));
  },

  clearAllUserData(scope: StorageScope = 'guest'): void {
    const keys = scopedKeys(scope);
    Object.values(keys).forEach(removeKey);
    if (scope === 'guest') {
      removeKey(GUEST_MODIFIED_FLAG);
    } else {
      clearSyncQueueForScope(scope);
    }
  },

  clearGuestDataAfterMigration(): void {
    const keys = scopedKeys('guest');
    Object.values(keys).forEach(removeKey);
    removeKey(GUEST_MODIFIED_FLAG);
  },

  hasGuestData(): boolean {
    ensureLegacyGuestMigrated();
    return (
      localStore.getPlans('guest').length > 0 ||
      localStore.getWorkouts('guest').length > 0 ||
      localStore.getAssessments('guest').length > 0 ||
      localStore.getNotifications('guest').length > 0 ||
      localStore.getWorkoutDraft('guest') !== null ||
      localStore.isGuestProfileModified()
    );
  },

  getOnboardingDraft(scope: StorageScope = 'guest'): OnboardingDraft | null {
    if (scope === 'guest') ensureLegacyGuestMigrated();
    return readJson<OnboardingDraft | null>(scopedKeys(scope).onboardingDraft, null);
  },

  saveOnboardingDraft(draft: OnboardingDraft | null, scope: StorageScope = 'guest'): boolean {
    if (scope === 'guest') ensureLegacyGuestMigrated();
    const key = scopedKeys(scope).onboardingDraft;
    if (!draft) {
      removeKey(key);
      return true;
    }
    return writeJson(key, draft);
  },

  isOnboardingDismissed(scope: StorageScope = 'guest'): boolean {
    if (scope === 'guest') ensureLegacyGuestMigrated();
    try {
      return localStorage.getItem(scopedKeys(scope).onboardingDismissed) === '1';
    } catch {
      return false;
    }
  },

  setOnboardingDismissed(dismissed: boolean, scope: StorageScope = 'guest'): void {
    if (scope === 'guest') ensureLegacyGuestMigrated();
    const key = scopedKeys(scope).onboardingDismissed;
    if (!dismissed) {
      removeKey(key);
      return;
    }
    try {
      localStorage.setItem(key, '1');
    } catch {
      // ignore storage errors
    }
  },

  getAssessmentDrafts(
    scope: StorageScope = 'guest',
  ): Partial<Record<AssessmentProgramKey, AssessmentDraft>> {
    if (scope === 'guest') ensureLegacyGuestMigrated();
    return readJson<Partial<Record<AssessmentProgramKey, AssessmentDraft>>>(
      scopedKeys(scope).assessmentDrafts,
      {},
    );
  },

  saveAssessmentDraft(
    draft: AssessmentDraft,
    scope: StorageScope = 'guest',
  ): Partial<Record<AssessmentProgramKey, AssessmentDraft>> {
    if (scope === 'guest') ensureLegacyGuestMigrated();
    const current = localStore.getAssessmentDrafts(scope);
    const next: Partial<Record<AssessmentProgramKey, AssessmentDraft>> = {
      ...current,
      [draft.programKey]: draft,
    };
    writeJson(scopedKeys(scope).assessmentDrafts, next);
    return next;
  },

  clearAssessmentDraft(
    programKey: AssessmentProgramKey,
    scope: StorageScope = 'guest',
  ): Partial<Record<AssessmentProgramKey, AssessmentDraft>> {
    if (scope === 'guest') ensureLegacyGuestMigrated();
    const current = localStore.getAssessmentDrafts(scope);
    const next = { ...current };
    delete next[programKey];
    const key = scopedKeys(scope).assessmentDrafts;
    if (Object.keys(next).length === 0) {
      removeKey(key);
    } else {
      writeJson(key, next);
    }
    return next;
  },

  hasLocalTrainingData(scope: StorageScope = 'guest'): boolean {
    return (
      localStore.getPlans(scope).length > 0 ||
      localStore.getWorkouts(scope).length > 0 ||
      localStore.getAssessments(scope).length > 0
    );
  },
};

function clearSyncQueueForScope(scope: StorageScope): void {
  if (scope.startsWith('user:')) {
    localStore.clearSyncQueue(scope.slice('user:'.length));
  }
}
