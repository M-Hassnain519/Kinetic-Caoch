import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { auth, googleProvider, testFirestoreConnection } from '../lib/firebase';
import { firestoreService } from '../lib/firestoreService';
import { DEFAULT_PROFILE, localStore, userScope, type StorageScope } from '../lib/localStore';
import {
  deduplicateAssessments,
  deduplicatePlans,
  deduplicateWorkouts,
  mergeGuestIntoCloud,
  mergePlanProgressSafely,
  sanitizeDocId,
} from '../lib/syncEngine';
import {
  canLaunchPlanDay,
  isDuplicateWorkoutLog,
  isWorkoutLogFullCompletion,
  type LaunchPermissionResult,
} from '../lib/progressionRules';
import { isWeeklyAdaptivePushupPlan, PUSHUP_TOTAL_WEEKS } from '../lib/pushupWeekly';
import { isWeeklyAdaptivePullupPlan, PULLUP_TOTAL_WEEKS } from '../lib/pullupWeekly';
import {
  findCompletedPushupSessionLog,
  getPushupOnlyPlanIds,
  getPushupPartialLogId,
  getPushupStableLogId,
  isDraftForCompletedPushupDay,
  isPushupDayCompleted,
  isPushupOnlyPlan,
  reconcilePushupPlanCompletion,
} from '../lib/pushupSession';
import {
  findCompletedPullupSessionLog,
  getPullupOnlyPlanIds,
  getPullupPartialLogId,
  getPullupStableLogId,
  isDraftForCompletedPullupDay,
  isPullupDayCompleted,
  isPullupOnlyPlan,
  reconcilePullupPlanCompletion,
} from '../lib/pullupSession';
import {
  enqueueSyncOp,
  flushSyncQueue,
  type NewSyncOpInput,
  type SyncOperation,
} from '../lib/syncQueue';
import { fetchServerHealth, type ServerHealth } from '../lib/api';
import { useThemeSync } from '../hooks/useTheme';
import {
  getNotificationPermissionState,
  getTodayDateString,
  isReminderDueNow,
  loadAppSettings,
  saveAppSettings,
} from '../lib/appSettings';
import type { KineticBackupPayload } from '../lib/backup';
import type {
  ActiveWorkoutDraft,
  AdaptationResult,
  AssessmentDraft,
  AssessmentProgramKey,
  AssessmentRecord,
  CoachingNotification,
  GoalId,
  OnboardingDraft,
  PlanDay,
  TrainingPlan,
  UserProfile,
  WorkoutLog,
} from '../types/fitness';

export type SyncStatus = 'guest' | 'syncing' | 'synced' | 'pending' | 'error';

