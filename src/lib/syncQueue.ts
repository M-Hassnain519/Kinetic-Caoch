import type {
  AssessmentRecord,
  CoachingNotification,
  TrainingPlan,
  UserProfile,
  WorkoutLog,
} from '../types/fitness';
import { computeBackoffMs, isRetryableSyncError, sanitizeDocId } from './syncEngine';

export type SyncOperation =
  | {
      opId: string;
      type: 'profile_save';
      entityId: 'profile';
      payload: UserProfile;
      attempts: number;
      nextRetryAt: number;
      lastError?: string;
      createdAt: number;
    }
  | {
      opId: string;
      type: 'assessment_save';
      entityId: string;
      payload: AssessmentRecord;
      attempts: number;
      nextRetryAt: number;
      lastError?: string;
      createdAt: number;
    }
  | {
      opId: string;
      type: 'plan_save';
      entityId: string;
      payload: TrainingPlan;
      attempts: number;
      nextRetryAt: number;
      lastError?: string;
      createdAt: number;
    }
  | {
      opId: string;
      type: 'plan_delete';
      entityId: string;
      payload: { planId: string };
      attempts: number;
      nextRetryAt: number;
      lastError?: string;
      createdAt: number;
    }
  | {
      opId: string;
      type: 'workout_add';
      entityId: string;
      payload: WorkoutLog;
      attempts: number;
      nextRetryAt: number;
      lastError?: string;
      createdAt: number;
    }
  | {
      opId: string;
      type: 'notification_add';
      entityId: string;
      payload: CoachingNotification;
      attempts: number;
      nextRetryAt: number;
      lastError?: string;
      createdAt: number;
    }
  | {
      opId: string;
      type: 'notification_read';
      entityId: string;
      payload: { notificationId: string };
      attempts: number;
      nextRetryAt: number;
      lastError?: string;
      createdAt: number;
    };

export type NewSyncOpInput =
  | { type: 'profile_save'; entityId: 'profile'; payload: UserProfile }
  | { type: 'assessment_save'; entityId: string; payload: AssessmentRecord }
  | { type: 'plan_save'; entityId: string; payload: TrainingPlan }
  | { type: 'plan_delete'; entityId: string; payload: { planId: string } }
  | { type: 'workout_add'; entityId: string; payload: WorkoutLog }
  | { type: 'notification_add'; entityId: string; payload: CoachingNotification }
  | { type: 'notification_read'; entityId: string; payload: { notificationId: string } };

/**
 * Adds a write operation to the queue while coalescing redundant updates:
 * - Multiple profile saves collapse to the newest snapshot.
 * - Multiple plan saves for the same planId collapse to the newest snapshot.
 * - A plan delete cancels any pending save for the same planId.
 * - Workouts & assessments deduplicate strictly by sanitized entityId.
 */
export function enqueueSyncOp(
  queue: SyncOperation[],
  input: NewSyncOpInput,
  now = Date.now(),
): SyncOperation[] {
  const entityId = sanitizeDocId(input.entityId);
  const opId = `${input.type}:${entityId}`;

  if (input.type === 'plan_delete') {
    const filtered = queue.filter(
      (item) => !(item.type === 'plan_save' && sanitizeDocId(item.entityId) === entityId) && item.opId !== opId,
    );
    return [
      ...filtered,
      {
        opId,
        type: 'plan_delete',
        entityId,
        payload: { planId: entityId },
        attempts: 0,
        nextRetryAt: now,
        createdAt: now,
      },
    ];
  }

  if (input.type === 'plan_save') {
    // If a delete for this plan is already queued, don't resurrect it
    if (queue.some((item) => item.type === 'plan_delete' && sanitizeDocId(item.entityId) === entityId)) {
      return queue;
    }
    const existingIdx = queue.findIndex((item) => item.opId === opId);
    const nextOp: SyncOperation = {
      opId,
      type: 'plan_save',
      entityId,
      payload: { ...input.payload, id: entityId },
      attempts: 0,
      nextRetryAt: now,
      createdAt: now,
    };
    if (existingIdx >= 0) {
      const copy = [...queue];
      copy[existingIdx] = nextOp;
      return copy;
    }
    return [...queue, nextOp];
  }

  if (input.type === 'profile_save') {
    const existingIdx = queue.findIndex((item) => item.type === 'profile_save');
    const nextOp: SyncOperation = {
      opId: 'profile_save:profile',
      type: 'profile_save',
      entityId: 'profile',
      payload: input.payload,
      attempts: 0,
      nextRetryAt: now,
      createdAt: now,
    };
    if (existingIdx >= 0) {
      const copy = [...queue];
      copy[existingIdx] = nextOp;
      return copy;
    }
    return [...queue, nextOp];
  }

  // Idempotent append operations: workout_add, assessment_save, notification_add, notification_read
  if (queue.some((item) => item.opId === opId)) {
    return queue;
  }

  return [
    ...queue,
    {
      ...input,
      opId,
      entityId,
      attempts: 0,
      nextRetryAt: now,
      createdAt: now,
    } as SyncOperation,
  ];
}

export interface FlushQueueResult {
  remaining: SyncOperation[];
  succeededCount: number;
  failedCount: number;
  permanentError: string | null;
  nextRetryDelayMs: number | null;
}

/**
 * Processes due operations in FIFO order using the provided executor.
 * Never discards failed operations — keeps them in `remaining` with exponential backoff.
 */
export async function flushSyncQueue(
  queue: SyncOperation[],
  executor: (op: SyncOperation) => Promise<void>,
  options: { now?: number; forceAll?: boolean } = {},
): Promise<FlushQueueResult> {
  const now = options.now ?? Date.now();
  const remaining: SyncOperation[] = [];
  let succeededCount = 0;
  let failedCount = 0;
  let permanentError: string | null = null;
  let hitTransientNetworkError = false;
  let backoffUntil: number | null = null;

  for (let i = 0; i < queue.length; i++) {
    const op = queue[i];
    if (!options.forceAll && op.nextRetryAt > now) {
      remaining.push(op);
      continue;
    }
    if (hitTransientNetworkError) {
      // Preserve FIFO order and avoid hammering a dead network connection
      remaining.push({
        ...op,
        nextRetryAt: backoffUntil !== null ? Math.max(op.nextRetryAt, backoffUntil) : op.nextRetryAt,
      });
      continue;
    }

    try {
      await executor(op);
      succeededCount += 1;
    } catch (error) {
      failedCount += 1;
      const errMsg = error instanceof Error ? error.message : String(error);
      const retryable = isRetryableSyncError(error);
      const attempts = op.attempts + 1;

      if (!retryable) {
        permanentError = errMsg;
        // Retain failed write with long backoff so data is never silently dropped
        remaining.push({
          ...op,
          attempts,
          nextRetryAt: now + 300_000,
          lastError: errMsg,
        });
      } else {
        hitTransientNetworkError = true;
        backoffUntil = now + computeBackoffMs(attempts);
        remaining.push({
          ...op,
          attempts,
          nextRetryAt: backoffUntil,
          lastError: errMsg,
        });
      }
    }
  }

  let nextRetryDelayMs: number | null = null;
  if (remaining.length > 0 && !permanentError) {
    const earliest = Math.min(...remaining.map((op) => op.nextRetryAt));
    nextRetryDelayMs = Math.max(1_000, earliest - now);
  }

  return {
    remaining,
    succeededCount,
    failedCount,
    permanentError,
    nextRetryDelayMs,
  };
}
