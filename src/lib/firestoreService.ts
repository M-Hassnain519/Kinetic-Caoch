import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import type {
  AssessmentRecord,
  CoachingNotification,
  GenderOption,
  TrainingPlan,
  UserProfile,
  WorkoutLog,
} from '../types/fitness';
import { db, handleFirestoreError, OperationType } from './firebase';
import { VALID_GENDERS } from './profileMetrics';
import { mergePlanWeeksSafely, sanitizeDocId, stripUndefined } from './syncEngine';

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function sanitizeAnswers(
  raw: AssessmentRecord['answers'],
): Record<string, string | number | boolean | string[]> {
  const out: Record<string, string | number | boolean | string[]> = {};
  const entries = Object.entries(raw || {}).slice(0, 25);
  for (const [k, v] of entries) {
    if (v === undefined || v === null) continue;
    const key = String(k).slice(0, 64);
    if (Array.isArray(v)) {
      out[key] = v.slice(0, 12).map((item) => String(item).slice(0, 80));
    } else if (typeof v === 'number') {
      if (Number.isFinite(v)) out[key] = v;
    } else if (typeof v === 'boolean') {
      out[key] = v;
    } else {
      out[key] = String(v).slice(0, 300);
    }
  }
  return out;
}

export const firestoreService = {
  async loadProfile(userId: string): Promise<UserProfile | null> {
    const path = `users/${userId}/private/profile`;
    try {
      const snap = await getDoc(doc(db, 'users', userId, 'private', 'profile'));
      if (!snap.exists()) return null;
      const d = snap.data();
      const weightKg =
        typeof d.weightKg === 'number' && Number.isFinite(d.weightKg) && d.weightKg >= 20 && d.weightKg <= 350
          ? d.weightKg
          : undefined;
      const heightCm =
        typeof d.heightCm === 'number' && Number.isFinite(d.heightCm) && d.heightCm >= 80 && d.heightCm <= 260
          ? d.heightCm
          : undefined;
      const gender =
        typeof d.gender === 'string' && VALID_GENDERS.has(d.gender)
          ? (d.gender as GenderOption)
          : undefined;
      const onboardingCompleted =
        typeof d.onboardingCompleted === 'boolean' ? d.onboardingCompleted : undefined;

      return {
        displayName: String(d.displayName || 'Athlete'),
        email: String(d.email || ''),
        age: Number(d.age || 26),
        weightKg,
        heightCm,
        gender,
        onboardingCompleted,
        experience: (d.experience as UserProfile['experience']) || 'beginner',
        equipment: Array.isArray(d.equipment) ? d.equipment.slice(0, 12).map(String) : ['none'],
        preferredDaysPerWeek: Number(d.preferredDaysPerWeek || 3),
        preferredMinutesPerDay: Number(d.preferredMinutesPerDay || 25),
        language: String(d.language || 'English'),
        units: (d.units as UserProfile['units']) || 'metric',
        theme: (d.theme as UserProfile['theme']) || 'system',
        activeGoals: Array.isArray(d.activeGoals)
          ? (d.activeGoals.slice(0, 8) as UserProfile['activeGoals'])
          : [],
        photoAssessmentConsent: Boolean(d.photoAssessmentConsent),
        updatedAt: toIsoString(d.updatedAt),
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }
  },

  async saveProfile(userId: string, profile: UserProfile): Promise<void> {
    const path = `users/${userId}/private/profile`;
    const ref = doc(db, 'users', userId, 'private', 'profile');
    const validWeight =
      typeof profile.weightKg === 'number' &&
      Number.isFinite(profile.weightKg) &&
      profile.weightKg >= 20 &&
      profile.weightKg <= 350
        ? Math.round(profile.weightKg * 10) / 10
        : undefined;
    const validHeight =
      typeof profile.heightCm === 'number' &&
      Number.isFinite(profile.heightCm) &&
      profile.heightCm >= 80 &&
      profile.heightCm <= 260
        ? Math.round(profile.heightCm * 10) / 10
        : undefined;
    const validGender =
      typeof profile.gender === 'string' && VALID_GENDERS.has(profile.gender)
        ? profile.gender
        : undefined;
    const onboardingCompleted =
      typeof profile.onboardingCompleted === 'boolean' ? profile.onboardingCompleted : undefined;

    const payload = stripUndefined({
      userId,
      displayName: (profile.displayName || '').trim().slice(0, 100) || 'Athlete',
      email: (profile.email || '').trim().slice(0, 160),
      age: Math.min(100, Math.max(13, Math.round(Number(profile.age) || 26))),
      weightKg: validWeight,
      heightCm: validHeight,
      gender: validGender,
      onboardingCompleted,
      experience: profile.experience,
      equipment: (profile.equipment || ['none']).slice(0, 12).map((e) => String(e).slice(0, 40)),
      preferredDaysPerWeek: Math.min(7, Math.max(1, Math.round(profile.preferredDaysPerWeek || 3))),
      preferredMinutesPerDay: Math.min(
        180,
        Math.max(10, Math.round(profile.preferredMinutesPerDay || 25)),
      ),
      language: (profile.language || 'English').slice(0, 20),
      units: profile.units,
      theme: profile.theme,
      activeGoals: (profile.activeGoals || []).slice(0, 8),
      photoAssessmentConsent: Boolean(profile.photoAssessmentConsent),
      updatedAt: serverTimestamp(),
    });
    try {
      const existing = await getDoc(ref);
      if (existing.exists()) {
        const updatePayload: Record<string, unknown> = {
          displayName: payload.displayName,
          email: payload.email,
          age: payload.age,
          weightKg: validWeight !== undefined ? validWeight : deleteField(),
          heightCm: validHeight !== undefined ? validHeight : deleteField(),
          gender: validGender !== undefined ? validGender : deleteField(),
          experience: payload.experience,
          equipment: payload.equipment,
          preferredDaysPerWeek: payload.preferredDaysPerWeek,
          preferredMinutesPerDay: payload.preferredMinutesPerDay,
          language: payload.language,
          units: payload.units,
          theme: payload.theme,
          activeGoals: payload.activeGoals,
          photoAssessmentConsent: payload.photoAssessmentConsent,
          updatedAt: serverTimestamp(),
        };
        if (onboardingCompleted !== undefined) {
          updatePayload.onboardingCompleted = onboardingCompleted;
        }
        await updateDoc(ref, updatePayload);
      } else {
        await setDoc(ref, payload);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  },

  async loadAssessments(userId: string): Promise<AssessmentRecord[]> {
    const path = `users/${userId}/assessments`;
    try {
      const q = query(
        collection(db, 'users', userId, 'assessments'),
        where('userId', '==', userId),
        orderBy('createdAt', 'desc'),
        limit(100),
      );
      const snap = await getDocs(q);
      return snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          goalId: d.goalId,
          durationMonths: d.durationMonths as AssessmentRecord['durationMonths'],
          answers: (d.answers && typeof d.answers === 'object' ? d.answers : {}) as AssessmentRecord['answers'],
          createdAt: toIsoString(d.createdAt),
        } as AssessmentRecord;
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  },

  async saveAssessment(userId: string, record: AssessmentRecord): Promise<void> {
    const id = sanitizeDocId(record.id);
    const path = `users/${userId}/assessments/${id}`;
    const ref = doc(db, 'users', userId, 'assessments', id);
    try {
      // Idempotent guard: assessments are immutable once created per firestore.rules
      const existing = await getDoc(ref);
      if (existing.exists()) return;
      await setDoc(ref, {
        userId,
        goalId: record.goalId,
        durationMonths: record.durationMonths,
        answers: sanitizeAnswers(record.answers),
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  },

  async loadPlans(userId: string): Promise<TrainingPlan[]> {
    const path = `users/${userId}/plans`;
    try {
      const q = query(
        collection(db, 'users', userId, 'plans'),
        where('userId', '==', userId),
        orderBy('createdAt', 'desc'),
        limit(24),
      );
      const snap = await getDocs(q);
      return snap.docs.map((docSnap) => {
        const d = docSnap.data();
        const loadedWeeks = Array.isArray(d.weeks) ? d.weeks : [];
        const createdIso = toIsoString(d.createdAt);
        const firstScheduled = loadedWeeks[0]?.days?.[0]?.scheduledDate;
        const derivedDays = Array.isArray(loadedWeeks[0]?.days)
          ? loadedWeeks[0].days.length
          : undefined;
        const progList = Array.isArray(d.progressionCriteria)
          ? d.progressionCriteria.map(String)
          : [];
        return {
          id: docSnap.id,
          goalId: d.goalId,
          goalTitle: String(d.goalTitle || ''),
          planTitle: String(d.planTitle || ''),
          durationMonths: d.durationMonths as TrainingPlan['durationMonths'],
          startDate: typeof firstScheduled === 'string' ? firstScheduled : createdIso.slice(0, 10),
          daysPerWeek: derivedDays,
          progressionStrategy: progList[0],
          summary: String(d.summary || ''),
          objectives: Array.isArray(d.objectives) ? d.objectives.map(String) : [],
          recoveryConsiderations: Array.isArray(d.recoveryConsiderations)
            ? d.recoveryConsiderations.map(String)
            : [],
          progressionCriteria: progList,
          safetyCaveat: String(d.safetyCaveat || ''),
          checkpoints: Array.isArray(d.checkpoints) ? d.checkpoints : [],
          weeks: loadedWeeks,
          source: d.source === 'ai' ? 'ai' : 'local_engine',
          status: (d.status as TrainingPlan['status']) || 'active',
          createdAt: createdIso,
          updatedAt: toIsoString(d.updatedAt),
        } as TrainingPlan;
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  },

  async savePlan(userId: string, plan: TrainingPlan): Promise<void> {
    const id = sanitizeDocId(plan.id);
    const path = `users/${userId}/plans/${id}`;
    const ref = doc(db, 'users', userId, 'plans', id);
    const cleanWeeks = stripUndefined(plan.weeks.slice(0, 12));
    try {
      const existing = await getDoc(ref);
      if (existing.exists()) {
        // firestore.rules enforces existing().status != 'completed' on update
        const existingData = existing.data();
        if (existingData.status === 'completed') return;
        const existingWeeks = Array.isArray(existingData.weeks)
          ? (existingData.weeks as TrainingPlan['weeks'])
          : [];
        const safeWeeks =
          existingWeeks.length > 0
            ? mergePlanWeeksSafely(existingWeeks, plan.weeks).weeks
            : plan.weeks;
        const isWeeklyPushup =
          plan.goalId === 'pushups' &&
          safeWeeks.some((w) => w.adaptivePushup?.version === 2 || w.days.some((d) => d.isWeeklyTest));
        const isWeeklyPullup =
          plan.goalId === 'pullups' &&
          safeWeeks.some((w) => w.adaptivePullup?.version === 2 || w.days.some((d) => d.isWeeklyTest));
        const isWeeklyAdaptive = isWeeklyPushup || isWeeklyPullup;
        const allDone =
          safeWeeks.length > 0 &&
          (!isWeeklyAdaptive || safeWeeks.length >= 4) &&
          safeWeeks.every((w) => w.days.every((d) => d.completed || d.testSkipped));
        await updateDoc(ref, {
          status: allDone ? 'completed' : plan.status,
          weeks: stripUndefined(safeWeeks.slice(0, 12)),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, stripUndefined({
          userId,
          goalId: plan.goalId,
          goalTitle: (plan.goalTitle || '').slice(0, 100),
          planTitle: (plan.planTitle || '').slice(0, 160),
          durationMonths: plan.durationMonths,
          summary: (plan.summary || '').slice(0, 1200),
          safetyCaveat: (plan.safetyCaveat || '').slice(0, 800),
          source: plan.source,
          status: plan.status,
          objectives: (plan.objectives || []).slice(0, 10),
          recoveryConsiderations: (plan.recoveryConsiderations || []).slice(0, 10),
          progressionCriteria: (plan.progressionCriteria || []).slice(0, 10),
          checkpoints: (plan.checkpoints || []).slice(0, 6),
          weeks: cleanWeeks,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }));
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  },

  async deletePlan(userId: string, planId: string): Promise<void> {
    const id = sanitizeDocId(planId);
    const path = `users/${userId}/plans/${id}`;
    try {
      await deleteDoc(doc(db, 'users', userId, 'plans', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  },

  async loadWorkouts(userId: string): Promise<WorkoutLog[]> {
    const path = `users/${userId}/workouts`;
    try {
      const q = query(
        collection(db, 'users', userId, 'workouts'),
        where('userId', '==', userId),
        orderBy('createdAt', 'desc'),
        limit(100),
      );
      const snap = await getDocs(q);
      return snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          goalId: d.goalId,
          planId: String(d.planId),
          weekNumber: Number(d.weekNumber || 1),
          dayId: String(d.dayId),
          dayTitle: String(d.dayTitle),
          durationSeconds: Number(d.durationSeconds || 0),
          exercises: Array.isArray(d.exercises) ? d.exercises : [],
          feedback: d.feedback,
          adaptation: d.adaptation || undefined,
          bestNumericRep: typeof d.bestNumericRep === 'number' ? d.bestNumericRep : undefined,
          createdAt: toIsoString(d.createdAt),
        } as WorkoutLog;
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  },

  async addWorkout(userId: string, log: WorkoutLog): Promise<void> {
    const id = sanitizeDocId(log.id);
    const path = `users/${userId}/workouts/${id}`;
    const ref = doc(db, 'users', userId, 'workouts', id);
    try {
      // Idempotent guard: prevents duplicate workout records & permission-denied on retry
      const existing = await getDoc(ref);
      if (existing.exists()) return;

      const payload: Record<string, unknown> = {
        userId,
        goalId: log.goalId,
        planId: sanitizeDocId(log.planId),
        weekNumber: Math.min(12, Math.max(1, Math.round(log.weekNumber))),
        dayId: (log.dayId || '').slice(0, 128),
        dayTitle: (log.dayTitle || '').slice(0, 160),
        durationSeconds: Math.min(28800, Math.max(0, Math.round(log.durationSeconds))),
        exercises: stripUndefined((log.exercises || []).slice(0, 16)),
        feedback: stripUndefined({
          completedAsPlanned: Boolean(log.feedback.completedAsPlanned),
          difficultyRpe: log.feedback.difficultyRpe,
          techniqueQuality: log.feedback.techniqueQuality,
          recoveryState: log.feedback.recoveryState,
          painReported: Boolean(log.feedback.painReported),
          painNotes: (log.feedback.painNotes || '').slice(0, 400),
          ...(log.feedback.completionStatus ? { completionStatus: log.feedback.completionStatus } : {}),
          ...(typeof log.feedback.programDay === 'number' && Number.isFinite(log.feedback.programDay)
            ? { programDay: Math.max(1, Math.min(120, Math.round(log.feedback.programDay))) }
            : {}),
          ...(log.feedback.recordSource ? { recordSource: log.feedback.recordSource } : {}),
          ...(log.feedback.completedAt ? { completedAt: log.feedback.completedAt.slice(0, 40) } : {}),
        }),
        createdAt: serverTimestamp(),
      };
      if (log.adaptation) {
        payload.adaptation = stripUndefined({
          headline: (log.adaptation.headline || '').slice(0, 160),
          explanation: (log.adaptation.explanation || '').slice(0, 800),
          adjustmentType: log.adaptation.adjustmentType,
          nextSessionGuidance: (log.adaptation.nextSessionGuidance || '').slice(0, 600),
          recommendedChanges: (log.adaptation.recommendedChanges || []).slice(0, 6),
          seekProfessionalAdvice: Boolean(log.adaptation.seekProfessionalAdvice),
          source: log.adaptation.source,
          ...(log.adaptation.status ? { status: log.adaptation.status } : {}),
          ...(log.adaptation.targetDayId ? { targetDayId: log.adaptation.targetDayId.slice(0, 128) } : {}),
          ...(log.adaptation.decidedAt ? { decidedAt: log.adaptation.decidedAt.slice(0, 40) } : {}),
        });
      }
      if (typeof log.bestNumericRep === 'number' && Number.isFinite(log.bestNumericRep)) {
        payload.bestNumericRep = Math.min(1000, Math.max(0, log.bestNumericRep));
      }
      await setDoc(ref, payload);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  },

  async loadNotifications(userId: string): Promise<CoachingNotification[]> {
    const path = `users/${userId}/notifications`;
    try {
      const q = query(
        collection(db, 'users', userId, 'notifications'),
        where('userId', '==', userId),
        orderBy('createdAt', 'desc'),
        limit(30),
      );
      const snap = await getDocs(q);
      return snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          goalId: d.goalId || undefined,
          title: String(d.title || ''),
          body: String(d.body || ''),
          kind: (d.kind as CoachingNotification['kind']) || 'system',
          read: Boolean(d.read),
          createdAt: toIsoString(d.createdAt),
        };
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  },

  async addNotification(userId: string, item: CoachingNotification): Promise<void> {
    const id = sanitizeDocId(item.id);
    const path = `users/${userId}/notifications/${id}`;
    const ref = doc(db, 'users', userId, 'notifications', id);
    try {
      const existing = await getDoc(ref);
      if (existing.exists()) return;
      const payload: Record<string, unknown> = {
        userId,
        title: (item.title || '').slice(0, 140),
        body: (item.body || '').slice(0, 800),
        kind: item.kind,
        read: Boolean(item.read),
        createdAt: serverTimestamp(),
      };
      if (item.goalId) payload.goalId = item.goalId;
      await setDoc(ref, payload);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  },

  async markNotificationRead(userId: string, notificationId: string): Promise<void> {
    const id = sanitizeDocId(notificationId);
    const path = `users/${userId}/notifications/${id}`;
    const ref = doc(db, 'users', userId, 'notifications', id);
    try {
      const existing = await getDoc(ref);
      if (!existing.exists()) return;
      await updateDoc(ref, { read: true });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  },

  async clearAllUserData(userId: string): Promise<void> {
    const subcollections = ['plans', 'workouts', 'assessments', 'notifications'] as const;
    for (const sub of subcollections) {
      const path = `users/${userId}/${sub}`;
      try {
        const q = query(
          collection(db, 'users', userId, sub),
          where('userId', '==', userId),
          limit(200),
        );
        const snap = await getDocs(q);
        for (const d of snap.docs) {
          await deleteDoc(d.ref);
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
    }
    try {
      await deleteDoc(doc(db, 'users', userId, 'private', 'profile'));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `users/${userId}/private/profile`);
    }
  },
};