interface AppContextValue {
  user: User | null;
  authReady: boolean;
  cloudDataReady: boolean;
  cloudProfileExists: boolean | null;
  syncStatus: SyncStatus;
  syncError: string | null;
  pendingSyncCount: number;
  pendingSyncWorkoutIds: string[];
  pendingSyncPlanIds: string[];
  lastSyncedAt: string | null;
  serverHealth: ServerHealth | null;
  profile: UserProfile;
  plans: TrainingPlan[];
  workouts: WorkoutLog[];
  assessments: AssessmentRecord[];
  assessmentDrafts: Partial<Record<AssessmentProgramKey, AssessmentDraft>>;
  notifications: CoachingNotification[];
  activeDraft: ActiveWorkoutDraft | null;
  onboardingDraft: OnboardingDraft | null;
  onboardingDismissed: boolean;

  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  retrySyncNow: () => Promise<void>;
  updateProfile: (patch: Partial<UserProfile>) => Promise<{ savedLocally: boolean; syncedToCloud: boolean }>;
  toggleGoalActive: (goalId: GoalId) => Promise<void>;
  saveAssessment: (record: AssessmentRecord) => Promise<{ savedLocally: boolean; syncedToCloud: boolean }>;
  saveAssessmentAndPlan: (record: AssessmentRecord, plan: TrainingPlan) => Promise<void>;
  updatePlan: (plan: TrainingPlan) => Promise<void>;
  deletePlan: (planId: string) => Promise<void>;
  logWorkoutAndAdapt: (
    log: WorkoutLog,
    planId: string,
    weekNumber: number,
    dayId: string,
    adaptation: AdaptationResult | null,
    nextDay?: PlanDay | null,
    options?: { recordedTestMaxReps?: number },
  ) => Promise<void>;
  acceptPendingAdaptation: (
    planId: string,
    weekNumber: number,
    dayId: string,
  ) => Promise<boolean>;
  declinePendingAdaptation: (
    planId: string,
    weekNumber: number,
    dayId: string,
  ) => Promise<boolean>;
  markNotificationRead: (id: string) => Promise<void>;
  canStartPlanDay: (planId: string, weekNumber: number, dayId: string) => LaunchPermissionResult;
  setActiveDraft: (draft: ActiveWorkoutDraft | null) => void;
  saveOnboardingDraft: (draft: OnboardingDraft | null) => void;
  saveAssessmentDraft: (draft: AssessmentDraft) => void;
  clearAssessmentDraft: (programKey: AssessmentProgramKey) => void;
  dismissOnboarding: () => void;
  completeOnboarding: (patch: Partial<UserProfile>) => Promise<void>;
  restoreBackupMerge: (backup: KineticBackupPayload) => Promise<{
    addedPlans: number;
    addedWorkouts: number;
    addedAssessments: number;
    profileUpdated: boolean;
    settingsUpdated: boolean;
  }>;
  clearAllData: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

async function executeSyncOperation(userId: string, op: SyncOperation): Promise<void> {
  switch (op.type) {
    case 'profile_save':
      await firestoreService.saveProfile(userId, op.payload);
      return;
    case 'assessment_save':
      await firestoreService.saveAssessment(userId, op.payload);
      return;
    case 'plan_save':
      await firestoreService.savePlan(userId, op.payload);
      return;
    case 'plan_delete':
      await firestoreService.deletePlan(userId, op.payload.planId);
      return;
    case 'workout_add':
      await firestoreService.addWorkout(userId, op.payload);
      return;
    case 'notification_add':
      await firestoreService.addNotification(userId, op.payload);
      return;
    case 'notification_read':
      await firestoreService.markNotificationRead(userId, op.payload.notificationId);
      return;
  }
}

function reconcilePushupSnapshot(
  rawPlans: TrainingPlan[],
  rawWorkouts: WorkoutLog[],
  rawDraft: ActiveWorkoutDraft | null,
): {
  plans: TrainingPlan[];
  workouts: WorkoutLog[];
  draft: ActiveWorkoutDraft | null;
  plansReconciled: boolean;
  draftCleared: boolean;
} {
  const dedupedPlans = deduplicatePlans(rawPlans);
  const pushupOnlyPlanIds = getPushupOnlyPlanIds(dedupedPlans);
  const pullupOnlyPlanIds = getPullupOnlyPlanIds(dedupedPlans);
  const dedupedWorkouts = deduplicateWorkouts(rawWorkouts, pushupOnlyPlanIds, pullupOnlyPlanIds);

  let plansReconciled = false;
  const reconciledPlans = dedupedPlans.map((plan) => {
    const pushupRes = reconcilePushupPlanCompletion(plan, dedupedWorkouts);
    const pullupRes = reconcilePullupPlanCompletion(pushupRes.plan, dedupedWorkouts);
    if (pushupRes.changed || pullupRes.changed) plansReconciled = true;
    return pullupRes.plan;
  });

  const draftCleared =
    isDraftForCompletedPushupDay(rawDraft, reconciledPlans, dedupedWorkouts) ||
    isDraftForCompletedPullupDay(rawDraft, reconciledPlans, dedupedWorkouts);
  return {
    plans: reconciledPlans,
    workouts: dedupedWorkouts,
    draft: draftCleared ? null : rawDraft,
    plansReconciled,
    draftCleared,
  };
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [cloudDataReady, setCloudDataReady] = useState(true);
  const [cloudProfileExists, setCloudProfileExists] = useState<boolean | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('guest');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [pendingSyncWorkoutIds, setPendingSyncWorkoutIds] = useState<string[]>([]);
  const [pendingSyncPlanIds, setPendingSyncPlanIds] = useState<string[]>([]);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [serverHealth, setServerHealth] = useState<ServerHealth | null>(null);

  const initialGuestRef = useRef<ReturnType<typeof reconcilePushupSnapshot> | null>(null);
  if (!initialGuestRef.current) {
    const snap = reconcilePushupSnapshot(
      localStore.getPlans('guest'),
      localStore.getWorkouts('guest'),
      localStore.getWorkoutDraft('guest'),
    );
    if (snap.plansReconciled) localStore.savePlans(snap.plans, 'guest');
    if (snap.draftCleared) localStore.saveWorkoutDraft(null, 'guest');
    initialGuestRef.current = snap;
  }

  const [profile, setProfile] = useState<UserProfile>(() => localStore.getProfile('guest'));
  const [plans, setPlans] = useState<TrainingPlan[]>(() => initialGuestRef.current!.plans);
  const [workouts, setWorkouts] = useState<WorkoutLog[]>(() => initialGuestRef.current!.workouts);
  const [assessments, setAssessments] = useState<AssessmentRecord[]>(() =>
    deduplicateAssessments(localStore.getAssessments('guest')),
  );
  const [assessmentDrafts, setAssessmentDrafts] = useState<
    Partial<Record<AssessmentProgramKey, AssessmentDraft>>
  >(() => localStore.getAssessmentDrafts('guest'));
  const [notifications, setNotifications] = useState<CoachingNotification[]>(() =>
    localStore.getNotifications('guest'),
  );
  const [activeDraft, setActiveDraftState] = useState<ActiveWorkoutDraft | null>(
    () => initialGuestRef.current!.draft,
  );
  const [onboardingDraft, setOnboardingDraftState] = useState<OnboardingDraft | null>(() =>
    localStore.getOnboardingDraft('guest'),
  );
  const [onboardingDismissed, setOnboardingDismissedState] = useState<boolean>(() =>
    localStore.isOnboardingDismissed('guest'),
  );

  // Refs to keep async callbacks consistent without stale closures or cross-user leaks
  const activeUserRef = useRef<User | null>(null);
  const flushingRef = useRef<boolean>(false);
  const retryTimerRef = useRef<number | null>(null);
  const activeScopeRef = useRef<StorageScope>('guest');
  const profileRef = useRef(profile);
  const plansRef = useRef(plans);
  const workoutsRef = useRef(workouts);
  const assessmentsRef = useRef(assessments);
  const notificationsRef = useRef(notifications);

  profileRef.current = profile;
  plansRef.current = plans;
  workoutsRef.current = workouts;
  assessmentsRef.current = assessments;
  notificationsRef.current = notifications;

  useThemeSync(profile.theme);

  const syncQueueState = useCallback((queue: SyncOperation[]) => {
    setPendingSyncCount(queue.length);
    const workoutIds: string[] = [];
    const planIds: string[] = [];
    for (const op of queue) {
      if (op.type === 'workout_add') workoutIds.push(sanitizeDocId(op.entityId));
      if (op.type === 'plan_save' || op.type === 'plan_delete') {
        planIds.push(sanitizeDocId(op.entityId));
      }
    }
    setPendingSyncWorkoutIds(workoutIds);
    setPendingSyncPlanIds(planIds);
  }, []);

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const hydrateFromScope = useCallback((scope: StorageScope) => {
    activeScopeRef.current = scope;
    const snap = reconcilePushupSnapshot(
      localStore.getPlans(scope),
      localStore.getWorkouts(scope),
      localStore.getWorkoutDraft(scope),
    );
    if (snap.plansReconciled) localStore.savePlans(snap.plans, scope);
    if (snap.draftCleared) localStore.saveWorkoutDraft(null, scope);

    setProfile(localStore.getProfile(scope));
    setPlans(snap.plans);
    setWorkouts(snap.workouts);
    setAssessments(deduplicateAssessments(localStore.getAssessments(scope)));
    setAssessmentDrafts(localStore.getAssessmentDrafts(scope));
    setNotifications(localStore.getNotifications(scope));
    setActiveDraftState(snap.draft);
    setOnboardingDraftState(localStore.getOnboardingDraft(scope));
    setOnboardingDismissedState(localStore.isOnboardingDismissed(scope));
  }, []);

  const scheduleRetry = useCallback(
    (delayMs: number, runFlush: () => Promise<unknown>) => {
      clearRetryTimer();
      retryTimerRef.current = window.setTimeout(() => {
        retryTimerRef.current = null;
        if (navigator.onLine && activeUserRef.current) {
          void runFlush();
        }
      }, delayMs);
    },
    [clearRetryTimer],
  );

  const flushQueueForUser = useCallback(
    async (userId: string, forceAll = false): Promise<boolean> => {
      if (flushingRef.current) return false;
      if (activeUserRef.current?.uid !== userId) return false;

      const queue = localStore.getSyncQueue(userId);
      syncQueueState(queue);
      if (queue.length === 0) {
        setSyncStatus('synced');
        setSyncError(null);
        return true;
      }

      if (!navigator.onLine) {
        setSyncStatus('pending');
        setSyncError('Offline — changes saved on device and will sync automatically.');
        return false;
      }

      flushingRef.current = true;
      setSyncStatus('syncing');
      try {
        const result = await flushSyncQueue(
          queue,
          (op) => executeSyncOperation(userId, op),
          { forceAll },
        );

        // Guard against user signing out / switching mid-flush
        if (activeUserRef.current?.uid !== userId) {
          localStore.saveSyncQueue(userId, result.remaining);
          return false;
        }

        localStore.saveSyncQueue(userId, result.remaining);
        syncQueueState(result.remaining);

        if (result.remaining.length === 0) {
          setSyncStatus('synced');
          setSyncError(null);
          setLastSyncedAt(new Date().toISOString());
          clearRetryTimer();
          return true;
        }

        if (result.permanentError) {
          setSyncStatus('error');
          setSyncError('Some changes could not sync yet. They remain safe on this device.');
        } else {
          setSyncStatus('pending');
          setSyncError('Connection interrupted — queued changes will retry automatically.');
          if (result.nextRetryDelayMs !== null) {
            scheduleRetry(result.nextRetryDelayMs, () => flushQueueForUser(userId, false));
          }
        }
        return false;
      } finally {
        flushingRef.current = false;
      }
    },
    [clearRetryTimer, scheduleRetry, syncQueueState],
  );

  const enqueueAndFlush = useCallback(
    async (userId: string, inputs: NewSyncOpInput[]): Promise<boolean> => {
      let nextQueue = localStore.getSyncQueue(userId);
      for (const input of inputs) {
        nextQueue = enqueueSyncOp(nextQueue, input);
      }
      localStore.saveSyncQueue(userId, nextQueue);
      syncQueueState(nextQueue);
      return flushQueueForUser(userId, false);
    },
    [flushQueueForUser, syncQueueState],
  );

  // Boot health & Firestore connectivity test
  useEffect(() => {
    void testFirestoreConnection();
    void fetchServerHealth().then((h) => setServerHealth(h));
  }, []);

  const loadAndMigrateForUser = useCallback(
    async (signedInUser: User) => {
      const uid = signedInUser.uid;
      const scope = userScope(uid);
      activeUserRef.current = signedInUser;
      clearRetryTimer();

      // Immediately show this user's own isolated device cache (never another user's data!)
      hydrateFromScope(scope);
      setCloudDataReady(false);
      setCloudProfileExists(null);
      const existingPending = localStore.getSyncQueue(uid);
      syncQueueState(existingPending);
      setSyncStatus('syncing');
      setSyncError(null);

      // Preserve any active guest workout draft seamlessly without interrupting the session
      const guestDraft = localStore.getWorkoutDraft('guest');
      if (guestDraft && !localStore.getWorkoutDraft(scope)) {
        localStore.saveWorkoutDraft(guestDraft, scope);
        setActiveDraftState(guestDraft);
      }

      try {
        // 1. Flush any pre-existing offline queue belonging specifically to this user first
        if (existingPending.length > 0 && navigator.onLine) {
          await flushQueueForUser(uid, true);
          if (activeUserRef.current?.uid !== uid) return;
        }

        // 2. Load authoritative cloud dataset across ALL 5 user collections
        const [cloudProfile, cloudAssessments, cloudPlans, cloudWorkouts, cloudNotifications] =
          await Promise.all([
            firestoreService.loadProfile(uid),
            firestoreService.loadAssessments(uid),
            firestoreService.loadPlans(uid),
            firestoreService.loadWorkouts(uid),
            firestoreService.loadNotifications(uid),
          ]);

        if (activeUserRef.current?.uid !== uid) return;

        setCloudProfileExists(cloudProfile !== null);
        const dedupedCloudPlans = deduplicatePlans(cloudPlans);
        const cloudSnapshot = {
          profile: cloudProfile || { ...DEFAULT_PROFILE, email: signedInUser.email || '' },
          assessments: deduplicateAssessments(cloudAssessments),
          plans: dedupedCloudPlans,
          workouts: deduplicateWorkouts(
            cloudWorkouts,
            getPushupOnlyPlanIds(dedupedCloudPlans),
            getPullupOnlyPlanIds(dedupedCloudPlans),
          ),
          notifications: cloudNotifications,
        };

        // 3. Detect & safely merge any Guest Mode data without overwriting existing cloud data
        const hasGuest = localStore.hasGuestData();
        if (hasGuest) {
          const dedupedGuestPlans = deduplicatePlans(localStore.getPlans('guest'));
          const guestSnapshot = {
            profile: localStore.getProfile('guest'),
            assessments: deduplicateAssessments(localStore.getAssessments('guest')),
            plans: dedupedGuestPlans,
            workouts: deduplicateWorkouts(
              localStore.getWorkouts('guest'),
              getPushupOnlyPlanIds(dedupedGuestPlans),
              getPullupOnlyPlanIds(dedupedGuestPlans),
            ),
            notifications: localStore.getNotifications('guest'),
          };
          const guestModifiedProfile = localStore.isGuestProfileModified();

          const merge = mergeGuestIntoCloud(
            cloudSnapshot,
            cloudProfile !== null,
            guestSnapshot,
            signedInUser.email || '',
            signedInUser.displayName || '',
            guestModifiedProfile,
          );

          // Persist merged view immediately into this user's isolated scope (reconciling Push-up completions)
          const mergedSnap = reconcilePushupSnapshot(
            merge.merged.plans,
            merge.merged.workouts,
            localStore.getWorkoutDraft(scope),
          );
          if (mergedSnap.draftCleared) {
            localStore.saveWorkoutDraft(null, scope);
            setActiveDraftState(null);
          }

          setProfile(merge.merged.profile);
          localStore.saveProfile(merge.merged.profile, scope, false);
          setAssessments(merge.merged.assessments);
          localStore.saveAssessments(merge.merged.assessments, scope);
          setPlans(mergedSnap.plans);
          localStore.savePlans(mergedSnap.plans, scope);
          setWorkouts(mergedSnap.workouts);
          localStore.saveWorkouts(mergedSnap.workouts, scope);
          setNotifications(merge.merged.notifications);
          localStore.saveNotifications(merge.merged.notifications, scope);

          // Build durable migration operations for unique guest items only
          const migrationOps: NewSyncOpInput[] = [];
          if (merge.toUpload.saveProfile) {
            migrationOps.push({
              type: 'profile_save',
              entityId: 'profile',
              payload: merge.merged.profile,
            });
          }
          for (const a of merge.toUpload.assessments) {
            migrationOps.push({ type: 'assessment_save', entityId: a.id, payload: a });
          }
          for (const p of merge.toUpload.plans) {
            migrationOps.push({ type: 'plan_save', entityId: p.id, payload: p });
          }
          for (const p of merge.toUpload.planUpdates) {
            migrationOps.push({ type: 'plan_save', entityId: p.id, payload: p });
          }
          for (const w of merge.toUpload.workouts) {
            migrationOps.push({ type: 'workout_add', entityId: w.id, payload: w });
          }
          for (const n of merge.toUpload.notifications) {
            migrationOps.push({ type: 'notification_add', entityId: n.id, payload: n });
          }

          if (migrationOps.length > 0) {
            const flushedOk = await enqueueAndFlush(uid, migrationOps);
            if (activeUserRef.current?.uid !== uid) return;
            if (flushedOk) {
              // ONLY clear guest data AFTER every migration write is verified committed in Firestore
              localStore.clearGuestDataAfterMigration();
            }
            // If flush failed, guest data stays untouched AND queued ops will auto-retry!
          } else {
            // All guest items were already identical duplicates in cloud (or empty)
            localStore.clearGuestDataAfterMigration();
            setSyncStatus('synced');
            setLastSyncedAt(new Date().toISOString());
          }
        } else {
          // No guest data to merge: preserve any still-queued local edits for this user
          const stillQueued = localStore.getSyncQueue(uid);
          let nextProfile = cloudSnapshot.profile;
          let nextAssessments = cloudSnapshot.assessments;
          let nextPlans = cloudSnapshot.plans;
          let nextWorkouts = cloudSnapshot.workouts;
          let nextNotifications = cloudSnapshot.notifications;

          if (!cloudProfile) {
            const seedProfile: UserProfile = {
              ...DEFAULT_PROFILE,
              displayName: signedInUser.displayName || 'Athlete',
              email: signedInUser.email || '',
              updatedAt: new Date().toISOString(),
            };
            nextProfile = seedProfile;
            await enqueueAndFlush(uid, [
              { type: 'profile_save', entityId: 'profile', payload: seedProfile },
            ]);
          }

          if (stillQueued.length > 0) {
            // Overlay pending offline items safely so stale cloud snapshots never drop unsynced edits
            for (const op of stillQueued) {
              if (op.type === 'profile_save') nextProfile = op.payload;
              if (op.type === 'assessment_save') {
                nextAssessments = deduplicateAssessments([op.payload, ...nextAssessments]);
              }
              if (op.type === 'plan_save') {
                const targetId = sanitizeDocId(op.entityId);
                const existingCloud = nextPlans.find((p) => sanitizeDocId(p.id) === targetId);
                const mergedPlan = existingCloud
                  ? mergePlanProgressSafely(existingCloud, op.payload).merged
                  : op.payload;
                nextPlans = deduplicatePlans([
                  mergedPlan,
                  ...nextPlans.filter((p) => sanitizeDocId(p.id) !== targetId),
                ]);
              }
              if (op.type === 'plan_delete') {
                nextPlans = nextPlans.filter((p) => sanitizeDocId(p.id) !== sanitizeDocId(op.entityId));
              }
              if (op.type === 'workout_add') {
                nextWorkouts = deduplicateWorkouts(
                  [op.payload, ...nextWorkouts],
                  getPushupOnlyPlanIds(nextPlans),
                  getPullupOnlyPlanIds(nextPlans),
                );
              }
              if (op.type === 'notification_add') {
                if (!nextNotifications.some((n) => sanitizeDocId(n.id) === sanitizeDocId(op.entityId))) {
                  nextNotifications = [op.payload, ...nextNotifications].slice(0, 30);
                }
              }
              if (op.type === 'notification_read') {
                nextNotifications = nextNotifications.map((n) =>
                  sanitizeDocId(n.id) === sanitizeDocId(op.entityId) ? { ...n, read: true } : n,
                );
              }
            }
          }

          // Protect any already-recorded local completions/decisions from a stale cloud read
          const cachedLocalPlans = localStore.getPlans(scope);
          const pendingDeletes = new Set(
            stillQueued
              .filter((op) => op.type === 'plan_delete')
              .map((op) => sanitizeDocId(op.entityId)),
          );
          if (cachedLocalPlans.length > 0) {
            nextPlans = nextPlans.map((cp) => {
              const cid = sanitizeDocId(cp.id);
              if (pendingDeletes.has(cid)) return cp;
              const lp = cachedLocalPlans.find((item) => sanitizeDocId(item.id) === cid);
              if (!lp) return cp;
              return mergePlanProgressSafely(cp, lp).merged;
            });
          }

          const cloudSnap = reconcilePushupSnapshot(
            nextPlans,
            nextWorkouts,
            localStore.getWorkoutDraft(scope),
          );
          if (cloudSnap.draftCleared) {
            localStore.saveWorkoutDraft(null, scope);
            setActiveDraftState(null);
          }

          setProfile(nextProfile);
          localStore.saveProfile(nextProfile, scope, false);
          setAssessments(nextAssessments);
          localStore.saveAssessments(nextAssessments, scope);
          setPlans(cloudSnap.plans);
          localStore.savePlans(cloudSnap.plans, scope);
          setWorkouts(cloudSnap.workouts);
          localStore.saveWorkouts(cloudSnap.workouts, scope);
          setNotifications(nextNotifications);
          localStore.saveNotifications(nextNotifications, scope);

          if (localStore.getSyncQueue(uid).length === 0) {
            setSyncStatus('synced');
            setSyncError(null);
            setLastSyncedAt(new Date().toISOString());
          } else {
            setSyncStatus('pending');
          }
        }
      } catch (error) {
        if (activeUserRef.current?.uid !== uid) return;
        const msg = error instanceof Error ? error.message : 'Unable to sync with cloud database.';
        console.error('Cloud load error:', msg);
        setSyncError('Cloud sync paused — showing your saved device copy.');
        setSyncStatus(navigator.onLine ? 'error' : 'pending');
        if (localStore.getSyncQueue(uid).length > 0 && navigator.onLine) {
          scheduleRetry(5_000, () => flushQueueForUser(uid, false));
        }
      } finally {
        if (activeUserRef.current?.uid === uid) {
          setCloudDataReady(true);
        }
      }
    },
    [clearRetryTimer, enqueueAndFlush, flushQueueForUser, hydrateFromScope, scheduleRetry],
  );

  // Auth listener with strict cross-user isolation
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      const prevUid = activeUserRef.current?.uid ?? null;
      setUser(nextUser);
      setAuthReady(true);

      if (nextUser) {
        if (prevUid !== nextUser.uid) {
          void loadAndMigrateForUser(nextUser);
        }
      } else {
        activeUserRef.current = null;
        clearRetryTimer();
        // Immediately isolate React state back to Guest scope so signed-out user's data never leaks
        hydrateFromScope('guest');
        setCloudProfileExists(null);
        setCloudDataReady(true);
        setPendingSyncCount(0);
        setLastSyncedAt(null);
        setSyncStatus('guest');
        setSyncError(null);
      }
    });
    return () => {
      clearRetryTimer();
      unsubscribe();
    };
  }, [clearRetryTimer, hydrateFromScope, loadAndMigrateForUser]);

  // Automatic background retry on reconnect or tab foregrounding
  useEffect(() => {
    const handleOnline = () => {
      const currentUser = activeUserRef.current;
      if (!currentUser) return;
      if (localStore.getSyncQueue(currentUser.uid).length > 0) {
        void flushQueueForUser(currentUser.uid, true);
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      const currentUser = activeUserRef.current;
      if (!currentUser) return;
      if (localStore.getSyncQueue(currentUser.uid).length > 0 && navigator.onLine) {
        void flushQueueForUser(currentUser.uid, false);
      }
    };
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [flushQueueForUser]);

  // Daily workout reminder check (real browser Notification API; runs while app is open/visible)
  useEffect(() => {
    const checkReminder = () => {
      const s = loadAppSettings();
      if (!s.dailyReminderEnabled) return;
      if (getNotificationPermissionState() !== 'granted') return;
      const today = getTodayDateString();
      if (s.lastReminderDate === today) return;
      if (!isReminderDueNow(s.dailyReminderTime)) return;
      try {
        new window.Notification('Kinetic Coach', {
          body: 'Time for your daily workout session. Your next day is waiting.',
          tag: 'kinetic-daily-reminder',
        });
        saveAppSettings({ ...s, lastReminderDate: today });
      } catch {
        // Notification blocked by browser/OS context
      }
    };
    checkReminder();
    const id = window.setInterval(checkReminder, 60_000);
    document.addEventListener('visibilitychange', checkReminder);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', checkReminder);
    };
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setSyncError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Sign-in was cancelled.';
      setSyncError(msg);
      throw error;
    }
  }, []);

  const signOut = useCallback(async () => {
    clearRetryTimer();
    await firebaseSignOut(auth);
    // onAuthStateChanged also runs this, keeping UI switch immediate and leak-free
    activeUserRef.current = null;
    hydrateFromScope('guest');
    setCloudProfileExists(null);
    setCloudDataReady(true);
    setPendingSyncCount(0);
    setLastSyncedAt(null);
    setSyncStatus('guest');
    setSyncError(null);
  }, [clearRetryTimer, hydrateFromScope]);

  const retrySyncNow = useCallback(async () => {
    const currentUser = activeUserRef.current;
    if (!currentUser) return;
    if (localStore.getSyncQueue(currentUser.uid).length > 0) {
      await flushQueueForUser(currentUser.uid, true);
    } else {
      await loadAndMigrateForUser(currentUser);
    }
  }, [flushQueueForUser, loadAndMigrateForUser]);

  const updateProfile = useCallback(
    async (
      patch: Partial<UserProfile>,
    ): Promise<{ savedLocally: boolean; syncedToCloud: boolean }> => {
      const scope = activeScopeRef.current;
      const currentUser = activeUserRef.current;
      const next: UserProfile = {
        ...profileRef.current,
        ...patch,
        updatedAt: new Date().toISOString(),
      };
      profileRef.current = next;
      setProfile(next);
      const savedLocally = localStore.saveProfile(next, scope, scope === 'guest');
      if (currentUser) {
        const syncedToCloud = await enqueueAndFlush(currentUser.uid, [
          { type: 'profile_save', entityId: 'profile', payload: next },
        ]);
        return { savedLocally, syncedToCloud };
      }
      return { savedLocally, syncedToCloud: false };
    },
    [enqueueAndFlush],
  );

  const toggleGoalActive = useCallback(
    async (goalId: GoalId) => {
      const current = profileRef.current.activeGoals;
      const exists = current.includes(goalId);
      const nextGoals = exists
        ? current.filter((id) => id !== goalId)
        : [...current, goalId].slice(0, 8);
      await updateProfile({ activeGoals: nextGoals });
    },
    [updateProfile],
  );

  const saveAssessment = useCallback(
    async (
      record: AssessmentRecord,
    ): Promise<{ savedLocally: boolean; syncedToCloud: boolean }> => {
      const scope = activeScopeRef.current;
      const currentUser = activeUserRef.current;
      const cleanRecord: AssessmentRecord = {
        ...record,
        id: sanitizeDocId(record.id),
      };
      const nextAssessments = deduplicateAssessments([cleanRecord, ...assessmentsRef.current]);
      assessmentsRef.current = nextAssessments;
      setAssessments(nextAssessments);
      const savedLocally = localStore.saveAssessments(nextAssessments, scope);

      if (currentUser) {
        const syncedToCloud = await enqueueAndFlush(currentUser.uid, [
          { type: 'assessment_save', entityId: cleanRecord.id, payload: cleanRecord },
        ]);
        return { savedLocally, syncedToCloud };
      }
      return { savedLocally, syncedToCloud: false };
    },
    [enqueueAndFlush],
  );

  const saveAssessmentAndPlan = useCallback(
    async (record: AssessmentRecord, plan: TrainingPlan) => {
      const scope = activeScopeRef.current;
      const currentUser = activeUserRef.current;

      const cleanRecord: AssessmentRecord = { ...record, id: sanitizeDocId(record.id) };
      const cleanPlan: TrainingPlan = { ...plan, id: sanitizeDocId(plan.id) };

      const nextAssessments = deduplicateAssessments([cleanRecord, ...assessmentsRef.current]);
      const pausedPlans: TrainingPlan[] = [];
      const nextPlans = deduplicatePlans([
        cleanPlan,
        ...plansRef.current.map((p) => {
          if (
            p.goalId === cleanPlan.goalId &&
            p.goalTitle === cleanPlan.goalTitle &&
            p.status === 'active'
          ) {
            const paused: TrainingPlan = {
              ...p,
              status: 'paused',
              updatedAt: new Date().toISOString(),
            };
            pausedPlans.push(paused);
            return paused;
          }
          return p;
        }),
      ]);

      assessmentsRef.current = nextAssessments;
      plansRef.current = nextPlans;
      setAssessments(nextAssessments);
      localStore.saveAssessments(nextAssessments, scope);
      setPlans(nextPlans);
      localStore.savePlans(nextPlans, scope);

      const ops: NewSyncOpInput[] = [
        { type: 'assessment_save', entityId: cleanRecord.id, payload: cleanRecord },
        { type: 'plan_save', entityId: cleanPlan.id, payload: cleanPlan },
      ];
      for (const paused of pausedPlans) {
        ops.push({ type: 'plan_save', entityId: paused.id, payload: paused });
      }

      if (!profileRef.current.activeGoals.includes(cleanPlan.goalId)) {
        const nextProfile: UserProfile = {
          ...profileRef.current,
          activeGoals: [...profileRef.current.activeGoals, cleanPlan.goalId].slice(0, 8),
          updatedAt: new Date().toISOString(),
        };
        profileRef.current = nextProfile;
        setProfile(nextProfile);
        localStore.saveProfile(nextProfile, scope, scope === 'guest');
        ops.push({ type: 'profile_save', entityId: 'profile', payload: nextProfile });
      }

      const notice: CoachingNotification = {
        id: sanitizeDocId(`notif-${cleanPlan.goalId}-${Date.now()}`),
        goalId: cleanPlan.goalId,
        title: `New ${cleanPlan.durationMonths}-month plan ready`,
        body: `${cleanPlan.planTitle} has been created.`,
        kind: 'checkpoint',
        read: false,
        createdAt: new Date().toISOString(),
      };
      const nextNotifications = [notice, ...notificationsRef.current].slice(0, 30);
      notificationsRef.current = nextNotifications;
      setNotifications(nextNotifications);
      localStore.saveNotifications(nextNotifications, scope);
      ops.push({ type: 'notification_add', entityId: notice.id, payload: notice });

      if (currentUser) {
        await enqueueAndFlush(currentUser.uid, ops);
      }
    },
    [enqueueAndFlush],
  );

  const updatePlan = useCallback(
    async (updated: TrainingPlan) => {
      const scope = activeScopeRef.current;
      const currentUser = activeUserRef.current;
      const cleanPlan: TrainingPlan = {
        ...updated,
        id: sanitizeDocId(updated.id),
        updatedAt: new Date().toISOString(),
      };
      const nextPlans = deduplicatePlans(
        plansRef.current.map((p) => (sanitizeDocId(p.id) === cleanPlan.id ? cleanPlan : p)),
      );
      plansRef.current = nextPlans;
      setPlans(nextPlans);
      localStore.savePlans(nextPlans, scope);
      if (currentUser) {
        await enqueueAndFlush(currentUser.uid, [
          { type: 'plan_save', entityId: cleanPlan.id, payload: cleanPlan },
        ]);
      }
    },
    [enqueueAndFlush],
  );

  const deletePlan = useCallback(
    async (planId: string) => {
      const scope = activeScopeRef.current;
      const currentUser = activeUserRef.current;
      const cleanId = sanitizeDocId(planId);
      const nextPlans = plansRef.current.filter((p) => sanitizeDocId(p.id) !== cleanId);
      plansRef.current = nextPlans;
      setPlans(nextPlans);
      localStore.savePlans(nextPlans, scope);
      if (currentUser) {
        await enqueueAndFlush(currentUser.uid, [
          { type: 'plan_delete', entityId: cleanId, payload: { planId: cleanId } },
        ]);
      }
    },
    [enqueueAndFlush],
  );

  const logWorkoutAndAdapt = useCallback(
    async (
      log: WorkoutLog,
      planId: string,
      weekNumber: number,
      dayId: string,
      adaptation: AdaptationResult | null,
      nextDay?: PlanDay | null,
      options?: { recordedTestMaxReps?: number },
    ) => {
      const scope = activeScopeRef.current;
      const currentUser = activeUserRef.current;
      const isActionableAdaptation = Boolean(
        adaptation && nextDay && adaptation.recommendedChanges.length > 0,
      );
      const cleanTargetPlanId = sanitizeDocId(planId);
      const targetPlan = plansRef.current.find(
        (p) => sanitizeDocId(p.id) === cleanTargetPlanId,
      );

      // Authoritative sequential-unlock guard: never allow completing or logging a locked day
      const accessCheck = canLaunchPlanDay(targetPlan, weekNumber, dayId, workoutsRef.current);
      if (!accessCheck.allowed) {
        throw new Error(
          accessCheck.reason || 'Complete the previous required workout before logging this day.',
        );
      }

      const isPushupTarget = isPushupOnlyPlan(targetPlan);
      const isPullupTarget = isPullupOnlyPlan(targetPlan);
      // Authoritative completed-day immutability guard for Push-up-only plans:
      // Once a Push-up day is completed, never create a second session or overwrite its report.
      if (isPushupTarget && isPushupDayCompleted(targetPlan, weekNumber, dayId, workoutsRef.current)) {
        const existingLog = findCompletedPushupSessionLog(
          workoutsRef.current,
          cleanTargetPlanId,
          weekNumber,
          dayId,
        );
        // Ensure plan flag is reconciled monotonically if a legacy completed log existed
        if (existingLog && targetPlan) {
          const reconciled = reconcilePushupPlanCompletion(targetPlan, workoutsRef.current);
          if (reconciled.changed) {
            const updatedPlans = plansRef.current.map((p) =>
              sanitizeDocId(p.id) === cleanTargetPlanId ? reconciled.plan : p,
            );
            plansRef.current = updatedPlans;
            setPlans(updatedPlans);
            localStore.savePlans(updatedPlans, scope);
          }
        }
        setActiveDraftState(null);
        localStore.saveWorkoutDraft(null, scope);
        return;
      }

      // Authoritative completed-day immutability guard for Pull-up-only plans:
      // Once a Pull-up day is completed, never create a second session or overwrite its report.
      if (isPullupTarget && isPullupDayCompleted(targetPlan, weekNumber, dayId, workoutsRef.current)) {
        const existingLog = findCompletedPullupSessionLog(
          workoutsRef.current,
          cleanTargetPlanId,
          weekNumber,
          dayId,
        );
        if (existingLog && targetPlan) {
          const reconciled = reconcilePullupPlanCompletion(targetPlan, workoutsRef.current);
          if (reconciled.changed) {
            const updatedPlans = plansRef.current.map((p) =>
              sanitizeDocId(p.id) === cleanTargetPlanId ? reconciled.plan : p,
            );
            plansRef.current = updatedPlans;
            setPlans(updatedPlans);
            localStore.savePlans(updatedPlans, scope);
          }
        }
        setActiveDraftState(null);
        localStore.saveWorkoutDraft(null, scope);
        return;
      }

      const rawFullCompletion = isWorkoutLogFullCompletion(log);
      const stablePushupLogId = isPushupTarget
        ? getPushupStableLogId(cleanTargetPlanId, weekNumber, dayId)
        : '';
      const stablePullupLogId = isPullupTarget
        ? getPullupStableLogId(cleanTargetPlanId, weekNumber, dayId)
        : '';
      const resolvedLogId = isPushupTarget
        ? rawFullCompletion
          ? stablePushupLogId
          : sanitizeDocId(log.id) === stablePushupLogId
            ? getPushupPartialLogId(cleanTargetPlanId, weekNumber, dayId)
            : sanitizeDocId(log.id)
        : isPullupTarget
          ? rawFullCompletion
            ? stablePullupLogId
            : sanitizeDocId(log.id) === stablePullupLogId
              ? getPullupPartialLogId(cleanTargetPlanId, weekNumber, dayId)
              : sanitizeDocId(log.id)
          : sanitizeDocId(log.id);

      const cleanLog: WorkoutLog = {
        ...log,
        id: resolvedLogId,
        planId: sanitizeDocId(log.planId),
        ...(adaptation
          ? {
              adaptation: {
                ...adaptation,
                status: isActionableAdaptation ? ('pending' as const) : undefined,
                targetDayId: nextDay?.id ?? adaptation.targetDayId,
              },
            }
          : {}),
      };

      // Idempotent guard: prevent duplicate completion events or duplicate workout logs
      if (isDuplicateWorkoutLog(workoutsRef.current, cleanLog)) {
        setActiveDraftState(null);
        localStore.saveWorkoutDraft(null, scope);
        return;
      }

      // Reuse Phase 2 validation: partial/skipped/abandoned logs save honestly
      // and MUST NOT mark the day completed or unlock the next training day.
      const isFullCompletion = isWorkoutLogFullCompletion(cleanLog);

      const pushupOnlyPlanIds = getPushupOnlyPlanIds(plansRef.current);
      const pullupOnlyPlanIds = getPullupOnlyPlanIds(plansRef.current);
      const nextWorkouts = deduplicateWorkouts(
        [cleanLog, ...workoutsRef.current],
        pushupOnlyPlanIds,
        pullupOnlyPlanIds,
      );
      workoutsRef.current = nextWorkouts;
      setWorkouts(nextWorkouts);
      localStore.saveWorkouts(nextWorkouts, scope);

      let updatedPlan: TrainingPlan | null = null;
      const nextPlans = plansRef.current.map((p) => {
        if (sanitizeDocId(p.id) !== cleanTargetPlanId) return p;
        let planChanged = false;
        const weeks = p.weeks.map((w) => {
          let weekTestRecorded = false;
          const days = w.days.map((d) => {
            if (w.weekNumber === weekNumber && d.id === dayId) {
              const hasTestScore =
                typeof options?.recordedTestMaxReps === 'number' &&
                Number.isFinite(options.recordedTestMaxReps) &&
                Boolean(d.isWeeklyTest);
              if (hasTestScore) weekTestRecorded = true;
              if ((isFullCompletion && !d.completed) || hasTestScore) {
                planChanged = true;
                return {
                  ...d,
                  ...(isFullCompletion ? { completed: true, completedAt: cleanLog.createdAt } : {}),
                  ...(hasTestScore
                    ? {
                        recordedTestMaxReps: Math.max(0, Math.round(options!.recordedTestMaxReps!)),
                        recordedTestAt: cleanLog.createdAt,
                        testSkipped: false,
                        testSkippedReason: undefined,
                      }
                    : {}),
                };
              }
              return d;
            }
            if (adaptation && nextDay && d.id === nextDay.id && !d.completed) {
              // Phase 4 safety: NEVER silently overwrite future session exercises.
              // Store as pendingAdaptation so the user explicitly accepts or declines.
              if (adaptation.recommendedChanges.length > 0) {
                planChanged = true;
                return {
                  ...d,
                  pendingAdaptation: {
                    ...adaptation,
                    status: 'pending' as const,
                    targetDayId: d.id,
                  },
                  pendingAdaptationSourceWorkoutId: cleanLog.id,
                };
              }
              planChanged = true;
              return {
                ...d,
                adaptationNote: `${adaptation.headline}: ${adaptation.nextSessionGuidance}`,
                pendingAdaptation: null,
                pendingAdaptationSourceWorkoutId: undefined,
              };
            }
            return d;
          });
          if (weekTestRecorded && w.adaptivePushup) {
            return {
              ...w,
              adaptivePushup: {
                ...w.adaptivePushup,
                achievedMaxReps: Math.max(0, Math.round(options!.recordedTestMaxReps!)),
                testStatus: 'completed' as const,
              },
              days,
            };
          }
          if (weekTestRecorded && w.adaptivePullup) {
            return {
              ...w,
              adaptivePullup: {
                ...w.adaptivePullup,
                achievedMaxReps: Math.max(0, Math.round(options!.recordedTestMaxReps!)),
                testStatus: 'completed' as const,
              },
              days,
            };
          }
          return { ...w, days };
        });

        if (!planChanged) return p;
        const isAdaptivePushup = isWeeklyAdaptivePushupPlan({ ...p, weeks });
        const isAdaptivePullup = isWeeklyAdaptivePullupPlan({ ...p, weeks });
        const isAdaptive4Week = isAdaptivePushup || isAdaptivePullup;
        const totalRequiredWeeks = isAdaptivePullup ? PULLUP_TOTAL_WEEKS : PUSHUP_TOTAL_WEEKS;
        const allDone =
          weeks.length > 0 &&
          (!isAdaptive4Week || weeks.length >= totalRequiredWeeks) &&
          weeks.every((w) =>
            w.days.every((d) => d.completed || (isAdaptive4Week && Boolean(d.testSkipped))),
          );
        const nextPlan: TrainingPlan = {
          ...p,
          weeks,
          status: allDone ? 'completed' : p.status,
          updatedAt: new Date().toISOString(),
        };
        updatedPlan = nextPlan;
        return nextPlan;
      });

      plansRef.current = nextPlans;
      setPlans(nextPlans);
      localStore.savePlans(nextPlans, scope);
      setActiveDraftState(null);
      localStore.saveWorkoutDraft(null, scope);

      const ops: NewSyncOpInput[] = [
        { type: 'workout_add', entityId: cleanLog.id, payload: cleanLog },
      ];
      if (updatedPlan) {
        const planForSync = updatedPlan as TrainingPlan;
        ops.push({ type: 'plan_save', entityId: planForSync.id, payload: planForSync });
      }

      if (adaptation) {
        const notice: CoachingNotification = {
          id: sanitizeDocId(`notif-adapt-${cleanLog.goalId}-${Date.now()}`),
          goalId: cleanLog.goalId,
          title: adaptation.headline,
          body: adaptation.explanation,
          kind: adaptation.seekProfessionalAdvice ? 'safety' : 'adaptation',
          read: false,
          createdAt: new Date().toISOString(),
        };
        const nextNotices = [notice, ...notificationsRef.current].slice(0, 30);
        notificationsRef.current = nextNotices;
        setNotifications(nextNotices);
        localStore.saveNotifications(nextNotices, scope);
        ops.push({ type: 'notification_add', entityId: notice.id, payload: notice });
      }

      if (currentUser) {
        await enqueueAndFlush(currentUser.uid, ops);
      }
    },
    [enqueueAndFlush],
  );

  const acceptPendingAdaptation = useCallback(
    async (planId: string, weekNumber: number, dayId: string): Promise<boolean> => {
      const scope = activeScopeRef.current;
      const currentUser = activeUserRef.current;
      const cleanPlanId = sanitizeDocId(planId);
      const nowIso = new Date().toISOString();
      let updatedPlan: TrainingPlan | null = null;
      let applied = false;

      const nextPlans = plansRef.current.map((p) => {
        if (sanitizeDocId(p.id) !== cleanPlanId) return p;
        const weeks = p.weeks.map((w) => {
          if (w.weekNumber !== weekNumber) return w;
          const days = w.days.map((d) => {
            if (d.id !== dayId || !d.pendingAdaptation) return d;
            const pending = d.pendingAdaptation;
            const sourceWorkoutId = d.pendingAdaptationSourceWorkoutId;
            const existingDecisions = Array.isArray(d.adaptationDecisions)
              ? d.adaptationDecisions
              : [];
            // Duplicate-application guard: never apply the same workout recommendation twice.
            if (
              sourceWorkoutId &&
              existingDecisions.some((rec) => rec.sourceWorkoutId === sourceWorkoutId)
            ) {
              return {
                ...d,
                pendingAdaptation: null,
                pendingAdaptationSourceWorkoutId: undefined,
              };
            }
            const updatedExercises = d.exercises.map((ex) => {
              const change = pending.recommendedChanges.find(
                (c) => c.exerciseId === ex.exerciseId,
              );
              if (!change) return ex;
              const maxAllowedSets =
                pending.adjustmentType === 'progress'
                  ? Math.min(6, ex.sets + 1)
                  : ex.sets;
              return {
                ...ex,
                sets: Math.min(maxAllowedSets, Math.max(1, change.newSets)),
                reps:
                  pending.adjustmentType === 'safety_pause'
                    ? ex.reps
                    : change.newReps || ex.reps,
                restSeconds: Math.min(240, Math.max(20, change.newRestSeconds)),
              };
            });
            applied = true;
            const nextDecisions = [
              {
                ...(sourceWorkoutId ? { sourceWorkoutId } : {}),
                status: 'accepted' as const,
                headline: pending.headline,
                adjustmentType: pending.adjustmentType,
                decidedAt: nowIso,
                source: pending.source,
              },
              ...existingDecisions.filter(
                (rec) => !sourceWorkoutId || rec.sourceWorkoutId !== sourceWorkoutId,
              ),
            ].slice(0, 8);
            return {
              ...d,
              exercises: updatedExercises,
              adaptationNote: `${pending.headline}: ${pending.nextSessionGuidance}`,
              appliedAdaptation: {
                headline: pending.headline,
                adjustmentType: pending.adjustmentType,
                appliedAt: nowIso,
                source: pending.source,
                ...(sourceWorkoutId ? { sourceWorkoutId } : {}),
              },
              adaptationDecisions: nextDecisions,
              pendingAdaptation: null,
              pendingAdaptationSourceWorkoutId: undefined,
            };
          });
          return { ...w, days };
        });
        if (!applied) return p;
        updatedPlan = {
          ...p,
          weeks,
          updatedAt: nowIso,
        };
        return updatedPlan;
      });

      if (!applied || !updatedPlan) return false;
      plansRef.current = nextPlans;
      setPlans(nextPlans);
      localStore.savePlans(nextPlans, scope);
      if (currentUser) {
        const planForSync = updatedPlan as TrainingPlan;
        await enqueueAndFlush(currentUser.uid, [
          { type: 'plan_save', entityId: planForSync.id, payload: planForSync },
        ]);
      }
      return true;
    },
    [enqueueAndFlush],
  );

  const declinePendingAdaptation = useCallback(
    async (planId: string, weekNumber: number, dayId: string): Promise<boolean> => {
      const scope = activeScopeRef.current;
      const currentUser = activeUserRef.current;
      const cleanPlanId = sanitizeDocId(planId);
      const nowIso = new Date().toISOString();
      let updatedPlan: TrainingPlan | null = null;
      let declined = false;

      const nextPlans = plansRef.current.map((p) => {
        if (sanitizeDocId(p.id) !== cleanPlanId) return p;
        const weeks = p.weeks.map((w) => {
          if (w.weekNumber !== weekNumber) return w;
          const days = w.days.map((d) => {
            if (d.id !== dayId || !d.pendingAdaptation) return d;
            const pending = d.pendingAdaptation;
            const sourceWorkoutId = d.pendingAdaptationSourceWorkoutId;
            const existingDecisions = Array.isArray(d.adaptationDecisions)
              ? d.adaptationDecisions
              : [];
            if (
              sourceWorkoutId &&
              existingDecisions.some((rec) => rec.sourceWorkoutId === sourceWorkoutId)
            ) {
              return {
                ...d,
                pendingAdaptation: null,
                pendingAdaptationSourceWorkoutId: undefined,
              };
            }
            declined = true;
            const nextDecisions = [
              {
                ...(sourceWorkoutId ? { sourceWorkoutId } : {}),
                status: 'declined' as const,
                headline: pending.headline,
                adjustmentType: pending.adjustmentType,
                decidedAt: nowIso,
                source: pending.source,
              },
              ...existingDecisions.filter(
                (rec) => !sourceWorkoutId || rec.sourceWorkoutId !== sourceWorkoutId,
              ),
            ].slice(0, 8);
            return {
              ...d,
              declinedAdaptation: {
                headline: pending.headline,
                adjustmentType: pending.adjustmentType,
                declinedAt: nowIso,
                source: pending.source,
                ...(sourceWorkoutId ? { sourceWorkoutId } : {}),
              },
              adaptationDecisions: nextDecisions,
              pendingAdaptation: null,
              pendingAdaptationSourceWorkoutId: undefined,
            };
          });
          return { ...w, days };
        });
        if (!declined) return p;
        updatedPlan = {
          ...p,
          weeks,
          updatedAt: nowIso,
        };
        return updatedPlan;
      });

      if (!declined || !updatedPlan) return false;
      plansRef.current = nextPlans;
      setPlans(nextPlans);
      localStore.savePlans(nextPlans, scope);
      if (currentUser) {
        const planForSync = updatedPlan as TrainingPlan;
        await enqueueAndFlush(currentUser.uid, [
          { type: 'plan_save', entityId: planForSync.id, payload: planForSync },
        ]);
      }
      return true;
    },
    [enqueueAndFlush],
  );

  const markNotificationRead = useCallback(
    async (id: string) => {
      const scope = activeScopeRef.current;
      const currentUser = activeUserRef.current;
      const cleanId = sanitizeDocId(id);
      const next = notificationsRef.current.map((n) =>
        sanitizeDocId(n.id) === cleanId ? { ...n, read: true } : n,
      );
      notificationsRef.current = next;
      setNotifications(next);
      localStore.saveNotifications(next, scope);
      if (currentUser) {
        await enqueueAndFlush(currentUser.uid, [
          { type: 'notification_read', entityId: cleanId, payload: { notificationId: cleanId } },
        ]);
      }
    },
    [enqueueAndFlush],
  );

  const canStartPlanDay = useCallback(
    (planId: string, weekNumber: number, dayId: string): LaunchPermissionResult => {
      const cleanPlanId = sanitizeDocId(planId);
      const targetPlan = plansRef.current.find((p) => sanitizeDocId(p.id) === cleanPlanId);
      return canLaunchPlanDay(targetPlan, weekNumber, dayId, workoutsRef.current);
    },
    [],
  );

  const setActiveDraft = useCallback((draft: ActiveWorkoutDraft | null) => {
    if (draft) {
      const cleanPlanId = sanitizeDocId(draft.planId);
      const targetPlan = plansRef.current.find((p) => sanitizeDocId(p.id) === cleanPlanId);
      if (targetPlan) {
        if (
          (isPushupOnlyPlan(targetPlan) && isPushupDayCompleted(targetPlan, draft.weekNumber, draft.dayId, workoutsRef.current)) ||
          (isPullupOnlyPlan(targetPlan) && isPullupDayCompleted(targetPlan, draft.weekNumber, draft.dayId, workoutsRef.current))
        ) {
          // Never allow creating or persisting an active draft for an already-completed Push-up or Pull-up day
          setActiveDraftState(null);
          localStore.saveWorkoutDraft(null, activeScopeRef.current);
          return;
        }
        const check = canLaunchPlanDay(targetPlan, draft.weekNumber, draft.dayId, workoutsRef.current);
        if (!check.allowed) {
          return;
        }
      }
    }
    setActiveDraftState(draft);
    localStore.saveWorkoutDraft(draft, activeScopeRef.current);
  }, []);

  const saveOnboardingDraft = useCallback((draft: OnboardingDraft | null) => {
    setOnboardingDraftState(draft);
    localStore.saveOnboardingDraft(draft, activeScopeRef.current);
  }, []);

  const saveAssessmentDraft = useCallback((draft: AssessmentDraft) => {
    const next = localStore.saveAssessmentDraft(draft, activeScopeRef.current);
    setAssessmentDrafts(next);
  }, []);

  const clearAssessmentDraft = useCallback((programKey: AssessmentProgramKey) => {
    const next = localStore.clearAssessmentDraft(programKey, activeScopeRef.current);
    setAssessmentDrafts(next);
  }, []);

  const dismissOnboarding = useCallback(() => {
    setOnboardingDismissedState(true);
    localStore.setOnboardingDismissed(true, activeScopeRef.current);
  }, []);

  const completeOnboarding = useCallback(
    async (patch: Partial<UserProfile>) => {
      const scope = activeScopeRef.current;
      setOnboardingDraftState(null);
      localStore.saveOnboardingDraft(null, scope);
      setOnboardingDismissedState(false);
      localStore.setOnboardingDismissed(false, scope);
      await updateProfile({ ...patch, onboardingCompleted: true });
    },
    [updateProfile],
  );

  const restoreBackupMerge = useCallback(
    async (backup: KineticBackupPayload) => {
      const scope = activeScopeRef.current;
      const currentUser = activeUserRef.current;
      const ops: NewSyncOpInput[] = [];

      // Merge plans without silently overwriting existing plans
      const existingPlanIds = new Set(plansRef.current.map((p) => sanitizeDocId(p.id)));
      const newPlans = backup.plans
        .map((p) => ({ ...p, id: sanitizeDocId(p.id) }))
        .filter((p) => !existingPlanIds.has(p.id));
      const mergedPlans = deduplicatePlans([...plansRef.current, ...newPlans]);
      if (newPlans.length > 0) {
        plansRef.current = mergedPlans;
        setPlans(mergedPlans);
        localStore.savePlans(mergedPlans, scope);
        for (const p of newPlans) ops.push({ type: 'plan_save', entityId: p.id, payload: p });
      }

      // Merge workouts without overwriting existing logs
      const existingWorkoutIds = new Set(workoutsRef.current.map((w) => sanitizeDocId(w.id)));
      const newWorkouts = backup.workouts
        .map((w) => ({ ...w, id: sanitizeDocId(w.id), planId: sanitizeDocId(w.planId) }))
        .filter((w) => !existingWorkoutIds.has(w.id));
      const mergedWorkouts = deduplicateWorkouts(
        [...newWorkouts, ...workoutsRef.current],
        getPushupOnlyPlanIds(mergedPlans),
        getPullupOnlyPlanIds(mergedPlans),
      );
      if (newWorkouts.length > 0) {
        workoutsRef.current = mergedWorkouts;
        setWorkouts(mergedWorkouts);
        localStore.saveWorkouts(mergedWorkouts, scope);
        for (const w of newWorkouts) ops.push({ type: 'workout_add', entityId: w.id, payload: w });
      }

      // Merge assessments without overwriting existing records
      const existingAssessmentIds = new Set(assessmentsRef.current.map((a) => sanitizeDocId(a.id)));
      const newAssessments = backup.assessments
        .map((a) => ({ ...a, id: sanitizeDocId(a.id) }))
        .filter((a) => !existingAssessmentIds.has(a.id));
      const mergedAssessments = deduplicateAssessments([
        ...newAssessments,
        ...assessmentsRef.current,
      ]);
      if (newAssessments.length > 0) {
        assessmentsRef.current = mergedAssessments;
        setAssessments(mergedAssessments);
        localStore.saveAssessments(mergedAssessments, scope);
        for (const a of newAssessments) {
          ops.push({ type: 'assessment_save', entityId: a.id, payload: a });
        }
      }

      // Merge notifications conservatively
      if (backup.notifications.length > 0) {
        const existingNotifIds = new Set(notificationsRef.current.map((n) => sanitizeDocId(n.id)));
        const newNotifs = backup.notifications
          .map((n) => ({ ...n, id: sanitizeDocId(n.id) }))
          .filter((n) => !existingNotifIds.has(n.id));
        if (newNotifs.length > 0) {
          const mergedNotifs = [...newNotifs, ...notificationsRef.current].slice(0, 30);
          notificationsRef.current = mergedNotifs;
          setNotifications(mergedNotifs);
          localStore.saveNotifications(mergedNotifs, scope);
          for (const n of newNotifs) {
            ops.push({ type: 'notification_add', entityId: n.id, payload: n });
          }
        }
      }

      // Only fill missing optional profile fields — never silently clobber existing user details
      let profileUpdated = false;
      if (backup.profile) {
        const cur = profileRef.current;
        const patch: Partial<UserProfile> = {};
        if (cur.weightKg === undefined && typeof backup.profile.weightKg === 'number') {
          patch.weightKg = backup.profile.weightKg;
        }
        if (cur.heightCm === undefined && typeof backup.profile.heightCm === 'number') {
          patch.heightCm = backup.profile.heightCm;
        }
        if (!cur.gender && backup.profile.gender) patch.gender = backup.profile.gender;
        if (
          (!cur.displayName || cur.displayName === 'Athlete') &&
          backup.profile.displayName &&
          backup.profile.displayName !== 'Athlete'
        ) {
          patch.displayName = backup.profile.displayName;
        }
        if (Object.keys(patch).length > 0) {
          const nextProfile: UserProfile = {
            ...cur,
            ...patch,
            updatedAt: new Date().toISOString(),
          };
          profileRef.current = nextProfile;
          setProfile(nextProfile);
          localStore.saveProfile(nextProfile, scope, scope === 'guest');
          ops.push({ type: 'profile_save', entityId: 'profile', payload: nextProfile });
          profileUpdated = true;
        }
      }

      let settingsUpdated = false;
      if (backup.settings) {
        saveAppSettings(backup.settings);
        settingsUpdated = true;
      }

      if (currentUser && ops.length > 0) {
        await enqueueAndFlush(currentUser.uid, ops);
      }

      return {
        addedPlans: newPlans.length,
        addedWorkouts: newWorkouts.length,
        addedAssessments: newAssessments.length,
        profileUpdated,
        settingsUpdated,
      };
    },
    [enqueueAndFlush],
  );

  const clearAllData = useCallback(async () => {
    const scope = activeScopeRef.current;
    const currentUser = activeUserRef.current;
    clearRetryTimer();
    if (currentUser) {
      localStore.clearSyncQueue(currentUser.uid);
      syncQueueState([]);
      try {
        setSyncStatus('syncing');
        await firestoreService.clearAllUserData(currentUser.uid);
        setSyncStatus('synced');
        setSyncError(null);
      } catch {
        setSyncStatus('error');
        setSyncError('Device data cleared, but some cloud items could not be deleted.');
      }
    }
    localStore.clearAllUserData(scope);
    const freshProfile: UserProfile = {
      ...DEFAULT_PROFILE,
      email: currentUser?.email || '',
      updatedAt: new Date().toISOString(),
    };
    profileRef.current = freshProfile;
    plansRef.current = [];
    workoutsRef.current = [];
    assessmentsRef.current = [];
    notificationsRef.current = [];
    setPlans([]);
    setWorkouts([]);
    setAssessments([]);
    setAssessmentDrafts({});
    setNotifications([]);
    setActiveDraftState(null);
    setOnboardingDraftState(null);
    setOnboardingDismissedState(false);
    setProfile(freshProfile);
  }, [clearRetryTimer]);

  return (
    <AppContext.Provider
      value={{
        user,
        authReady,
        cloudDataReady,
        cloudProfileExists,
        syncStatus,
        syncError,
        pendingSyncCount,
        pendingSyncWorkoutIds,
        pendingSyncPlanIds,
        lastSyncedAt,
        serverHealth,
        profile,
        plans,
        workouts,
        assessments,
        assessmentDrafts,
        notifications,
        activeDraft,
        onboardingDraft,
        onboardingDismissed,
        signInWithGoogle,
        signOut,
        retrySyncNow,
        updateProfile,
        toggleGoalActive,
        saveAssessment,
        saveAssessmentAndPlan,
        updatePlan,
        deletePlan,
        logWorkoutAndAdapt,
        acceptPendingAdaptation,
        declinePendingAdaptation,
        markNotificationRead,
        canStartPlanDay,
        setActiveDraft,
        saveOnboardingDraft,
        saveAssessmentDraft,
        clearAssessmentDraft,
        dismissOnboarding,
        completeOnboarding,
        restoreBackupMerge,
        clearAllData,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
