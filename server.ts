import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const APP_VERSION = process.env.npm_package_version || '1.0.0';
const AI_MODEL = 'gemini-3.5-flash-lite';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey.trim().length < 8) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
      timeout: 55_000,
    },
  });
}

// Simple bounded in-memory rate limiter for AI endpoints
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQ = 18;

function aiRateLimit(req: Request, res: Response, next: NextFunction): void {
  const ip =
    (typeof req.headers['x-forwarded-for'] === 'string'
      ? req.headers['x-forwarded-for'].split(',')[0]?.trim()
      : undefined) ||
    req.socket.remoteAddress ||
    'unknown';
  const now = Date.now();
  const entry = rateBuckets.get(ip);
  if (!entry || now > entry.resetAt) {
    if (rateBuckets.size > 5000) rateBuckets.clear();
    rateBuckets.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    next();
    return;
  }
  if (entry.count >= RATE_MAX_REQ) {
    res.status(429).json({
      error: 'Too many coaching requests. Please wait a minute and try again.',
    });
    return;
  }
  entry.count += 1;
  next();
}

const GoalIdSchema = z.enum([
  'pushups',
  'pullups',
  'lower_body',
  'core',
  'knee_alignment',
  'carrying_angle',
  'flat_feet',
  'mobility',
]);

const DifficultySchema = z.enum(['beginner', 'normal', 'challenging']);

const REP_BENCHMARK_GOALS = new Set(['pushups', 'pullups', 'lower_body', 'core']);
const FUNCTIONAL_SUPPORT_EXERCISE_IDS: Record<string, Set<string>> = {
  // Lower-limb strength, hip/knee control, balance, and functional movement
  knee_alignment: new Set([
    'bodyweight-squat',
    'glute-bridge',
    'side-lying-clamshell',
    'wall-sit',
    'spanish-tempo-hinge',
    'split-squat',
  ]),
  // Upper-limb strength, shoulder and arm function, and mobility
  carrying_angle: new Set([
    'scapular-pushup',
    'wall-pushup',
    'doorway-towel-row',
    'carrying-angle-grip-check',
    'thoracic-open-book',
    'bird-dog',
  ]),
  // Foot and ankle strength, balance, and functional support
  flat_feet: new Set([
    'short-foot-doming',
    'toe-yoga',
    'calf-raise',
    'half-kneeling-hip-ankle',
    'standing-march',
    'glute-bridge-march',
  ]),
};

const PUSHUP_APPROVED_WARMUP_IDS = new Set([
  'wrist-circles-stretch',
  'arm-circles',
  'arm-crossovers',
  'scapular-pushup',
  'incline-pushup',
  'knee-pushup',
]);

const PUSHUP_APPROVED_MAIN_IDS = new Set([
  'strict-pushup',
  'diamond-pushup',
  'decline-pushup',
  'pause-pushup',
  'pike-pushup',
]);

const PUSHUP_APPROVED_EXERCISE_IDS = new Set([
  ...PUSHUP_APPROVED_WARMUP_IDS,
  ...PUSHUP_APPROVED_MAIN_IDS,
]);

const PUSHUP_ADVANCED_MAIN_IDS = new Set([
  'diamond-pushup',
  'pike-pushup',
  'decline-pushup',
]);

const PULLUP_APPROVED_WARMUP_IDS = new Set([
  'arm-swings',
  'shoulder-shrugs',
  'short-dead-hang',
]);

const PULLUP_APPROVED_MAIN_IDS = new Set([
  'strict-pullup',
  'negative-pullup',
  'dead-hang',
  'top-hold-pullup',
  'pause-negatives',
  'explosive-pullup',
]);

const PULLUP_APPROVED_EXERCISE_IDS = new Set([
  ...PULLUP_APPROVED_WARMUP_IDS,
  ...PULLUP_APPROVED_MAIN_IDS,
]);

const PULLUP_ADVANCED_MAIN_IDS = new Set([
  'explosive-pullup',
]);
const PULLUP_ADVANCED_MIN_STRICT_REPS = 8;

const GeneratePlanRequestSchema = z
  .object({
    goalId: GoalIdSchema,
    goalTitle: z.string().min(2).max(100),
    durationMonths: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    totalDays: z.union([z.literal(30), z.literal(60), z.literal(90)]).optional(),
    difficulty: DifficultySchema.optional(),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    profile: z.object({
      age: z.number().int().min(13).max(100),
      experience: z.enum(['beginner', 'intermediate', 'advanced']),
      equipment: z.array(z.string().max(40)).max(12),
      units: z.enum(['metric', 'imperial']).optional(),
      weightKg: z.number().min(20).max(350).optional(),
      heightCm: z.number().min(80).max(260).optional(),
      gender: z.enum(['female', 'male', 'non_binary', 'prefer_not_to_say']).optional(),
    }),
    assessment: z.record(
      z.string(),
      z.union([
        z.string().max(600),
        z.number(),
        z.boolean(),
        z.array(z.string().max(80)).max(12),
      ]),
    ),
    availableExercises: z
      .array(
        z.object({
          id: z.string().max(80),
          name: z.string().max(120),
          equipment: z.string().max(80),
          requiredEquipment: z.array(z.string().max(40)).max(6).optional(),
          difficulty: z.enum(['beginner', 'intermediate', 'advanced']),
          category: z.string().max(40).optional(),
          movementPattern: z.string().max(40).optional(),
          prescriptionMode: z.enum(['reps', 'time', 'distance']).optional(),
          recommendedRestSeconds: z.number().int().min(15).max(240).optional(),
        }),
      )
      .min(1)
      .max(40),
  })
  .superRefine((data, ctx) => {
    const programKey =
      typeof data.assessment.programKey === 'string' ? data.assessment.programKey : '';
    const isPushupGoal = data.goalId === 'pushups' && programKey !== 'full_body';
    const isPullupGoal = data.goalId === 'pullups' && programKey !== 'full_body';
    const isAdaptiveWeeklyGoal = isPushupGoal || isPullupGoal;

    if (isPushupGoal && data.durationMonths !== 1) {
      ctx.addIssue({
        code: 'custom',
        message: 'Push-ups programme is strictly 30 Days / 4 Weeks (1 month only).',
      });
    }
    if (isPullupGoal && data.durationMonths !== 1) {
      ctx.addIssue({
        code: 'custom',
        message: 'Pull-ups programme is strictly 30 Days / 4 Weeks (1 month only).',
      });
    }

    if (!isAdaptiveWeeklyGoal) {
      const days = Number(data.assessment.daysPerWeek);
      if (!Number.isInteger(days) || days < 2 || days > 5) {
        ctx.addIssue({
          code: 'custom',
          message: 'Training days per week must be selected (2–5 days).',
        });
      }
    }
    const mins = Number(data.assessment.minutesPerDay);
    if (!Number.isFinite(mins) || mins < 10 || mins > 120) {
      ctx.addIssue({
        code: 'custom',
        message: 'Session time availability must be selected.',
      });
    }

    if (programKey === 'full_body') {
      for (const k of ['currentPushups', 'currentSquats', 'plankSeconds'] as const) {
        const val = data.assessment[k];
        if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) {
          ctx.addIssue({
            code: 'custom',
            message: 'Push-up, squat, and plank baselines are required for Full Body Workout.',
          });
          break;
        }
      }
    } else if (REP_BENCHMARK_GOALS.has(data.goalId)) {
      const current = data.assessment.currentMaxReps;
      if (typeof current !== 'number' || !Number.isFinite(current) || current < 0) {
        ctx.addIssue({
          code: 'custom',
          message: 'Current ability benchmark is required for this goal.',
        });
      }
    }
    if (data.goalId === 'mobility') {
      const tight = data.assessment.tightAreas;
      if (!Array.isArray(tight) || tight.length === 0) {
        ctx.addIssue({
          code: 'custom',
          message: 'Select at least one restricted area for Mobility.',
        });
      }
    }
    if (isPushupGoal) {
      const targetReps = Number(data.assessment.targetReps);
      const targetStr =
        typeof data.assessment.targetPerformance === 'string'
          ? data.assessment.targetPerformance.trim()
          : '';
      if ((!Number.isFinite(targetReps) || targetReps < 1) && targetStr.length < 2) {
        ctx.addIssue({
          code: 'custom',
          message: 'Please provide your target consecutive strict push-ups.',
        });
      }
    } else if (isPullupGoal) {
      const targetReps = Number(data.assessment.targetReps);
      const targetStr =
        typeof data.assessment.targetPerformance === 'string'
          ? data.assessment.targetPerformance.trim()
          : '';
      if ((!Number.isFinite(targetReps) || targetReps < 1) && targetStr.length < 2) {
        ctx.addIssue({
          code: 'custom',
          message: 'Please provide your target consecutive strict pull-ups.',
        });
      }
    } else {
      const target = data.assessment.targetPerformance;
      if (typeof target !== 'string' || target.trim().length < 2) {
        ctx.addIssue({
          code: 'custom',
          message: 'Please provide your target focus before generating a plan.',
        });
      }
    }
  });

const AdaptHistorySummarySchema = z.object({
  previousWorkoutsCount: z.number().int().min(0).max(500),
  recentSessions: z
    .array(
      z.object({
        date: z.string().max(20),
        dayTitle: z.string().max(100),
        status: z.enum(['completed', 'partial', 'modified']),
        difficultyRpe: z.number().int().min(1).max(10),
        techniqueQuality: z.enum(['strict', 'mostly_good', 'fatigued_form', 'struggled']),
        recoveryState: z.enum(['fresh', 'normal', 'sore', 'fatigued']),
        painReported: z.boolean(),
        completedSets: z.number().int().min(0).max(100),
        totalSets: z.number().int().min(0).max(100),
        skippedCount: z.number().int().min(0).max(30),
        highlights: z.array(z.string().max(160)).max(6),
      }),
    )
    .max(8),
  personalBests: z
    .array(
      z.object({
        name: z.string().max(100),
        metricType: z.enum(['reps', 'time', 'distance']),
        value: z.number().min(0).max(5000),
        unit: z.string().max(20),
      }),
    )
    .max(10),
  reassessments: z
    .array(
      z.object({
        date: z.string().max(20),
        summary: z.string().max(220),
      }),
    )
    .max(6),
  consistency: z.object({
    last14DaysLogged: z.number().int().min(0).max(60),
    last28DaysLogged: z.number().int().min(0).max(120),
    partialSessionsRecent: z.number().int().min(0).max(20),
    missedSessionsEstimated: z.number().int().min(0).max(120),
  }),
});

const AdaptSessionRequestSchema = z.object({
  goalId: GoalIdSchema,
  goalTitle: z.string().min(2).max(100),
  planTitle: z.string().min(2).max(140),
  difficulty: DifficultySchema.optional(),
  equipment: z.array(z.string().max(40)).max(16).optional(),
  allowedExerciseIds: z.array(z.string().max(80)).max(60).optional(),
  completedSession: z.object({
    dayTitle: z.string().max(140),
    completedAsPlanned: z.boolean(),
    completionStatus: z.enum(['completed', 'partial', 'modified']).optional(),
    difficultyRpe: z.number().int().min(1).max(10),
    techniqueQuality: z.enum(['strict', 'mostly_good', 'fatigued_form', 'struggled']),
    recoveryState: z.enum(['fresh', 'normal', 'sore', 'fatigued']),
    painReported: z.boolean(),
    painNotes: z.string().max(500).optional(),
    exercises: z
      .array(
        z.object({
          name: z.string().max(120),
          targetSets: z.number().int().min(1).max(12),
          completedSets: z.number().int().min(0).max(12),
          targetReps: z.string().max(40),
          actualReps: z.string().max(80),
        }),
      )
      .min(1)
      .max(15),
  }),
  historySummary: AdaptHistorySummarySchema.optional(),
  nextSession: z
    .object({
      id: z.string().max(80),
      title: z.string().max(140),
      exercises: z
        .array(
          z.object({
            exerciseId: z.string().max(80),
            name: z.string().max(120),
            sets: z.number().int().min(1).max(10),
            reps: z.string().max(40),
            restSeconds: z.number().int().min(15).max(300),
          }),
        )
        .max(12),
    })
    .nullable(),
});

const AdaptSessionResponseSchema = z.object({
  headline: z.string().min(3).max(160),
  explanation: z.string().min(8).max(800),
  adjustmentType: z.enum([
    'progress',
    'maintain',
    'deload',
    'modify_for_recovery',
    'safety_pause',
  ]),
  nextSessionGuidance: z.string().min(4).max(600),
  recommendedChanges: z
    .array(
      z.object({
        exerciseId: z.string().min(1).max(80),
        newSets: z.number().int().min(1).max(6),
        newReps: z.string().min(1).max(60),
        newRestSeconds: z.number().int().min(15).max(240),
        reason: z.string().min(3).max(300),
      }),
    )
    .max(8),
  seekProfessionalAdvice: z.boolean(),
});

const MONTH_BLOCK_SCHEMA = {
  type: 'object',
  properties: {
    planTitle: { type: 'string' },
    summary: { type: 'string' },
    objectives: { type: 'array', items: { type: 'string' } },
    recoveryConsiderations: { type: 'array', items: { type: 'string' } },
    progressionCriteria: { type: 'array', items: { type: 'string' } },
    safetyCaveat: { type: 'string' },
    checkpoint: {
      type: 'object',
      properties: {
        week: { type: 'integer' },
        label: { type: 'string' },
        guidance: { type: 'string' },
      },
      required: ['week', 'label', 'guidance'],
    },
    weeks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          weekNumber: { type: 'integer' },
          focus: { type: 'string' },
          progressionFocus: { type: 'string' },
          recoveryGuidance: { type: 'string' },
          days: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                dayNumber: { type: 'integer' },
                title: { type: 'string' },
                sessionType: {
                  type: 'string',
                  enum: ['strength', 'skill', 'mobility', 'recovery'],
                },
                estimatedMinutes: { type: 'integer' },
                coachingNote: { type: 'string' },
                exercises: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      exerciseId: { type: 'string' },
                      sets: { type: 'integer' },
                      reps: { type: 'string' },
                      restSeconds: { type: 'integer' },
                      tempoNote: { type: 'string' },
                    },
                    required: ['exerciseId', 'sets', 'reps', 'restSeconds', 'tempoNote'],
                  },
                },
              },
              required: [
                'dayNumber',
                'title',
                'sessionType',
                'estimatedMinutes',
                'coachingNote',
                'exercises',
              ],
            },
          },
        },
        required: ['weekNumber', 'focus', 'progressionFocus', 'recoveryGuidance', 'days'],
      },
    },
  },
  required: [
    'planTitle',
    'summary',
    'objectives',
    'recoveryConsiderations',
    'progressionCriteria',
    'safetyCaveat',
    'checkpoint',
    'weeks',
  ],
};

const ADAPT_JSON_SCHEMA = {
  type: 'object',
  properties: {
    headline: { type: 'string' },
    explanation: { type: 'string' },
    adjustmentType: {
      type: 'string',
      enum: ['progress', 'maintain', 'deload', 'modify_for_recovery', 'safety_pause'],
    },
    nextSessionGuidance: { type: 'string' },
    recommendedChanges: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          exerciseId: { type: 'string' },
          newSets: { type: 'integer' },
          newReps: { type: 'string' },
          newRestSeconds: { type: 'integer' },
          reason: { type: 'string' },
        },
        required: ['exerciseId', 'newSets', 'newReps', 'newRestSeconds', 'reason'],
      },
    },
    seekProfessionalAdvice: { type: 'boolean' },
  },
  required: [
    'headline',
    'explanation',
    'adjustmentType',
    'nextSessionGuidance',
    'recommendedChanges',
    'seekProfessionalAdvice',
  ],
};

const SYSTEM_COACH_INSTRUCTION = `You are Kinetic Coach, a responsible evidence-informed personal fitness and movement coach.
Strict coaching & safety rules:
1. Build realistic, progressive training for the SINGLE selected goal only. Never merge unrelated goals.
2. Distinguish actual current ability from desired target. Never assign advanced volume or daily max-effort training to a beginner.
3. Include realistic pacing and recovery guidance — never prescribe failure training every day, even on Challenging difficulty.
4. NEVER guarantee specific performance outcomes (e.g., never promise adding 10 push-ups in 30 days).
5. Medical & anatomical boundaries:
   - Never claim exercises diagnose medical conditions or structurally correct knock knees (genu valgum).
   - Never claim exercises alter natural elbow carrying angle.
   - Never guarantee exercises structurally rebuild flat feet (pes planus).
   - Always frame Knee Support, Carrying Angle, and Flat Feet as general functional strength, mobility, balance, and movement comfort.
6. Respect reported injuries/limitations, user's selected equipment, session length, difficulty, and recovery status.
7. Only select exerciseId values from the provided availableExercises list. Use simple, everyday English.`;

// Exact calendar helpers mirrored from src/lib/programDuration.ts so server.ts stays standalone for `node server.ts`.
const WEEKDAY_SLOTS: Record<number, number[]> = {
  2: [1, 4],
  3: [1, 3, 5],
  4: [1, 2, 4, 5],
  5: [1, 2, 3, 5, 6],
};

function getTargetDaysForDuration(durationMonths: 1 | 2 | 3): 30 | 60 | 90 {
  if (durationMonths === 3) return 90;
  if (durationMonths === 2) return 60;
  return 30;
}

function getStorageWeekCountForDuration(durationMonths: 1 | 2 | 3): 5 | 9 | 12 {
  if (durationMonths === 3) return 12;
  if (durationMonths === 2) return 9;
  return 5;
}

function getWeekDaySpan(durationMonths: 1 | 2 | 3, weekNumber: number): {
  startDay: number;
  endDay: number;
} {
  const totalDays = getTargetDaysForDuration(durationMonths);
  const startDay = (weekNumber - 1) * 7 + 1;
  if (durationMonths === 3 && weekNumber === 12) {
    return { startDay: 78, endDay: 90 };
  }
  return {
    startDay,
    endDay: Math.min(totalDays, startDay + 6),
  };
}

function getProgramDaysForWeekBucket(
  durationMonths: 1 | 2 | 3,
  weekNumber: number,
  daysPerWeek: number,
): number[] {
  const { startDay, endDay } = getWeekDaySpan(durationMonths, weekNumber);
  const spanLength = endDay - startDay + 1;
  const clampedPerWeek = Math.min(5, Math.max(2, Math.round(daysPerWeek)));

  if (spanLength === 7) {
    return (WEEKDAY_SLOTS[clampedPerWeek] || WEEKDAY_SLOTS[3]).map(
      (offset) => startDay + offset - 1,
    );
  }
  if (spanLength === 2) return [startDay];
  if (spanLength === 4) return clampedPerWeek >= 3 ? [startDay, startDay + 2] : [startDay];
  if (spanLength === 13) {
    const firstWeekDays = (WEEKDAY_SLOTS[clampedPerWeek] || WEEKDAY_SLOTS[3]).map(
      (offset) => startDay + offset - 1,
    );
    const tailOffsets =
      clampedPerWeek >= 4 ? [8, 10, 12] : clampedPerWeek === 3 ? [8, 11] : [9];
    const tailDays = tailOffsets
      .map((offset) => startDay + offset - 1)
      .filter((day) => day <= endDay);
    return [...firstWeekDays, ...tailDays];
  }
  const count = Math.max(1, Math.min(spanLength, Math.round((spanLength / 7) * clampedPerWeek)));
  const step = Math.max(1, Math.floor(spanLength / count));
  const days: number[] = [];
  for (let i = 0; i < count; i++) {
    const candidate = startDay + i * step;
    if (candidate <= endDay) days.push(candidate);
  }
  return days;
}

function getMonthWeekNumbers(durationMonths: 1 | 2 | 3, monthIndex: number): number[] {
  if (durationMonths === 1) return [1, 2, 3, 4, 5];
  if (durationMonths === 2) return monthIndex === 1 ? [1, 2, 3, 4] : [5, 6, 7, 8, 9];
  if (monthIndex === 1) return [1, 2, 3, 4];
  if (monthIndex === 2) return [5, 6, 7, 8];
  return [9, 10, 11, 12];
}

function addDaysIso(startIso: string, offsetDays: number): string {
  const [y, m, d] = startIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

type AllowedExerciseInput = {
  id: string;
  name: string;
  equipment: string;
  requiredEquipment?: string[];
  difficulty: 'beginner' | 'intermediate' | 'advanced';
  category?: string;
  movementPattern?: string;
  prescriptionMode?: 'reps' | 'time' | 'distance';
  recommendedRestSeconds?: number;
};

/** Defense-in-depth server-side equipment, ability & goal-specific filtering */
function filterExercisesForServer(params: {
  availableExercises: AllowedExerciseInput[];
  selectedEquipment: string[];
  goalId: string;
  programKey?: string;
  currentMaxReps?: number;
}): AllowedExerciseInput[] {
  const owned = new Set(
    (params.selectedEquipment || []).map((e) => e.trim().toLowerCase()).filter(Boolean),
  );
  const noneOnly = owned.size === 0 || (owned.size === 1 && owned.has('none'));

  let pool = params.availableExercises.filter((ex) => {
    const reqs = ex.requiredEquipment || [];
    if (reqs.length === 0) return true;
    if (noneOnly) return false;
    return reqs.every((req) => {
      const normalized = req.trim().toLowerCase();
      if (normalized === 'chair_or_bench' && ex.id === 'inverted-row') {
        return owned.has('chair_or_bench') || owned.has('low_bar_rings');
      }
      return owned.has(normalized);
    });
  });

  if (params.goalId === 'pushups' && params.programKey !== 'full_body') {
    pool = pool.filter((ex) => PUSHUP_APPROVED_EXERCISE_IDS.has(ex.id));
    const maxReps = typeof params.currentMaxReps === 'number' ? params.currentMaxReps : 0;
    if (maxReps <= 5) {
      // Beginners must build cleanly on warm-ups + incline/knee + low-rep standard/pause sets first
      pool = pool.filter((ex) => !PUSHUP_ADVANCED_MAIN_IDS.has(ex.id));
    }
    if (maxReps === 0) {
      pool = pool.filter((ex) => ex.id !== 'pause-pushup');
    }
    return pool;
  }

  if (params.goalId === 'pullups' && params.programKey !== 'full_body') {
    // New adaptive Pull-up v2 plans strictly use the 9 approved exercises (3 warm-ups + 6 main).
    // Filter from raw availableExercises before equipment stripping so bar-based exercises remain available.
    let pullupPool = params.availableExercises.filter((ex) => PULLUP_APPROVED_EXERCISE_IDS.has(ex.id));
    const maxReps = typeof params.currentMaxReps === 'number' ? params.currentMaxReps : 0;
    if (maxReps < PULLUP_ADVANCED_MIN_STRICT_REPS) {
      pullupPool = pullupPool.filter((ex) => !PULLUP_ADVANCED_MAIN_IDS.has(ex.id));
    }
    if (maxReps === 0) {
      pullupPool = pullupPool.filter((ex) => ex.id !== 'strict-pullup');
    }
    return pullupPool;
  }

  const goalSpecificSet = FUNCTIONAL_SUPPORT_EXERCISE_IDS[params.goalId];
  if (goalSpecificSet) {
    const scoped = pool.filter((ex) => goalSpecificSet.has(ex.id));
    if (scoped.length > 0) pool = scoped;
  }

  return pool;
}

interface RawMonthBlock {
  planTitle?: string;
  summary?: string;
  objectives?: string[];
  recoveryConsiderations?: string[];
  progressionCriteria?: string[];
  safetyCaveat?: string;
  checkpoint?: { week: number; label: string; guidance: string };
  weeks?: {
    weekNumber?: number;
    focus?: string;
    progressionFocus?: string;
    recoveryGuidance?: string;
    days?: {
      dayNumber?: number;
      title?: string;
      sessionType?: string;
      estimatedMinutes?: number;
      coachingNote?: string;
      exercises?: {
        exerciseId?: string;
        sets?: number;
        reps?: string;
        restSeconds?: number;
        tempoNote?: string;
      }[];
    }[];
  }[];
}

interface NormalizedWeek {
  weekNumber: number;
  focus: string;
  progressionFocus: string;
  recoveryGuidance: string;
  days: {
    dayNumber: number;
    programDay: number;
    weekDay: number;
    scheduledDate: string;
    title: string;
    sessionType: 'strength' | 'skill' | 'mobility' | 'recovery';
    estimatedMinutes: number;
    coachingNote: string;
    exercises: {
      exerciseId: string;
      sets: number;
      reps: string;
      restSeconds: number;
      tempoNote: string;
    }[];
  }[];
}

interface NormalizedMonthBlock {
  meta: RawMonthBlock;
  weeks: NormalizedWeek[];
  checkpoint: { week: number; label: string; guidance: string };
}

const VALID_SESSION_TYPES = new Set(['strength', 'skill', 'mobility', 'recovery']);

const DIFFICULTY_DIRECTIVES: Record<'beginner' | 'normal' | 'challenging', string> = {
  beginner: `Selected Difficulty: BEGINNER
- Keep working sets gentle and confidence-building (2–3 sets, comfortable reps with 2–3 reps in reserve).
- Give generous rest periods (60–105s between harder sets) and clear form cues in everyday English.
- Prefer accessible variations and gradual week-to-week jumps.`,
  normal: `Selected Difficulty: NORMAL
- Balanced steady progression (3–4 sets on primary work, 1–2 clean reps in reserve).
- Mix technique, volume, and recovery days across each week.
- Use moderate rest periods (60–90s) and gentle week-over-week progression with consolidation weeks.`,
  challenging: `Selected Difficulty: CHALLENGING
- More demanding progressions, tighter tempo control, or slightly higher weekly volume for capable users (3–4 sets, 1–2 clean reps in reserve).
- STILL NOT daily max-effort failure training! Keep recovery/consolidation days intact and respect tendon and joint recovery.`,
};

const GOAL_TRAINING_DIRECTIVES: Record<string, string> = {
  pushups: `Goal-specific 30-Day / 4-Week Push-ups Coaching Mandate:
- Act like a real personal push-up coach building EXACTLY a 30-day / 4-week programme (Weeks 1–4 main progression + closing Day 29 performance check / taper).
- Weigh ALL inputs together: currentMaxReps, targetReps, minutesPerDay, age, heightCm, weightKg, gender, and experience. NEVER use BMI alone to determine intensity or prescribe workload — consider joint recovery (e.g., extra warm-up/rest for older athletes or heavier pressing loads) alongside actual strict push-up ability.
- STRICT EXERCISE ORDER on EVERY training session:
  1) Warm-up FIRST (strictly 2–3 exercises — NEVER 4 or more! Choose from: wrist-circles-stretch [30 sec], arm-circles [30 sec], arm-crossovers [30 sec], scapular-pushup [8–10 reps], incline-pushup or knee-pushup [8–10 easy reps]). Use 15–30s rest between warm-up drills.
  2) Main Workout SECOND (2–3 exercises on non-recovery days from the allowed Main list: strict-pushup, pause-pushup, diamond-pushup, pike-pushup, decline-pushup — respecting equipment & ability!). Every non-recovery session for athletes with currentMaxReps >= 1 MUST include strict-pushup work (do NOT omit strict-pushup on Day 1!).
- ABILITY DIFFERENTIATION (CRITICAL):
  - Beginners (currentMaxReps <= 5, e.g. 3 reps -> 20 target): NO diamond-pushup, NO pike-pushup, NO decline-pushup. Lead with 2–3 warm-ups (wrist-circles-stretch, arm-circles, scapular-pushup — do not repeat knee-pushup as both warm-up and main on the same day), then main work combining submaximal strict-pushup sets (e.g. 1–3 clean reps, 3–4 sets, 75–105s rest) plus knee-pushup or incline-pushup (if chair_or_bench owned) for volume (6–10 reps, 3 sets). Never prescribe 2x3 knee push-ups to someone who can already do 3 strict push-ups!
  - Intermediate/Strong (currentMaxReps >= 15, e.g. 20 reps -> 30 target): Give meaningfully higher volume and variation! Working strict-pushup sets ~55–70% of peak (e.g. 11–14 reps progressing across W1–W4), plus pause-pushup, diamond-pushup, pike-pushup (and decline-pushup ONLY if chair_or_bench is in allowed exercises), with 45–90s structured rest.
- CLEAR DAILY PURPOSE across each week (never repeat identical days):
  - Session 1: Technique & Control
  - Session 2: Volume Build
  - Session 3: Tempo / Pause Strength
  - Session 4: Variation & Endurance (or Form Consolidation for beginners)
  - Session 5: Light Active Recovery / Mobility (lower sets, gentle warm-up + easy scapular/knee work, sessionType: "recovery")
- Include a mid-plan check-in around Week 2/Day 15 and a calm final strict-rep performance check on Day 29 with a concrete rep target (e.g., "Max clean reps (aim 6+)" — never vague labels like "Max comfortable reps").
- EXACT PRESCRIPTIONS ONLY: write exact sets, reps (e.g., "10–12 reps", "30 sec"), rest seconds, and crisp tempo cues (e.g., "2s lower, 1s pause"). Never write vague copy like "do some push-ups" or "increase gradually". Avoid daily max-effort failure sessions.`,

  pullups: `Goal-specific Pull-ups logic:
- Focus on grip endurance, shoulder-blade control, horizontal/vertical pulling strength, and steady tendon pacing.
- Respect pullAbility directly: if "hang_only" lead with dead-hang/scapular-pullup/row work; if "assisted" use band-assisted/inverted-row; if "negative" use negative-pullup/top-hold; if "strict" use strict-pullup/chin-up.
- Use deadHangSeconds to set dead-hang hold duration at ~55–75% of peak (clamped safely 10–45s in Month 1).
- Keep pulling volume strictly submaximal (50–65% of peak reps). Respect gripComfort carefully (lower sets & longer rest if "tender" or "mild_tightness").`,

  knee_support: `Goal-specific Knee Support foundation (distinct 6-exercise lower-limb programme):
- Use ONLY the provided 6 Knee Support exercises (lower-limb strength, hip/knee control, balance, and functional movement).
- Keep the standardized 6-exercise structure consistent for this goal and difficulty — adjust sets, reps, hold times, and rest periods using dailyComfort, functionalLimitations, symptoms, clinicalEvaluation, and activityHistory without removing exercises.
- When dailyComfort is "sensitive" or clinicalEvaluation is "not_yet", start gently (2–3 sets, shorter holds, +15s rest, calm non-diagnostic cues).
- Never claim to diagnose medical conditions or structurally straighten knees (genu valgum). Keep coaching cues calm and supportive.`,

  carrying_angle: `Goal-specific Carrying Angle foundation (distinct 6-exercise upper-limb programme):
- Use ONLY the provided 6 Carrying Angle exercises (upper-limb strength, shoulder and arm control, and upper-body mobility).
- Keep the standardized 6-exercise structure consistent for this goal and difficulty — adjust sets, reps, hold times, and rest periods using elbowComfort, elbowSymptoms, clinicalEvaluation, and trainingBackground without removing exercises.
- When elbowComfort is "tender" or clinicalEvaluation is "not_yet", start gently (2–3 sets, shorter holds, +15s rest).
- Natural elbow carrying angle varies between people and cannot be altered by exercise. Never claim diagnosis or structural change.`,

  flat_feet: `Goal-specific Flat Feet foundation (distinct 6-exercise foot & ankle programme):
- Use ONLY the provided 6 Flat Feet exercises (foot and ankle strength, calf control, balance, and functional support).
- Keep the standardized 6-exercise structure consistent for this goal and difficulty — adjust sets, reps, hold times, and rest periods using footComfort, footSymptoms, clinicalEvaluation, and dailyLoad without removing exercises.
- When footComfort is "sensitive" or clinicalEvaluation is "not_yet", start gently (2–3 sets, shorter holds, +15s rest).
- Never claim to diagnose pes planus or guarantee structural arch correction. Keep coaching cues calm and supportive.`,

  full_body: `Goal-specific Full Body Workout logic:
- Use currentPushups, currentSquats, and plankSeconds separately to scale push, lower-body, and core volume/holds.
- Honor trainingFocus: "balanced_strength" balances push/lower/pull/core; "stamina" uses slightly shorter rest and steady reps; "mobility_core" puts core/mobility/balance early; "joint_friendly" keeps sets conservative with generous rest.
- Design genuinely distinct balanced sessions across each week mixing Push, Pull, Lower Body, Core, Balance, and Mobility.
- Never repeat the exact same full workout list every day; let recovery days protect tired muscle groups.`,
};

function isConservativeAssessment(
  difficulty: 'beginner' | 'normal' | 'challenging',
  assessment: Record<string, unknown>,
): boolean {
  if (difficulty === 'beginner') return true;
  const grip = String(assessment.gripComfort || '').toLowerCase();
  const comfort = String(
    assessment.dailyComfort || assessment.elbowComfort || assessment.footComfort || '',
  ).toLowerCase();
  const clinical = String(assessment.clinicalEvaluation || '').toLowerCase();
  const pain = String(assessment.painOrLimitations || '').trim().toLowerCase();
  return (
    grip === 'tender' ||
    comfort === 'sensitive' ||
    comfort === 'tender' ||
    clinical === 'not_yet' ||
    (pain.length > 0 && pain !== 'none')
  );
}

function buildPersonalisationDigest(assessment: Record<string, unknown>): string {
  const fields: [string, unknown][] = [
    ['Push-up starting variation (formVariation)', assessment.formVariation],
    ['Pull-up ability (pullAbility)', assessment.pullAbility],
    ['Peak benchmark reps (currentMaxReps)', assessment.currentMaxReps],
    ['Target consecutive strict push-ups (targetReps)', assessment.targetReps],
    ['Dead hang max seconds (deadHangSeconds)', assessment.deadHangSeconds],
    ['Grip comfort (gripComfort)', assessment.gripComfort],
    ['Full-body push-ups baseline (currentPushups)', assessment.currentPushups],
    ['Full-body squats baseline (currentSquats)', assessment.currentSquats],
    ['Full-body plank hold sec (plankSeconds)', assessment.plankSeconds],
    ['Full-body focus (trainingFocus)', assessment.trainingFocus],
    ['Knee daily comfort (dailyComfort)', assessment.dailyComfort],
    ['Knee limitations (functionalLimitations)', assessment.functionalLimitations],
    ['Knee symptoms (symptoms)', assessment.symptoms],
    ['Elbow comfort (elbowComfort)', assessment.elbowComfort],
    ['Elbow symptoms (elbowSymptoms)', assessment.elbowSymptoms],
    ['Foot comfort (footComfort)', assessment.footComfort],
    ['Foot symptoms (footSymptoms)', assessment.footSymptoms],
    ['Clinical check status (clinicalEvaluation)', assessment.clinicalEvaluation],
    ['Activity / load background', assessment.activityHistory || assessment.trainingBackground || assessment.dailyLoad],
    ['Personal target (targetPerformance)', assessment.targetPerformance],
    ['Pain / limitations note (painOrLimitations)', assessment.painOrLimitations],
  ];
  return fields
    .filter(([, v]) => {
      if (v === undefined || v === null || v === '') return false;
      if (Array.isArray(v)) return v.length > 0;
      return true;
    })
    .map(([label, v]) => `- ${label}: ${Array.isArray(v) ? v.join(', ') : String(v)}`)
    .join('\n');
}

function buildPriorMonthSummary(prevBlock: NormalizedMonthBlock, monthIndex: number): string {
  const exerciseCounts = new Map<string, number>();
  const setMinMax = new Map<string, { minSets: number; maxSets: number; sampleReps: string }>();

  for (const w of prevBlock.weeks) {
    for (const d of w.days) {
      for (const ex of d.exercises) {
        exerciseCounts.set(ex.exerciseId, (exerciseCounts.get(ex.exerciseId) || 0) + 1);
        const existing = setMinMax.get(ex.exerciseId);
        if (!existing) {
          setMinMax.set(ex.exerciseId, {
            minSets: ex.sets,
            maxSets: ex.sets,
            sampleReps: ex.reps,
          });
        } else {
          existing.minSets = Math.min(existing.minSets, ex.sets);
          existing.maxSets = Math.max(existing.maxSets, ex.sets);
          existing.sampleReps = ex.reps;
        }
      }
    }
  }

  const exercisesSummary = [...exerciseCounts.entries()]
    .slice(0, 12)
    .map(([id, count]) => {
      const stats = setMinMax.get(id)!;
      return `${id} (${count}x, ${stats.minSets}-${stats.maxSets} sets, last ${stats.sampleReps})`;
    })
    .join('; ');

  const weekThemes = prevBlock.weeks
    .map((w) => `W${w.weekNumber}: ${w.focus} [${w.progressionFocus}]`)
    .join(' | ');

  const weekSignatures = prevBlock.weeks
    .map((w) => `W${w.weekNumber}:${w.days.map((d) => d.exercises.map((e) => e.exerciseId).join('+')).join('/')}`)
    .slice(-2)
    .join(' ; ');

  return `Previous Month ${monthIndex} Summary (build forward from this — do NOT repeat verbatim):
- Themes: ${weekThemes}
- Exercises used: ${exercisesSummary}
- Closing weeks pattern: ${weekSignatures}
- Checkpoint reached: ${prevBlock.checkpoint.label} — ${prevBlock.checkpoint.guidance}`;
}

function validateAndNormalizeMonthBlock(params: {
  raw: RawMonthBlock;
  durationMonths: 1 | 2 | 3;
  monthIndex: number;
  expectedWeekNumbers: number[];
  daysPerWeek: number;
  minutesPerDay: number;
  startDate: string;
  goalId: string;
  validExerciseIds: Set<string>;
  checkVariation: boolean;
  priorMonthSignature?: string;
  conservativeWorkload?: boolean;
}): NormalizedMonthBlock {
  const {
    raw,
    durationMonths,
    monthIndex,
    expectedWeekNumbers,
    daysPerWeek,
    minutesPerDay,
    startDate,
    goalId,
    validExerciseIds,
    checkVariation,
    priorMonthSignature,
    conservativeWorkload = false,
  } = params;

  const rawWeeks = Array.isArray(raw.weeks) ? raw.weeks : [];
  if (rawWeeks.length !== expectedWeekNumbers.length) {
    throw new Error(
      `Month ${monthIndex} returned ${rawWeeks.length} weeks instead of ${expectedWeekNumbers.length}.`,
    );
  }

  const targetDays = getTargetDaysForDuration(durationMonths);
  const weekExerciseSignatures: string[] = [];

  const normalizedWeeks: NormalizedWeek[] = rawWeeks.map((w, idx) => {
    const weekNumber = expectedWeekNumbers[idx];
    const expectedProgramDays = getProgramDaysForWeekBucket(
      durationMonths,
      weekNumber,
      daysPerWeek,
    );
    const rawDays = Array.isArray(w.days) ? w.days : [];
    if (rawDays.length !== expectedProgramDays.length) {
      throw new Error(
        `Week ${weekNumber} returned ${rawDays.length} sessions instead of ${expectedProgramDays.length}.`,
      );
    }

    const days = rawDays.map((d, di) => {
      const rawEx = Array.isArray(d.exercises) ? d.exercises : [];
      if (rawEx.length === 0) {
        throw new Error(`Week ${weekNumber} Session ${di + 1} contained no exercises.`);
      }

      const isPushupGoal = goalId === 'pushups';
      const maxExercisesForSession = isPushupGoal
        ? minutesPerDay <= 15
          ? 4
          : minutesPerDay <= 20
            ? 5
            : 6
        : minutesPerDay <= 20
          ? 3
          : minutesPerDay >= 40
            ? 5
            : 4;
      const capped = isPushupGoal
        ? (() => {
            const warmups = rawEx.filter((ex) =>
              PUSHUP_APPROVED_WARMUP_IDS.has(String(ex.exerciseId)),
            );
            const mains = rawEx.filter(
              (ex) => !PUSHUP_APPROVED_WARMUP_IDS.has(String(ex.exerciseId)),
            );
            // Cap warm-ups and mains separately so warm-ups can never slice off main push-up work
            const maxWarmups = minutesPerDay <= 15 ? 2 : 3;
            const maxMains = Math.max(1, maxExercisesForSession - Math.min(warmups.length, maxWarmups));
            const seenIds = new Set<string>();
            const pickUnique = (items: typeof rawEx, limit: number) => {
              const out: typeof rawEx = [];
              for (const item of items) {
                const id = String(item.exerciseId || '');
                if (!id || seenIds.has(id)) continue;
                seenIds.add(id);
                out.push(item);
                if (out.length >= limit) break;
              }
              return out;
            };
            const chosenWarmups = pickUnique(warmups, maxWarmups);
            const chosenMains = pickUnique(mains, maxMains);
            return [...chosenWarmups, ...chosenMains];
          })()
        : rawEx.slice(0, maxExercisesForSession);
      for (const ex of capped) {
        if (typeof ex.exerciseId !== 'string' || !validExerciseIds.has(ex.exerciseId)) {
          throw new Error(
            `Week ${weekNumber} Session ${di + 1} referenced unsupported or unavailable exercise "${String(ex.exerciseId || '')}".`,
          );
        }
      }

      // For Push-ups, keep warm-up exercises ordered BEFORE main exercises so every session flows safely
      const orderedExercises = isPushupGoal
        ? [
            ...capped.filter((ex) => PUSHUP_APPROVED_WARMUP_IDS.has(String(ex.exerciseId))),
            ...capped.filter((ex) => !PUSHUP_APPROVED_WARMUP_IDS.has(String(ex.exerciseId))),
          ]
        : capped;

      const programDay = expectedProgramDays[di];
      if (programDay < 1 || programDay > targetDays) {
        throw new Error(`Week ${weekNumber} Session ${di + 1} fell outside ${targetDays} days.`);
      }

      const weekDay = ((programDay - 1) % 7) + 1;
      const offsetDays = programDay - 1;
      const sessionType =
        typeof d.sessionType === 'string' && VALID_SESSION_TYPES.has(d.sessionType)
          ? (d.sessionType as 'strength' | 'skill' | 'mobility' | 'recovery')
          : 'strength';

      const maxSetsAllowed = conservativeWorkload ? 4 : 6;
      const baseMinRest = conservativeWorkload ? 45 : 20;

      return {
        dayNumber: di + 1,
        programDay,
        weekDay,
        scheduledDate: addDaysIso(startDate, offsetDays),
        title: String(d.title || `Day ${programDay} Session`).trim().slice(0, 140),
        sessionType,
        estimatedMinutes: Math.min(
          90,
          Math.max(10, Math.round(Number(d.estimatedMinutes) || minutesPerDay)),
        ),
        coachingNote: String(
          d.coachingNote || 'Focus on controlled technique and leave 1–2 clean reps in reserve.',
        )
          .trim()
          .slice(0, 420),
        exercises: orderedExercises.map((ex) => {
          const isWarmup = isPushupGoal && PUSHUP_APPROVED_WARMUP_IDS.has(String(ex.exerciseId));
          const minRestAllowed = isWarmup ? 15 : baseMinRest;
          return {
            exerciseId: String(ex.exerciseId),
            sets: Math.min(isWarmup ? 2 : maxSetsAllowed, Math.max(1, Math.round(Number(ex.sets) || (isWarmup ? 1 : 3)))),
            reps: String(ex.reps || (isWarmup ? '30 sec' : '8–10 reps')).trim().slice(0, 60),
            restSeconds: Math.min(240, Math.max(minRestAllowed, Math.round(Number(ex.restSeconds) || (isWarmup ? 20 : 60)))),
            tempoNote: String(ex.tempoNote || (isWarmup ? 'Smooth warm-up pace' : 'Controlled tempo, steady breathing'))
              .trim()
              .slice(0, 160),
          };
        }),
      };
    });

    // Reject identical workouts across every session in full weeks when exercise pool permits variety
    if (checkVariation && days.length >= 3) {
      const signatures = new Set(
        days.map((d) => d.exercises.map((e) => e.exerciseId).join(',')),
      );
      if (signatures.size < 2) {
        throw new Error(`Week ${weekNumber} repeated identical exercises on every session.`);
      }
    }

    weekExerciseSignatures.push(
      days
        .map((d) => d.exercises.map((e) => `${e.exerciseId}:${e.sets}x${e.reps}`).join(','))
        .join('|'),
    );

    return {
      weekNumber,
      focus: String(w.focus || `Week ${weekNumber} Focus`).trim().slice(0, 140),
      progressionFocus: String(
        w.progressionFocus || 'Gradual progression while keeping strict technique.',
      )
        .trim()
        .slice(0, 220),
      recoveryGuidance: String(
        w.recoveryGuidance || 'Take rest days between demanding sessions and prioritize sleep.',
      )
        .trim()
        .slice(0, 220),
      days,
    };
  });

  // Ensure Month 2/3 actually progresses rather than blindly duplicating the prior month verbatim
  if (priorMonthSignature && weekExerciseSignatures.length > 0 && checkVariation) {
    const newSig = weekExerciseSignatures[0];
    if (newSig === priorMonthSignature) {
      throw new Error(
        `Month ${monthIndex} repeated the previous month opening week verbatim without progression.`,
      );
    }
  }

  for (let i = 0; i < expectedWeekNumbers.length; i++) {
    if (normalizedWeeks[i].weekNumber !== expectedWeekNumbers[i]) {
      throw new Error(`Week ordering mismatch for ${goalId} month ${monthIndex}.`);
    }
  }

  const lastWeekNumber = expectedWeekNumbers[expectedWeekNumbers.length - 1];
  return {
    meta: raw,
    weeks: normalizedWeeks,
    checkpoint: {
      week: lastWeekNumber,
      label: String(raw.checkpoint?.label || `Month ${monthIndex} Review`).slice(0, 80),
      guidance: String(
        raw.checkpoint?.guidance ||
          'Review form consistency, comfort, and recovery before advancing.',
      ).slice(0, 280),
    },
  };
}

async function generateMonthBlockWithRetry(params: {
  ai: GoogleGenAI;
  goalId: string;
  goalTitle: string;
  durationMonths: 1 | 2 | 3;
  monthIndex: number;
  expectedWeekNumbers: number[];
  difficulty: 'beginner' | 'normal' | 'challenging';
  profile: {
    age: number;
    experience: string;
    equipment: string[];
    weightKg?: number;
    heightCm?: number;
    gender?: string;
  };
  assessment: Record<string, unknown>;
  availableExercises: AllowedExerciseInput[];
  daysPerWeek: number;
  minutesPerDay: number;
  startDate: string;
  validExerciseIds: Set<string>;
  priorMonthSummary?: string;
  priorMonthSignature?: string;
}): Promise<NormalizedMonthBlock> {
  const {
    ai,
    goalId,
    goalTitle,
    durationMonths,
    monthIndex,
    expectedWeekNumbers,
    difficulty,
    profile,
    assessment,
    availableExercises,
    daysPerWeek,
    minutesPerDay,
    startDate,
    validExerciseIds,
    priorMonthSummary,
    priorMonthSignature,
  } = params;

  const totalDays = getTargetDaysForDuration(durationMonths);
  const weekSpecLines = expectedWeekNumbers
    .map((wNum) => {
      const span = getWeekDaySpan(durationMonths, wNum);
      const sessionDays = getProgramDaysForWeekBucket(durationMonths, wNum, daysPerWeek);
      const note =
        span.endDay - span.startDay + 1 === 2
          ? ' (final 2-day closing block ending on Day 30 — make it a light wrap-up/recovery session)'
          : span.endDay - span.startDay + 1 === 4
            ? ' (final 4-day closing block ending on Day 60 — keep light & restorative)'
            : span.endDay - span.startDay + 1 === 13
              ? ' (final 13-day closing block Days 78–90 — includes week 12 training plus closing taper ending Day 90)'
              : '';
      return `  - weekNumber ${wNum}: calendar Days ${span.startDay}–${span.endDay}, MUST have EXACTLY ${sessionDays.length} sessions (dayNumber 1..${sessionDays.length}, scheduled on Days ${sessionDays.join(', ')})${note}`;
    })
    .join('\n');

  const phaseBrief =
    monthIndex === 1
      ? 'Month 1 (Foundation & Control): Establish crisp technique, sustainable volume, and steady movement confidence. Include a lighter consolidation/recovery week.'
      : monthIndex === 2
        ? 'Month 2 (Progressive Capacity): Progress clearly beyond Month 1 (modest rep, set, tempo, or variation step-ups) while keeping recovery balanced.'
        : 'Month 3 (Strength & Endurance Integration): Build on Months 1–2 with refined control, repeatable quality sets, and a calm closing taper ending on Day 90.';

  const directiveKey =
    goalId in FUNCTIONAL_SUPPORT_EXERCISE_IDS
      ? goalId === 'knee_alignment'
        ? 'knee_support'
        : goalId
      : typeof assessment.programKey === 'string' && assessment.programKey in GOAL_TRAINING_DIRECTIVES
        ? assessment.programKey
        : goalId;
  const goalDirective = GOAL_TRAINING_DIRECTIVES[directiveKey] || '';

  const optionalStats = [
    profile.weightKg ? `Weight: ${profile.weightKg} kg` : null,
    profile.heightCm ? `Height: ${profile.heightCm} cm` : null,
    profile.gender && profile.gender !== 'prefer_not_to_say' ? `Gender: ${profile.gender}` : null,
  ]
    .filter(Boolean)
    .join('\n- ');

  const compactExercises = availableExercises.map((e) => ({
    id: e.id,
    name: e.name,
    difficulty: e.difficulty,
    equipment: e.equipment,
    category: e.category || 'support',
    mode: e.prescriptionMode || 'reps',
    restSec: e.recommendedRestSeconds || 60,
  }));

  const personalisationDigest = buildPersonalisationDigest(assessment);
  const conservativeWorkload = isConservativeAssessment(difficulty, assessment);
  const sessionSizeRule =
    goalId === 'pushups' && assessment.programKey !== 'full_body'
      ? minutesPerDay <= 15
        ? `4 exercises per training day: 2 Warm-up drills FIRST + 2 Main Push-up exercises (~${minutesPerDay} min)`
        : minutesPerDay <= 20
          ? `4–5 exercises per training day: 2–3 Warm-up drills FIRST + 2 Main Push-up exercises (~${minutesPerDay} min)`
          : `5–6 exercises per training day: 3 Warm-up drills FIRST + 2–3 Main Push-up exercises (~${minutesPerDay} min)`
      : minutesPerDay <= 20
        ? `2–3 exercises per session (compact ~${minutesPerDay} min sessions)`
        : minutesPerDay >= 40
          ? `4–5 exercises on full sessions, 3 on light/recovery/closing sessions (~${minutesPerDay} min)`
          : `3–4 exercises on full sessions, 2–3 on light/recovery/closing sessions (~${minutesPerDay} min)`;

  const prompt = `Design Month ${monthIndex} of a ${durationMonths}-month (EXACTLY ${totalDays} calendar days) personalized plan strictly for "${goalTitle}" (${directiveKey}).

Month phase mandate:
${phaseBrief}

${DIFFICULTY_DIRECTIVES[difficulty]}

${goalDirective ? `${goalDirective}\n` : ''}${priorMonthSummary ? `\n${priorMonthSummary}\n` : ''}
User profile:
- Age: ${profile.age}
- Experience: ${profile.experience}
- Difficulty chosen: ${difficulty}
- Equipment available: ${profile.equipment.length > 0 ? profile.equipment.join(', ') : 'bodyweight only'}${optionalStats ? `\n- ${optionalStats}` : ''}

Key personalisation signals (MUST visibly steer exercise selection, starting sets/reps/holds, rest, and coaching notes):
${personalisationDigest || '- Use starting defaults for selected difficulty.'}

Full assessment answers (treat peak max separately from everyday working sets):
${JSON.stringify(assessment, null, 2)}

Allowed exercises (ONLY use these exact exerciseId strings — NEVER invent IDs or pick unavailable equipment):
${JSON.stringify(compactExercises)}

EXACT REQUIRED SCHEDULE:
Return EXACTLY ${expectedWeekNumbers.length} entries in "weeks":
${weekSpecLines}

Strict quality rules:
- Vary exercise selection, sets, reps, or emphasis across sessions in each full week — do NOT copy identical workouts onto every day.
- Keep each session realistic for ~${minutesPerDay} minutes: ${sessionSizeRule}.
- Use simple, everyday English in titles, coaching notes, and tempo notes.
- Progress gradually across weeks and from the prior month summary (sets, reps, hold time, tempo, or harder variation from the allowed list).
- Never prescribe max-effort failure training every day. Rest days occur between scheduled session days.${conservativeWorkload ? '\n- Conservative safety bound: keep working sets <= 4 and rest >= 45s because difficulty is beginner or sensitivity/pain/tender-grip was noted.' : ''}
- For Knee Support, Carrying Angle, and Flat Feet: strictly non-diagnostic functional strength, mobility, balance, and movement comfort — NEVER promise structural bone correction.
- Do NOT promise guaranteed rep increases.`;

  const checkVariation = availableExercises.length >= 4;
  let lastErr: Error | null = null;

  for (let attempt = 1; attempt <= 2; attempt++) {
    const attemptInput =
      attempt === 1
        ? prompt
        : `${prompt}\n\nRETRY CORRECTION (fix this exact issue): ${lastErr?.message || 'Ensure exact week counts, exact session counts per week, distinct workout combinations inside full weeks, progressive variation from the prior month, and ONLY exerciseId values from the allowed list.'}`;

    try {
      const interaction = await ai.interactions.create({
        model: AI_MODEL,
        system_instruction: SYSTEM_COACH_INSTRUCTION,
        input: attemptInput,
        generation_config: { thinking_level: 'minimal' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: MONTH_BLOCK_SCHEMA,
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        throw new Error(`Empty response returned for Month ${monthIndex}.`);
      }

      const parsedRaw = JSON.parse(rawText) as RawMonthBlock;
      return validateAndNormalizeMonthBlock({
        raw: parsedRaw,
        durationMonths,
        monthIndex,
        expectedWeekNumbers,
        daysPerWeek,
        minutesPerDay,
        startDate,
        goalId,
        validExerciseIds,
        checkVariation,
        priorMonthSignature,
        conservativeWorkload,
      });
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
      if (/PERMISSION_DENIED|API_KEY_INVALID|403|401|RESOURCE_EXHAUSTED|429/i.test(lastErr.message)) {
        throw lastErr;
      }
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 500));
      }
    }
  }
  throw lastErr || new Error(`Failed to generate valid Month ${monthIndex}.`);
}

const PUSHUP_WEEKLY_EVENT_OFFSETS = [1, 3, 4, 6, 7] as const;

const PUSHUP_STRICT_WARMUP_IDS = new Set([
  'wrist-circles-stretch',
  'arm-circles',
  'arm-crossovers',
  'scapular-pushup',
]);

const PUSHUP_WEEK_SCHEMA = {
  type: 'object',
  properties: {
    planTitle: { type: 'string' },
    summary: { type: 'string' },
    focus: { type: 'string' },
    progressionFocus: { type: 'string' },
    recoveryGuidance: { type: 'string' },
    adaptationSummary: { type: 'string' },
    objectives: { type: 'array', items: { type: 'string' } },
    recoveryConsiderations: { type: 'array', items: { type: 'string' } },
    progressionCriteria: { type: 'array', items: { type: 'string' } },
    safetyCaveat: { type: 'string' },
    days: {
      type: 'array',
      description: 'EXACTLY 4 normal workout sessions (Mon, Wed, Thu, Sat). Sunday test warm-up + single max set are returned in sundayTest.',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          sessionType: { type: 'string', enum: ['strength', 'skill'] },
          estimatedMinutes: { type: 'number' },
          coachingNote: { type: 'string' },
          warmupExercises: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                exerciseId: { type: 'string' },
                sets: { type: 'number' },
                reps: { type: 'string' },
                restSeconds: { type: 'number' },
                tempoNote: { type: 'string' },
              },
              required: ['exerciseId', 'sets', 'reps', 'restSeconds', 'tempoNote'],
            },
          },
          mainExercises: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                exerciseId: { type: 'string' },
                sets: { type: 'number' },
                reps: { type: 'string' },
                restSeconds: { type: 'number' },
                tempoNote: { type: 'string' },
              },
              required: ['exerciseId', 'sets', 'reps', 'restSeconds', 'tempoNote'],
            },
          },
        },
        required: ['title', 'sessionType', 'estimatedMinutes', 'coachingNote', 'warmupExercises', 'mainExercises'],
      },
    },
    sundayTestWarmup: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          exerciseId: { type: 'string' },
          sets: { type: 'number' },
          reps: { type: 'string' },
          restSeconds: { type: 'number' },
          tempoNote: { type: 'string' },
        },
        required: ['exerciseId', 'sets', 'reps', 'restSeconds', 'tempoNote'],
      },
    },
    sundayTestNote: { type: 'string' },
  },
  required: [
    'focus',
    'progressionFocus',
    'recoveryGuidance',
    'adaptationSummary',
    'days',
    'sundayTestWarmup',
    'sundayTestNote',
  ],
} as const;

const GeneratePushupWeekRequestSchema = z.object({
  weekNumber: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  initialMaxReps: z.number().int().min(0).max(200),
  previousMaxReps: z.number().int().min(0).max(200),
  latestTestMaxReps: z.number().int().min(0).max(200).nullable().optional(),
  testSkipped: z.boolean().optional(),
  targetReps: z.number().int().min(1).max(300),
  minutesPerDay: z.number().int().min(10).max(120),
  difficulty: DifficultySchema.optional(),
  profile: z.object({
    age: z.number().int().min(13).max(100),
    experience: z.enum(['beginner', 'intermediate', 'advanced']),
    equipment: z.array(z.string().max(40)).max(12),
    weightKg: z.number().min(20).max(350).optional(),
    heightCm: z.number().min(80).max(260).optional(),
    gender: z.enum(['female', 'male', 'non_binary', 'prefer_not_to_say']).optional(),
  }),
  previousWeekSummary: z
    .object({
      completedWorkouts: z.number().int().min(0).max(7),
      plannedWorkouts: z.number().int().min(1).max(7),
      skippedExercises: z.number().int().min(0).max(40),
      prescribedSetsTotal: z.number().int().min(0).max(200).optional(),
      completedSetsTotal: z.number().int().min(0).max(200).optional(),
      avgRpe: z.number().min(1).max(10).optional(),
      painReported: z.boolean(),
      fatigueReported: z.boolean().optional(),
      recoveryNotes: z.array(z.string().max(120)).max(6).optional(),
      exerciseBestReps: z
        .array(
          z.object({
            exerciseId: z.string().max(80),
            name: z.string().max(120),
            bestReps: z.number().min(0).max(300),
            targetReps: z.string().max(60),
          }),
        )
        .max(12)
        .optional(),
      repDeltaVsPrevious: z.number().nullable().optional(),
    })
    .optional(),
  availableExercises: z
    .array(
      z.object({
        id: z.string().max(80),
        name: z.string().max(120),
        equipment: z.string().max(80),
        requiredEquipment: z.array(z.string().max(40)).max(6).optional(),
        difficulty: z.enum(['beginner', 'intermediate', 'advanced']),
        category: z.string().max(40).optional(),
        movementPattern: z.string().max(40).optional(),
        prescriptionMode: z.enum(['reps', 'time', 'distance']).optional(),
        recommendedRestSeconds: z.number().int().min(15).max(240).optional(),
      }),
    )
    .min(1)
    .max(20),
});

interface RawPushupWeek {
  planTitle?: string;
  summary?: string;
  focus?: string;
  progressionFocus?: string;
  recoveryGuidance?: string;
  adaptationSummary?: string;
  objectives?: string[];
  recoveryConsiderations?: string[];
  progressionCriteria?: string[];
  safetyCaveat?: string;
  days?: {
    title?: string;
    sessionType?: string;
    estimatedMinutes?: number;
    coachingNote?: string;
    warmupExercises?: RawPlanExercise[];
    mainExercises?: RawPlanExercise[];
  }[];
  sundayTestWarmup?: RawPlanExercise[];
  sundayTestNote?: string;
}

interface RawPlanExercise {
  exerciseId?: string;
  sets?: number;
  reps?: string;
  restSeconds?: number;
  tempoNote?: string;
}

async function generatePushupWeekWithAI(params: {
  ai: GoogleGenAI;
  weekNumber: 1 | 2 | 3 | 4;
  startDate: string;
  initialMaxReps: number;
  previousMaxReps: number;
  latestTestMaxReps: number | null;
  testSkipped: boolean;
  targetReps: number;
  minutesPerDay: number;
  difficulty: 'beginner' | 'normal' | 'challenging';
  profile: {
    age: number;
    experience: 'beginner' | 'intermediate' | 'advanced';
    equipment: string[];
    weightKg?: number;
    heightCm?: number;
    gender?: 'female' | 'male' | 'non_binary' | 'prefer_not_to_say';
  };
  previousWeekSummary?: z.infer<typeof GeneratePushupWeekRequestSchema>['previousWeekSummary'];
  availableExercises: AllowedExerciseInput[];
}) {
  const {
    ai,
    weekNumber,
    startDate,
    initialMaxReps,
    previousMaxReps,
    latestTestMaxReps,
    testSkipped,
    targetReps,
    minutesPerDay,
    difficulty,
    profile,
    previousWeekSummary,
    availableExercises,
  } = params;

  const effectiveMax =
    typeof latestTestMaxReps === 'number' && Number.isFinite(latestTestMaxReps)
      ? latestTestMaxReps
      : previousMaxReps;

  const warmupPool = availableExercises.filter((e) => PUSHUP_APPROVED_WARMUP_IDS.has(e.id));
  const mainPool = availableExercises.filter(
    (e) =>
      e.id !== 'scapular-pushup' && // scapular-pushup is STRICTLY warm-up only!
      (PUSHUP_APPROVED_MAIN_IDS.has(e.id) ||
        (effectiveMax <= 5 && (e.id === 'knee-pushup' || e.id === 'incline-pushup'))),
  );
  const warmupAllowedIds = new Set(warmupPool.map((e) => e.id));
  const mainAllowedIds = new Set(mainPool.map((e) => e.id));
  const isBeginner = effectiveMax <= 5;
  const needsDeload = Boolean(
    previousWeekSummary &&
      (previousWeekSummary.painReported ||
        (typeof previousWeekSummary.avgRpe === 'number' && previousWeekSummary.avgRpe >= 8.5) ||
        previousWeekSummary.completedWorkouts <
          Math.ceil(previousWeekSummary.plannedWorkouts * 0.5) ||
        (typeof previousWeekSummary.repDeltaVsPrevious === 'number' &&
          previousWeekSummary.repDeltaVsPrevious < 0)),
  );

  const optionalStats = [
    profile.weightKg ? `Weight: ${profile.weightKg} kg` : null,
    profile.heightCm ? `Height: ${profile.heightCm} cm` : null,
    profile.gender && profile.gender !== 'prefer_not_to_say' ? `Gender: ${profile.gender}` : null,
  ]
    .filter(Boolean)
    .join('\n- ');

  const prevBlock =
    weekNumber === 1
      ? 'This is Week 1 (initial baseline week — generate ONLY Week 1, never Weeks 2–4).'
      : `Previous Week (Week ${weekNumber - 1}) REAL data:
- Baseline entering Week ${weekNumber - 1}: ${previousMaxReps} strict reps
- Sunday max test result: ${
          testSkipped || latestTestMaxReps === null
            ? 'MISSED / SKIPPED — NO RESULT RECORDED. NEVER fabricate a test number; continue conservatively from previousMaxReps.'
            : `${latestTestMaxReps} strict reps (delta vs prior baseline: ${latestTestMaxReps - previousMaxReps >= 0 ? '+' : ''}${latestTestMaxReps - previousMaxReps} reps)`
        }
- Completed normal workouts: ${previousWeekSummary?.completedWorkouts ?? 'unknown'} / ${previousWeekSummary?.plannedWorkouts ?? 4}
- Skipped exercises: ${previousWeekSummary?.skippedExercises ?? 0}
- Sets completed / prescribed: ${previousWeekSummary?.completedSetsTotal ?? 'n/a'} / ${previousWeekSummary?.prescribedSetsTotal ?? 'n/a'}
- Average RPE (1–10): ${previousWeekSummary?.avgRpe ?? 'n/a'}
- Pain/discomfort reported: ${previousWeekSummary?.painReported ? 'YES — dial back intensity and prioritize comfort!' : 'No'}
- Fatigue/soreness reported: ${previousWeekSummary?.fatigueReported ? 'Yes' : 'No'}
- Recovery notes: ${previousWeekSummary?.recoveryNotes?.join('; ') || 'None'}
- Exercise rep history: ${
          previousWeekSummary?.exerciseBestReps?.length
            ? previousWeekSummary.exerciseBestReps
                .map((e) => `${e.name} best ${e.bestReps} reps (target ${e.targetReps})`)
                .join(', ')
            : 'None logged'
        }`;

  const prompt = `You are a real personal Push-up coach designing ONLY WEEK ${weekNumber} of a 4-week (30-day) adaptive Push-ups programme.

CRITICAL ARCHITECTURAL RULES:
1. Return EXACTLY 4 normal workouts in "days" (Monday, Wednesday, Thursday, Saturday). Tuesday and Friday are REAL REST DAYS — do NOT add disguised recovery sessions. Do NOT include Sunday inside "days" (Sunday warm-up goes in "sundayTestWarmup").
2. Keep the user's ORIGINAL target (${targetReps} consecutive strict push-ups) intact! NEVER lower, replace, or claim the target is already achieved unless latestTestMaxReps >= ${targetReps}.
3. ${needsDeload ? 'DELOAD / RECOVERY ADJUSTMENT REQUIRED this week: reduce working sets by ~20–30%, keep reps strictly submaximal, add +15s rest between sets, and explain clearly in adaptationSummary.' : 'Vary intensity & volume across the 4 workouts (Mon: Technique & Control, Wed: Volume Build, Thu: Tempo & Pause Strength, Sat: Variation & Endurance or Form Consolidation). Never prescribe daily max-effort failure!'}
4. STRICT EXERCISE RESTRICTIONS:
   - "warmupExercises" and "sundayTestWarmup": ONLY use IDs from: ${JSON.stringify(warmupPool.map((e) => ({ id: e.id, name: e.name, mode: e.prescriptionMode || 'reps' })))}. Pick 2–3 warm-ups on normal days (3–4 light warm-ups on Sunday test).
   - "mainExercises": ONLY use IDs from: ${JSON.stringify(mainPool.map((e) => ({ id: e.id, name: e.name, difficulty: e.difficulty, mode: e.prescriptionMode || 'reps' })))}.
   - NEVER put "scapular-pushup" inside "mainExercises" — it is STRICTLY a warm-up!
   - NEVER invent unapproved exercise IDs (NO wall-pushup, NO wide-pushup, NO eccentric-pushup, NO unrelated exercises).
   - ${isBeginner ? 'BEGINNER ABILITY GATE (effectiveMax <= 5): STRICTLY NO diamond-pushup, NO pike-pushup, NO decline-pushup. Combine submaximal strict-pushup sets (e.g., 1–3 clean reps, 75–105s rest) with knee-pushup or incline-pushup (if available) for volume (6–10 reps). Do NOT prescribe tiny 2x3 knee push-ups if the user can already do 3 strict reps!' : 'INTERMEDIATE/STRONG PERSONALISATION (effectiveMax >= 6): Scale working strict-pushup reps to ~55–68% of effectiveMax (NEVER tiny beginner reps!), plus varied approved main drills (pause-pushup, diamond-pushup, pike-pushup, decline-pushup if available) with structured 50–90s rest.'}
   - Do NOT repeat the same exercise in both warmupExercises and mainExercises on the same day.
5. Profile & recovery context (use age, body size, ability, equipment — NEVER BMI alone!):
   - Age: ${profile.age}
   - Experience: ${profile.experience}
   - Difficulty: ${difficulty}
   - Equipment: ${profile.equipment.length > 0 ? profile.equipment.join(', ') : 'bodyweight only'}
   - Daily training time: ~${minutesPerDay} min${optionalStats ? `\n   - ${optionalStats}` : ''}
   - Initial assessment max: ${initialMaxReps} strict reps
   - Effective baseline entering Week ${weekNumber}: ${effectiveMax} strict reps
   - Original user target: ${targetReps} consecutive strict push-ups
6. ${prevBlock}
7. Sunday test (returned in "sundayTestWarmup" + "sundayTestNote"): light warm-up ONLY before the single max strict push-up test set (the app adds the single strict-pushup max test set automatically — do NOT add extra max sets!).
8. Exact prescriptions ONLY: exact sets, exact rep ranges or durations (e.g., "30 sec", "10–12 reps"), exact restSeconds, crisp tempoNote. Zero vague filler.`;

  let lastErr: Error | null = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const attemptInput =
      attempt === 1
        ? prompt
        : `${prompt}\n\nRETRY CORRECTION (fix this exact error): ${lastErr?.message || 'Return exactly 4 normal workouts in days, valid approved warmup/main IDs only, never put scapular-pushup in mainExercises, and valid sundayTestWarmup.'}`;

    try {
      const interaction = await ai.interactions.create({
        model: AI_MODEL,
        system_instruction: SYSTEM_COACH_INSTRUCTION,
        input: attemptInput,
        generation_config: { thinking_level: 'minimal' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: PUSHUP_WEEK_SCHEMA,
        },
      });
      const rawText = interaction.output_text?.trim();
      if (!rawText) throw new Error(`Empty response for Push-up Week ${weekNumber}.`);
      const parsedRaw = JSON.parse(rawText) as RawPushupWeek;

      if (!Array.isArray(parsedRaw.days) || parsedRaw.days.length !== 4) {
        throw new Error(`Push-up Week ${weekNumber} must contain exactly 4 normal workouts (got ${Array.isArray(parsedRaw.days) ? parsedRaw.days.length : 0}).`);
      }

      const startDay = (weekNumber - 1) * 7 + 1;
      const workoutOffsets = [1, 3, 4, 6]; // Mon, Wed, Thu, Sat (Tue & Fri = REAL REST)

      const normalizeExList = (
        list: RawPlanExercise[] | undefined,
        allowedSet: Set<string>,
        isWarmup: boolean,
        maxItems: number,
        label: string,
      ) => {
        const items = Array.isArray(list) ? list : [];
        const seen = new Set<string>();
        const out: { exerciseId: string; sets: number; reps: string; restSeconds: number; tempoNote: string }[] = [];
        for (const item of items) {
          const id = String(item.exerciseId || '');
          if (!allowedSet.has(id)) {
            throw new Error(`${label} referenced disallowed exercise "${id}".`);
          }
          if (!isWarmup && PUSHUP_STRICT_WARMUP_IDS.has(id)) {
            throw new Error(`${label} placed warm-up drill "${id}" inside mainExercises.`);
          }
          if (seen.has(id)) continue;
          seen.add(id);
          out.push({
            exerciseId: id,
            sets: Math.min(isWarmup ? 2 : needsDeload ? 3 : 5, Math.max(1, Math.round(Number(item.sets) || (isWarmup ? 1 : 3)))),
            reps: String(item.reps || (isWarmup ? '30 sec' : '8–10 reps')).trim().slice(0, 60),
            restSeconds: Math.min(240, Math.max(isWarmup ? 15 : 45, Math.round(Number(item.restSeconds) || (isWarmup ? 20 : 75)))),
            tempoNote: String(item.tempoNote || (isWarmup ? 'Smooth warm-up pace' : 'Controlled strict tempo')).trim().slice(0, 160),
          });
          if (out.length >= maxItems) break;
        }
        return out;
      };

      const maxWarm = minutesPerDay <= 15 ? 2 : 3;
      const maxMain = minutesPerDay <= 15 ? 2 : 3;
      const workoutDays = parsedRaw.days.map((d, di) => {
        const warmups = normalizeExList(d.warmupExercises, warmupAllowedIds, true, maxWarm, `Week ${weekNumber} Day ${di + 1} warm-up`);
        const mains = normalizeExList(d.mainExercises, mainAllowedIds, false, maxMain, `Week ${weekNumber} Day ${di + 1} main`);
        if (warmups.length === 0) {
          throw new Error(`Week ${weekNumber} Day ${di + 1} had no warm-up exercises.`);
        }
        if (mains.length === 0) {
          throw new Error(`Week ${weekNumber} Day ${di + 1} had no main exercises.`);
        }
        // Prevent duplicate exercise across warm-up & main (keep in main if repeated)
        const mainIdSet = new Set(mains.map((m) => m.exerciseId));
        const filteredWarmups = warmups.filter((w) => !mainIdSet.has(w.exerciseId));
        const programDay = startDay + workoutOffsets[di] - 1;
        return {
          id: `w${weekNumber}-d${di + 1}-pushups`,
          dayNumber: di + 1,
          programDay,
          weekDay: workoutOffsets[di],
          scheduledDate: addDaysIso(startDate, programDay - 1),
          title: String(d.title || `Week ${weekNumber} Workout ${di + 1}`).trim().slice(0, 120),
          sessionType: (d.sessionType === 'skill' ? 'skill' : 'strength') as 'strength' | 'skill',
          estimatedMinutes: Math.min(60, Math.max(10, Math.round(Number(d.estimatedMinutes) || minutesPerDay))),
          coachingNote: String(d.coachingNote || 'Keep every rep controlled and pain-free.').trim().slice(0, 360),
          exercises: [...filteredWarmups, ...mains],
        };
      });

      const testWarmups = normalizeExList(
        parsedRaw.sundayTestWarmup,
        warmupAllowedIds,
        true,
        4,
        `Week ${weekNumber} Sunday Test warm-up`,
      );
      if (testWarmups.length === 0) {
        throw new Error(`Week ${weekNumber} Sunday Test had no warm-up exercises.`);
      }
      const testProgramDay = startDay + 6; // Sunday = offset 7
      const sundayTestDay = {
        id: `w${weekNumber}-d5-pushups-test`,
        dayNumber: 5,
        programDay: testProgramDay,
        weekDay: 7,
        scheduledDate: addDaysIso(startDate, testProgramDay - 1),
        title: `Week ${weekNumber} Sunday Max Push-up Test`,
        sessionType: 'skill' as const,
        estimatedMinutes: Math.max(10, Math.min(20, minutesPerDay)),
        coachingNote: String(
          parsedRaw.sundayTestNote ||
            `Warm up thoroughly, take a short countdown, then perform ONE strict maximum set (previous baseline: ${effectiveMax} reps · target: ${targetReps} reps).`,
        )
          .trim()
          .slice(0, 360),
        exercises: [
          ...testWarmups,
          {
            exerciseId: 'strict-pushup',
            sets: 1,
            reps: '1 max strict set (stop on form break)',
            restSeconds: 120,
            tempoNote: 'Only technically correct chest-to-floor reps count. Stop before form breaks or pain.',
          },
        ],
        isWeeklyTest: true,
        testTargetReps: targetReps,
        previousMaxReps: effectiveMax,
      };

      const week = {
        weekNumber,
        focus: String(parsedRaw.focus || `Week ${weekNumber} Focus`).trim().slice(0, 120),
        progressionFocus: String(parsedRaw.progressionFocus || `4 workouts + 2 real rest days leading into Sunday's test.`).trim().slice(0, 220),
        recoveryGuidance: String(parsedRaw.recoveryGuidance || 'Tuesday and Friday are real rest days between demanding sessions.').trim().slice(0, 220),
        adaptivePushup: {
          version: 2 as const,
          initialMaxReps,
          targetReps,
          minutesPerDay,
          previousMaxReps: effectiveMax,
          testStatus: 'pending' as const,
          generatedAt: new Date().toISOString(),
          generatedBy: 'ai' as const,
          adaptationSummary: String(
            parsedRaw.adaptationSummary ||
              `Week ${weekNumber} personalized from your ${effectiveMax}-rep baseline toward ${targetReps} reps.`,
          )
            .trim()
            .slice(0, 360),
          ...(previousWeekSummary
            ? {
                weeklyAnalysis: {
                  completedWorkouts: previousWeekSummary.completedWorkouts,
                  plannedWorkouts: previousWeekSummary.plannedWorkouts,
                  skippedExercises: previousWeekSummary.skippedExercises,
                  ...(previousWeekSummary.avgRpe !== undefined ? { avgRpe: previousWeekSummary.avgRpe } : {}),
                  painReported: previousWeekSummary.painReported,
                  ...(previousWeekSummary.fatigueReported !== undefined ? { fatigueReported: previousWeekSummary.fatigueReported } : {}),
                  ...(previousWeekSummary.repDeltaVsPrevious !== undefined ? { repDeltaVsPrevious: previousWeekSummary.repDeltaVsPrevious } : {}),
                },
              }
            : {}),
          equipment: profile.equipment,
          experience: profile.experience,
          profileSnapshot: {
            age: profile.age,
            ...(profile.heightCm !== undefined ? { heightCm: profile.heightCm } : {}),
            ...(profile.weightKg !== undefined ? { weightKg: profile.weightKg } : {}),
            ...(profile.gender !== undefined ? { gender: profile.gender } : {}),
          },
        },
        days: [...workoutDays, sundayTestDay],
      };

      return { week, meta: parsedRaw };
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
      if (/PERMISSION_DENIED|API_KEY_INVALID|403|401|RESOURCE_EXHAUSTED|429/i.test(lastErr.message)) {
        throw lastErr;
      }
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 400));
      }
    }
  }
  throw lastErr || new Error(`Failed to generate valid Push-up Week ${weekNumber}.`);
}

async function generatePullupWeekWithAI(params: {
  ai: GoogleGenAI;
  weekNumber: 1 | 2 | 3 | 4;
  startDate: string;
  initialMaxReps: number;
  previousMaxReps: number;
  latestTestMaxReps: number | null;
  testSkipped: boolean;
  targetReps: number;
  minutesPerDay: number;
  difficulty: 'beginner' | 'normal' | 'challenging';
  profile: {
    age: number;
    experience: 'beginner' | 'intermediate' | 'advanced';
    equipment: string[];
    weightKg?: number;
    heightCm?: number;
    gender?: 'female' | 'male' | 'non_binary' | 'prefer_not_to_say';
  };
  previousWeekSummary?: z.infer<typeof GeneratePushupWeekRequestSchema>['previousWeekSummary'];
  availableExercises: AllowedExerciseInput[];
}) {
  const {
    ai,
    weekNumber,
    startDate,
    initialMaxReps,
    previousMaxReps,
    latestTestMaxReps,
    testSkipped,
    targetReps,
    minutesPerDay,
    difficulty,
    profile,
    previousWeekSummary,
    availableExercises,
  } = params;

  const effectiveMax =
    typeof latestTestMaxReps === 'number' && Number.isFinite(latestTestMaxReps)
      ? latestTestMaxReps
      : previousMaxReps;

  const warmupPool = availableExercises.filter((e) => PULLUP_APPROVED_WARMUP_IDS.has(e.id));
  const mainPool = availableExercises.filter(
    (e) =>
      PULLUP_APPROVED_MAIN_IDS.has(e.id) &&
      !PULLUP_APPROVED_WARMUP_IDS.has(e.id) &&
      (effectiveMax >= PULLUP_ADVANCED_MIN_STRICT_REPS || !PULLUP_ADVANCED_MAIN_IDS.has(e.id)) &&
      (effectiveMax > 0 || e.id !== 'strict-pullup'),
  );
  const warmupAllowedIds = new Set(warmupPool.map((e) => e.id));
  const mainAllowedIds = new Set(mainPool.map((e) => e.id));
  const isZeroStrict = effectiveMax === 0;
  const isBeginner = effectiveMax <= 3;
  const isAdvanced = effectiveMax >= PULLUP_ADVANCED_MIN_STRICT_REPS;
  const needsDeload = Boolean(
    previousWeekSummary &&
      (previousWeekSummary.painReported ||
        (typeof previousWeekSummary.avgRpe === 'number' && previousWeekSummary.avgRpe >= 8.5) ||
        previousWeekSummary.completedWorkouts < Math.ceil(previousWeekSummary.plannedWorkouts * 0.5) ||
        (typeof previousWeekSummary.repDeltaVsPrevious === 'number' &&
          previousWeekSummary.repDeltaVsPrevious < 0)),
  );

  const profileBits = [
    `Age: ${profile.age}`,
    profile.heightCm ? `Height: ${profile.heightCm} cm` : null,
    profile.weightKg ? `Weight: ${profile.weightKg} kg` : null,
    profile.gender && profile.gender !== 'prefer_not_to_say' ? `Gender: ${profile.gender}` : null,
    `Experience: ${profile.experience}`,
    `Equipment on file: ${profile.equipment.join(', ') || 'none'}`,
    `Computed intensity tier: ${difficulty}`,
  ]
    .filter(Boolean)
    .join(' | ');

  const prevContext =
    weekNumber === 1
      ? 'Initial Week 1 generation. No previous week logs exist yet.'
      : testSkipped
        ? `Previous Sunday test (Week ${weekNumber - 1}) was MISSED / skipped. Continue conservatively from previous baseline (${previousMaxReps} reps). DO NOT fabricate a test result.`
        : `Previous Week ${weekNumber - 1} summary:
- Completed workouts: ${previousWeekSummary?.completedWorkouts ?? 0}/${previousWeekSummary?.plannedWorkouts ?? 4}
- Skipped exercises: ${previousWeekSummary?.skippedExercises ?? 0}
- Average RPE: ${previousWeekSummary?.avgRpe ?? 'n/a'}
- Pain reported: ${previousWeekSummary?.painReported ? 'YES — DELOAD & PROTECT ELBOWS/SHOULDERS' : 'no'}
- Fatigue/soreness reported: ${previousWeekSummary?.fatigueReported ? 'yes' : 'no'}
- Latest Sunday test max strict pull-ups: ${latestTestMaxReps ?? 'none'} (previous baseline: ${previousMaxReps}, delta: ${previousWeekSummary?.repDeltaVsPrevious ?? 'n/a'})
- Recovery notes: ${previousWeekSummary?.recoveryNotes?.join('; ') || 'none'}
- Best recorded exercise reps: ${previousWeekSummary?.exerciseBestReps?.map((x) => `${x.name}: ${x.bestReps} (target ${x.targetReps})`).join(', ') || 'none'}`;

  const prompt = `Build ONLY Week ${weekNumber} of a 30-day / 4-week Adaptive Pull-up Training Plan.

ATHLETE CONTEXT:
- ${profileBits}
- Starting baseline (Week 1 initial assessment): ${initialMaxReps} consecutive strict pull-ups
- Current effective baseline entering Week ${weekNumber}: ${effectiveMax} consecutive strict pull-ups
- ORIGINAL GOAL TARGET (NEVER alter or lower this!): ${targetReps} consecutive strict pull-ups
- Daily training time budget: ${minutesPerDay} minutes/day
- Week number: ${weekNumber} of 4
- Deload / conservative adjustment needed: ${needsDeload ? 'YES (reduce pulling volume ~20–25%, lengthen rest intervals, focus on clean pain-free form)' : 'no'}

${prevContext}

APPROVED WARM-UP EXERCISES (ONLY use these IDs in "warmupExercises" and "sundayTestWarmup"):
${warmupPool.map((e) => `- ${e.id}: ${e.name} (${e.prescriptionMode || 'time'}, rest ${e.recommendedRestSeconds || 20}s)`).join('\n')}

APPROVED MAIN WORKOUT EXERCISES (ONLY use these IDs in "mainExercises"):
${mainPool.map((e) => `- ${e.id}: ${e.name} (${e.difficulty}, ${e.prescriptionMode || 'reps'}, rest ${e.recommendedRestSeconds || 90}s)`).join('\n')}

STRICT COACHING RULES:
1. Return EXACTLY 4 normal workouts in "days" (Mon, Wed, Thu, Sat — Tue and Fri are REAL rest days!).
2. NEVER invent legacy or unapproved exercise IDs (NO doorway-towel-row, NO scapular-pullup, NO inverted-row, NO band-assisted-pullup, NO chin-up, NO push-ups).
3. "short-dead-hang" is STRICTLY a warm-up (10–15 sec submaximal) — NEVER put it in "mainExercises".
4. Each workout: 2–3 warm-ups in "warmupExercises" + 2–3 drills in "mainExercises".
5. ABILITY GATING (CRITICAL):
   - ${isZeroStrict
       ? 'ZERO STRICT REPS (effectiveMax === 0): Use negative-pullup (2–3 slow lowers), top-hold-pullup, dead-hang, and gentle pause-negatives (W3+ only). STRICTLY NO strict-pullup rep grinding and NO explosive-pullup.'
       : isBeginner
         ? 'BEGINNER (1–3 strict reps): Submaximal strict-pullup singles/doubles (1–2 clean reps, 90–120s rest) plus negative-pullup, pause-negatives, top-hold-pullup, dead-hang. STRICTLY NO explosive-pullup.'
         : isAdvanced
           ? `ADVANCED (effectiveMax >= ${PULLUP_ADVANCED_MIN_STRICT_REPS}): Scaled working strict-pullup sets (~55–65% of max), pause-negatives, negative-pullup, top-hold-pullup, dead-hang, and crisp low-rep explosive-pullup (2–4 crisp reps, 120s+ rest, stop when bar speed slows). Zero junk volume.`
           : 'INTERMEDIATE (4–7 strict reps): Scaled working strict-pullup sets (~55–65% of max), pause-negatives, negative-pullup, top-hold-pullup, dead-hang. STRICTLY NO explosive-pullup.'}
6. Account for age, bodyweight, and tendon recovery when setting rest (75–150s for demanding pulling sets). Stop sets before form breaks.
7. Sunday test ("sundayTestWarmup" + "sundayTestNote"): light warm-up ONLY before ONE max strict pull-up test set (the app adds the single strict-pullup max test automatically — zero extra burnout sets!).
8. Do NOT copy Push-up phrasing — use Pull-up-specific coaching copy only.`;

  let lastErr: Error | null = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const attemptInput =
      attempt === 1
        ? prompt
        : `${prompt}\n\nRETRY CORRECTION (fix this exact error): ${lastErr?.message || 'Return exactly 4 normal workouts in days, approved Pull-up warm-up/main IDs only, keep short-dead-hang in warmupExercises, and respect explosive-pullup gating.'}`;

    try {
      const interaction = await ai.interactions.create({
        model: AI_MODEL,
        system_instruction: SYSTEM_COACH_INSTRUCTION,
        input: attemptInput,
        generation_config: { thinking_level: 'minimal' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: PUSHUP_WEEK_SCHEMA,
        },
      });
      const rawText = interaction.output_text?.trim();
      if (!rawText) throw new Error(`Empty response for Pull-up Week ${weekNumber}.`);
      const parsedRaw = JSON.parse(rawText) as RawPushupWeek;

      if (!Array.isArray(parsedRaw.days) || parsedRaw.days.length !== 4) {
        throw new Error(
          `Pull-up Week ${weekNumber} must contain exactly 4 normal workouts (got ${Array.isArray(parsedRaw.days) ? parsedRaw.days.length : 0}).`,
        );
      }

      const startDay = (weekNumber - 1) * 7 + 1;
      const workoutOffsets = [1, 3, 4, 6]; // Mon, Wed, Thu, Sat (Tue & Fri = REAL REST)

      const normalizeExList = (
        list: RawPlanExercise[] | undefined,
        allowedSet: Set<string>,
        isWarmup: boolean,
        maxItems: number,
        label: string,
      ) => {
        const items = Array.isArray(list) ? list : [];
        const seen = new Set<string>();
        const out: {
          exerciseId: string;
          sets: number;
          reps: string;
          restSeconds: number;
          tempoNote: string;
        }[] = [];
        for (const item of items) {
          const id = String(item?.exerciseId || '').trim();
          if (!allowedSet.has(id) || seen.has(id)) continue;
          if (!isWarmup && PULLUP_APPROVED_WARMUP_IDS.has(id)) continue;
          if (!isWarmup && effectiveMax < PULLUP_ADVANCED_MIN_STRICT_REPS && PULLUP_ADVANCED_MAIN_IDS.has(id)) {
            continue;
          }
          if (!isWarmup && effectiveMax === 0 && id === 'strict-pullup') continue;
          seen.add(id);
          out.push({
            exerciseId: id,
            sets: Math.min(isWarmup ? 2 : 5, Math.max(1, Math.round(Number(item?.sets) || (isWarmup ? 1 : 3)))),
            reps: String(item?.reps || (isWarmup ? '30 sec' : '3–5 reps')).trim().slice(0, 60),
            restSeconds: Math.min(240, Math.max(isWarmup ? 15 : 60, Math.round(Number(item?.restSeconds) || (isWarmup ? 20 : 90)))),
            tempoNote: String(item?.tempoNote || 'Controlled strict form').trim().slice(0, 140),
          });
          if (out.length >= maxItems) break;
        }
        if (out.length === 0) {
          throw new Error(`Invalid or empty ${label} exercises for Pull-up Week ${weekNumber}.`);
        }
        return out;
      };

      const workoutDays = parsedRaw.days.map((rawDay, di) => {
        const programDay = startDay + workoutOffsets[di] - 1;
        const weekDay = workoutOffsets[di];
        const scheduledDate = addDaysIso(startDate, programDay - 1);
        const warmups = normalizeExList(rawDay.warmupExercises, warmupAllowedIds, true, 3, `day ${di + 1} warmup`);
        const mains = normalizeExList(rawDay.mainExercises, mainAllowedIds, false, 3, `day ${di + 1} main`);
        return {
          id: `w${weekNumber}-d${di + 1}-pullups`,
          dayNumber: di + 1,
          programDay,
          weekDay,
          scheduledDate,
          title: String(rawDay.title || `Pull-up Session ${di + 1}`).trim().slice(0, 100),
          sessionType: (rawDay.sessionType === 'skill' ? 'skill' : 'strength') as 'skill' | 'strength',
          estimatedMinutes: Math.min(60, Math.max(10, Math.round(Number(rawDay.estimatedMinutes) || minutesPerDay))),
          coachingNote: String(rawDay.coachingNote || 'Stop sets before form breaks and rest generously.').trim().slice(0, 260),
          exercises: [...warmups, ...mains],
        };
      });

      const testProgramDay = startDay + 6;
      const testDate = addDaysIso(startDate, testProgramDay - 1);
      const testWarmups = normalizeExList(parsedRaw.sundayTestWarmup, warmupAllowedIds, true, 3, 'Sunday test warmup');
      const sundayTestDay = {
        id: `w${weekNumber}-d5-pullups-test`,
        dayNumber: 5,
        programDay: testProgramDay,
        weekDay: 7,
        scheduledDate: testDate,
        title: `Week ${weekNumber} Sunday Max Pull-up Test`,
        sessionType: 'skill' as const,
        estimatedMinutes: Math.max(10, Math.min(20, minutesPerDay)),
        coachingNote: String(
          parsedRaw.sundayTestNote ||
            `Warm up thoroughly, take a short countdown, then perform ONE strict maximum pull-up set (previous baseline: ${effectiveMax} reps · target: ${targetReps} reps). Zero extra burnout sets.`,
        )
          .trim()
          .slice(0, 280),
        isWeeklyTest: true,
        testTargetReps: targetReps,
        previousMaxReps: effectiveMax,
        exercises: [
          ...testWarmups,
          {
            exerciseId: 'strict-pullup',
            sets: 1,
            reps: '1 max strict set (stop on form break)',
            restSeconds: 150,
            tempoNote: 'Dead hang start, chin cleanly over bar, zero kipping. Stop when form breaks.',
          },
        ],
      };

      const week = {
        weekNumber,
        focus: String(parsedRaw.focus || `Week ${weekNumber} Pulling Focus`).trim().slice(0, 120),
        progressionFocus: String(parsedRaw.progressionFocus || `4 Pull-up workouts + 2 real rest days leading into Sunday's max test.`).trim().slice(0, 220),
        recoveryGuidance: String(parsedRaw.recoveryGuidance || 'Tuesday and Friday are real rest days to protect elbows, grip, and shoulders.').trim().slice(0, 220),
        adaptivePullup: {
          version: 2 as const,
          initialMaxReps,
          targetReps,
          minutesPerDay,
          previousMaxReps: effectiveMax,
          testStatus: 'pending' as const,
          generatedAt: new Date().toISOString(),
          generatedBy: 'ai' as const,
          adaptationSummary: String(
            parsedRaw.adaptationSummary ||
              `Week ${weekNumber} personalized from your ${effectiveMax}-rep pull-up baseline toward ${targetReps} strict pull-ups.`,
          )
            .trim()
            .slice(0, 360),
          ...(previousWeekSummary
            ? {
                weeklyAnalysis: {
                  completedWorkouts: previousWeekSummary.completedWorkouts,
                  plannedWorkouts: previousWeekSummary.plannedWorkouts,
                  skippedExercises: previousWeekSummary.skippedExercises,
                  ...(previousWeekSummary.avgRpe !== undefined ? { avgRpe: previousWeekSummary.avgRpe } : {}),
                  painReported: previousWeekSummary.painReported,
                  ...(previousWeekSummary.fatigueReported !== undefined ? { fatigueReported: previousWeekSummary.fatigueReported } : {}),
                  ...(previousWeekSummary.repDeltaVsPrevious !== undefined ? { repDeltaVsPrevious: previousWeekSummary.repDeltaVsPrevious } : {}),
                },
              }
            : {}),
          equipment: profile.equipment,
          experience: profile.experience,
          profileSnapshot: {
            age: profile.age,
            ...(profile.heightCm !== undefined ? { heightCm: profile.heightCm } : {}),
            ...(profile.weightKg !== undefined ? { weightKg: profile.weightKg } : {}),
            ...(profile.gender !== undefined ? { gender: profile.gender } : {}),
          },
        },
        days: [...workoutDays, sundayTestDay],
      };

      return { week, meta: parsedRaw };
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
      if (/PERMISSION_DENIED|API_KEY_INVALID|403|401|RESOURCE_EXHAUSTED|429/i.test(lastErr.message)) {
        throw lastErr;
      }
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 400));
      }
    }
  }
  throw lastErr || new Error(`Failed to generate valid Pull-up Week ${weekNumber}.`);
}


const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '128kb' }));

// Security headers for production compatibility
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.get('/api/health', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ok: true,
    version: APP_VERSION,
    aiConfigured: Boolean(getGeminiClient()),
  });
});

app.post('/api/ai/generate-plan', aiRateLimit, async (req, res) => {
  const parsed = GeneratePlanRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Invalid or incomplete assessment input.',
      details: parsed.error.issues.slice(0, 4).map((i) => i.message),
      code: 'VALIDATION_ERROR',
    });
    return;
  }

  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'Plan generation service is unavailable right now. Please try again later.',
      code: 'AI_UNAVAILABLE',
    });
    return;
  }

  const { goalId, goalTitle, durationMonths, profile, assessment } = parsed.data;
  const targetDays = getTargetDaysForDuration(durationMonths);
  const expectedTotalWeeks = getStorageWeekCountForDuration(durationMonths);
  const difficulty: 'beginner' | 'normal' | 'challenging' =
    parsed.data.difficulty ||
    (assessment.difficulty === 'beginner' ||
    assessment.difficulty === 'normal' ||
    assessment.difficulty === 'challenging'
      ? assessment.difficulty
      : profile.experience === 'beginner'
        ? 'beginner'
        : profile.experience === 'advanced'
          ? 'challenging'
          : 'normal');
  const selectedEquipment =
    Array.isArray(assessment.equipment) && assessment.equipment.length > 0
      ? assessment.equipment.map(String)
      : profile.equipment;

  const programKey = typeof assessment.programKey === 'string' ? assessment.programKey : '';
  const isPushupGoal = goalId === 'pushups' && programKey !== 'full_body';
  const isPullupGoal = goalId === 'pullups' && programKey !== 'full_body';
  const isAdaptiveWeeklyGoal = isPushupGoal || isPullupGoal;
  const currentMaxReps =
    typeof assessment.currentMaxReps === 'number' ? assessment.currentMaxReps : undefined;

  const filteredExercises = filterExercisesForServer({
    availableExercises: parsed.data.availableExercises,
    selectedEquipment,
    goalId,
    programKey,
    currentMaxReps,
  });

  if (filteredExercises.length === 0) {
    res.status(400).json({
      error: 'No exercises match your selected equipment. Update your equipment choices and try again.',
      code: 'NO_COMPATIBLE_EXERCISES',
    });
    return;
  }

  const daysPerWeek = isAdaptiveWeeklyGoal
    ? 5
    : Math.min(5, Math.max(2, Number(assessment.daysPerWeek)));
  const minutesPerDay = Math.min(90, Math.max(10, Number(assessment.minutesPerDay)));
  const todayIso = new Date().toISOString().slice(0, 10);
  const startDate = parsed.data.startDate || todayIso;
  const validExerciseIds = new Set(filteredExercises.map((e) => e.id));

  try {
    // WEEKLY ADAPTIVE PUSH-UPS: Initial assessment generates ONLY Week 1!
    if (isPushupGoal) {
      const initialMax = Math.max(0, Math.round(Number(assessment.currentMaxReps ?? 0)));
      const rawTarget = Number(assessment.targetReps ?? 0);
      const targetReps =
        Number.isFinite(rawTarget) && rawTarget >= 1
          ? Math.max(initialMax, Math.round(rawTarget))
          : Math.max(initialMax + 8, 10);

      const { week: week1, meta } = await generatePushupWeekWithAI({
        ai,
        weekNumber: 1,
        startDate,
        initialMaxReps: initialMax,
        previousMaxReps: initialMax,
        latestTestMaxReps: null,
        testSkipped: false,
        targetReps,
        minutesPerDay,
        difficulty,
        profile: { ...profile, equipment: selectedEquipment },
        availableExercises: filteredExercises,
      });

      const plan = {
        planTitle: String(meta.planTitle || `30-Day Push-ups — ${initialMax} → ${targetReps} Reps`).trim().slice(0, 150),
        summary: String(
          meta.summary ||
            `Adaptive 30-day Push-ups plan starting from ${initialMax} strict reps toward your ${targetReps}-rep target (~${minutesPerDay} min/day). Only Week 1 is generated now — Weeks 2, 3, and 4 adapt after each Sunday max test.`,
        )
          .trim()
          .slice(0, 1100),
        objectives: (meta.objectives?.length
          ? meta.objectives
          : [
              'Complete 4 structured workout days + 2 real rest days each week.',
              'Perform one honest Sunday maximum strict push-up test every 7th day.',
              `Adapt Weeks 2–4 after each Sunday test toward ${targetReps} strict reps.`,
            ]
        )
          .slice(0, 6)
          .map((s) => String(s).slice(0, 220)),
        recoveryConsiderations: (meta.recoveryConsiderations?.length
          ? meta.recoveryConsiderations
          : [
              'Tuesday and Friday are real rest days — no disguised recovery workouts.',
              'Never force painful or broken-form reps during workouts or Sunday tests.',
            ]
        )
          .slice(0, 6)
          .map((s) => String(s).slice(0, 220)),
        progressionCriteria: (meta.progressionCriteria?.length
          ? meta.progressionCriteria
          : [
              'Complete Sunday’s max test to unlock and personalize the next 7-day cycle.',
              'Your original target is preserved accurately across all 4 weeks.',
            ]
        )
          .slice(0, 6)
          .map((s) => String(s).slice(0, 220)),
        safetyCaveat: String(
          meta.safetyCaveat ||
            'Stop immediately if you feel sharp wrist, elbow, or shoulder pain. Only strict, controlled repetitions count.',
        )
          .trim()
          .slice(0, 700),
        checkpoints: [
          { week: 1, label: 'Week 1 Sunday Test (Day 7)', guidance: 'Warm up, complete one strict max set, and unlock adaptive Week 2.' },
          { week: 2, label: 'Week 2 Sunday Test (Day 14)', guidance: 'Log honest strict reps to unlock adaptive Week 3.' },
          { week: 3, label: 'Week 3 Sunday Test (Day 21)', guidance: 'Log honest strict reps to unlock adaptive Week 4.' },
          { week: 4, label: 'Week 4 Final Test (Day 28)', guidance: 'Compare initial, weekly, and final achieved strict reps against your original target.' },
        ],
        startDate,
        durationMonths: 1 as const,
        totalDays: 30 as const,
        daysPerWeek: 5,
        difficulty,
        weeks: [week1],
      };

      res.setHeader('Cache-Control', 'no-store');
      res.json({ plan, source: 'ai' });
      return;
    }

    // WEEKLY ADAPTIVE PULL-UPS: Initial assessment generates ONLY Week 1!
    if (isPullupGoal) {
      const initialMax = Math.max(0, Math.round(Number(assessment.currentMaxReps ?? 0)));
      const rawTarget = Number(assessment.targetReps ?? 0);
      const targetReps =
        Number.isFinite(rawTarget) && rawTarget >= 1
          ? Math.max(Math.max(1, initialMax), Math.round(rawTarget))
          : Math.max(initialMax + 4, 5);

      const { week: week1, meta } = await generatePullupWeekWithAI({
        ai,
        weekNumber: 1,
        startDate,
        initialMaxReps: initialMax,
        previousMaxReps: initialMax,
        latestTestMaxReps: null,
        testSkipped: false,
        targetReps,
        minutesPerDay,
        difficulty,
        profile: { ...profile, equipment: selectedEquipment },
        availableExercises: filteredExercises,
      });

      const plan = {
        planTitle: String(meta.planTitle || `30-Day Pull-ups — ${initialMax} → ${targetReps} Reps`).trim().slice(0, 150),
        summary: String(
          meta.summary ||
            `Adaptive 30-day Pull-ups plan starting from ${initialMax} strict reps toward your ${targetReps}-rep target (~${minutesPerDay} min/day). Only Week 1 is generated now — Weeks 2, 3, and 4 adapt after each Sunday max strict pull-up test.`,
        )
          .trim()
          .slice(0, 1100),
        objectives: (meta.objectives?.length
          ? meta.objectives
          : [
              'Complete 4 structured Pull-up workouts + 2 real rest days each week.',
              'Perform one honest Sunday maximum strict pull-up test every 7th day.',
              `Adapt Weeks 2–4 after each Sunday test toward ${targetReps} strict pull-ups.`,
            ]
        )
          .slice(0, 6)
          .map((s) => String(s).slice(0, 220)),
        recoveryConsiderations: (meta.recoveryConsiderations?.length
          ? meta.recoveryConsiderations
          : [
              'Tuesday and Friday are real rest days — elbows and shoulders adapt slower than muscle.',
              'Stop sets immediately when strict form breaks or sharp joint pain appears.',
            ]
        )
          .slice(0, 6)
          .map((s) => String(s).slice(0, 220)),
        progressionCriteria: (meta.progressionCriteria?.length
          ? meta.progressionCriteria
          : [
              'Complete Sunday’s max test to unlock and personalize the next 7-day cycle.',
              'Your original target is preserved accurately across all 4 weeks.',
            ]
        )
          .slice(0, 6)
          .map((s) => String(s).slice(0, 220)),
        safetyCaveat: String(
          meta.safetyCaveat ||
            'Elbow and shoulder tendons adapt slower than muscle strength. Volume increases gradually with mandatory rest days — stop sets before form breaks.',
        )
          .trim()
          .slice(0, 700),
        checkpoints: [
          { week: 1, label: 'Week 1 Sunday Test (Day 7)', guidance: 'Warm up, complete one strict max pull-up set, and unlock adaptive Week 2.' },
          { week: 2, label: 'Week 2 Sunday Test (Day 14)', guidance: 'Log honest strict pull-up reps to unlock adaptive Week 3.' },
          { week: 3, label: 'Week 3 Sunday Test (Day 21)', guidance: 'Log honest strict pull-up reps to unlock adaptive Week 4.' },
          { week: 4, label: 'Week 4 Final Test (Day 28)', guidance: 'Compare initial, weekly, and final achieved strict pull-ups against your original target.' },
        ],
        startDate,
        durationMonths: 1 as const,
        totalDays: 30 as const,
        daysPerWeek: 5,
        difficulty,
        weeks: [week1],
      };

      res.setHeader('Cache-Control', 'no-store');
      res.json({ plan, source: 'ai' });
      return;
    }

    // STRICT SEQUENTIAL MULTI-MONTH GENERATION (Month 1 -> Month 2 -> Month 3) for the other 5 goals
    const blocks: NormalizedMonthBlock[] = [];
    let priorMonthSummary: string | undefined;
    let priorMonthSignature: string | undefined;

    for (let monthIndex = 1; monthIndex <= durationMonths; monthIndex++) {
      const expectedWeekNumbers = getMonthWeekNumbers(durationMonths, monthIndex);
      const block = await generateMonthBlockWithRetry({
        ai,
        goalId,
        goalTitle,
        durationMonths,
        monthIndex,
        expectedWeekNumbers,
        difficulty,
        profile: {
          ...profile,
          equipment: selectedEquipment,
        },
        assessment,
        availableExercises: filteredExercises,
        daysPerWeek,
        minutesPerDay,
        startDate,
        validExerciseIds,
        priorMonthSummary,
        priorMonthSignature,
      });
      blocks.push(block);
      priorMonthSummary = buildPriorMonthSummary(block, monthIndex);
      const firstWk = block.weeks[0];
      priorMonthSignature = firstWk
        ? firstWk.days
            .map((d) => d.exercises.map((e) => `${e.exerciseId}:${e.sets}x${e.reps}`).join(','))
            .join('|')
        : undefined;
    }

    const allWeeks = blocks.flatMap((b) => b.weeks).sort((a, b) => a.weekNumber - b.weekNumber);
    if (allWeeks.length !== expectedTotalWeeks) {
      throw new Error(
        `Incomplete plan generated: got ${allWeeks.length}/${expectedTotalWeeks} blocks.`,
      );
    }

    const firstMeta = blocks[0].meta;
    const rawTitle = String(firstMeta.planTitle || '').trim();
    const cleanedTitle = rawTitle
      .replace(/\bMonth\s*\d+\s*[:\-–—]?\s*/gi, '')
      .replace(/[\s:\-–—]+$/g, '')
      .replace(/^[\s:\-–—]+/g, '')
      .trim();
    const overallPlanTitle = (
      durationMonths > 1 || /month\s*1/i.test(rawTitle) || !cleanedTitle || cleanedTitle.length < 6
        ? `${goalTitle} — ${targetDays}-Day ${difficulty.charAt(0).toUpperCase() + difficulty.slice(1)} Plan`
        : cleanedTitle
    ).slice(0, 150);

    const firstMetaSummary = String(firstMeta.summary || '')
      .trim()
      .replace(/\bMonth\s*1\b/gi, `${targetDays}-day programme`)
      .slice(0, 1100);

    const plan = {
      planTitle: overallPlanTitle,
      summary: firstMetaSummary,
      objectives: (firstMeta.objectives || []).slice(0, 6).map((s) => String(s).slice(0, 220)),
      recoveryConsiderations: (firstMeta.recoveryConsiderations || [])
        .slice(0, 6)
        .map((s) => String(s).slice(0, 220)),
      progressionCriteria: (firstMeta.progressionCriteria || [])
        .slice(0, 6)
        .map((s) => String(s).slice(0, 220)),
      safetyCaveat: String(firstMeta.safetyCaveat || '')
        .trim()
        .slice(0, 700),
      checkpoints: blocks.map((b) => b.checkpoint),
      startDate,
      durationMonths,
      totalDays: targetDays,
      daysPerWeek,
      difficulty,
      weeks: allWeeks,
    };

    res.setHeader('Cache-Control', 'no-store');
    res.json({ plan, source: 'ai' });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unexpected coaching API error';
    console.error('Error in /api/ai/generate-plan:', message);
    const isAuth = /PERMISSION_DENIED|API_KEY_INVALID|403|401/i.test(message);
    const isQuota = /RESOURCE_EXHAUSTED|429/i.test(message);
    res.status(isAuth ? 502 : isQuota ? 429 : 502).json({
      error: isAuth
        ? 'Plan creation is temporarily unavailable. Please try again shortly.'
        : isQuota
          ? 'Plan creation is busy right now. Please wait a moment and try again.'
          : 'Could not build a valid complete programme right now. Your answers are saved — please try again.',
      code: isAuth ? 'AI_AUTH_ERROR' : isQuota ? 'AI_QUOTA' : 'AI_ERROR',
    });
  }
});

app.post('/api/ai/adapt-session', aiRateLimit, async (req, res) => {
  const parsed = AdaptSessionRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Invalid workout feedback payload.',
      details: parsed.error.issues.slice(0, 4).map((i) => i.message),
      code: 'VALIDATION_ERROR',
    });
    return;
  }

  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error:
        'AI coaching service is unavailable right now. You can apply the local safety engine instead.',
      code: 'AI_UNAVAILABLE',
    });
    return;
  }

  const nextExerciseMap = new Map(
    (parsed.data.nextSession?.exercises || []).map((e) => [e.exerciseId, e]),
  );
  const goalFunctionalSet = FUNCTIONAL_SUPPORT_EXERCISE_IDS[parsed.data.goalId];
  const allowedPoolSet =
    parsed.data.allowedExerciseIds && parsed.data.allowedExerciseIds.length > 0
      ? new Set(parsed.data.allowedExerciseIds)
      : null;

  const isPartialSession =
    parsed.data.completedSession.completionStatus === 'partial' ||
    !parsed.data.completedSession.completedAsPlanned;
  const recentPartialCount = parsed.data.historySummary?.consistency.partialSessionsRecent ?? 0;
  const missedSessionsCount = parsed.data.historySummary?.consistency.missedSessionsEstimated ?? 0;
  const hasInsufficientHistory =
    parsed.data.historySummary !== undefined &&
    parsed.data.historySummary.previousWorkoutsCount === 0;
  const isHighFatigue =
    parsed.data.completedSession.difficultyRpe >= 9 ||
    parsed.data.completedSession.techniqueQuality === 'struggled' ||
    parsed.data.completedSession.recoveryState === 'fatigued';
  const hasPain = parsed.data.completedSession.painReported;
  const blockProgressionForHistory =
    isPartialSession ||
    recentPartialCount >= 2 ||
    missedSessionsCount >= 2 ||
    hasInsufficientHistory;

  const parseRepRangeHigh = (raw: string): number | null => {
    const nums = String(raw || '').match(/\d+(?:\.\d+)?/g);
    if (!nums || nums.length === 0) return null;
    const parsedNums = nums.map(Number).filter((n) => Number.isFinite(n) && n > 0);
    if (parsedNums.length === 0) return null;
    return Math.max(...parsedNums);
  };
  const isRepTargetIncrease = (baselineReps: string, proposedReps: string): boolean => {
    const baseHigh = parseRepRangeHigh(baselineReps);
    const propHigh = parseRepRangeHigh(proposedReps);
    if (baseHigh === null || propHigh === null) return false;
    return propHigh > baseHigh;
  };

  const prompt = `Review this completed workout and verified training history for goal "${parsed.data.goalTitle}" (${parsed.data.goalId}) in plan "${parsed.data.planTitle}" (difficulty: ${parsed.data.difficulty || 'normal'}, equipment: ${(parsed.data.equipment || ['none']).join(', ')}).
Recommend a safe, evidence-based adjustment for the next scheduled session ONLY (do NOT change the goal or difficulty).

Latest completed session:
${JSON.stringify(parsed.data.completedSession, null, 2)}

Verified training history (previous workouts, actual sets/reps/holds, personal bests, reassessments, consistency):
${JSON.stringify(parsed.data.historySummary || { previousWorkoutsCount: 0, note: 'No prior history provided' }, null, 2)}

Next scheduled session (null if final session of plan):
${JSON.stringify(parsed.data.nextSession, null, 2)}

Follow these scenario rules strictly:
- Scenario E (Pain priority): If painReported is true, set adjustmentType to "safety_pause" or "modify_for_recovery", set seekProfessionalAdvice to true for sharp/persistent/joint discomfort, and NEVER increase sets, reps, or intensity.
- Scenario F (Insufficient/no data): If previousWorkoutsCount is 0, keep adjustmentType "maintain" and do NOT invent trends or jump volume.
- Scenario C (Incomplete/partial workouts): If completionStatus is "partial", completedAsPlanned is false, or partialSessionsRecent >= 2, do NOT progress load; hold steady ("maintain") or gently deload ("deload") if effort was high.
- Scenario D (Missed sessions): If missedSessionsEstimated >= 2, use "maintain" for steady re-entry — never pile on extra volume to catch up.
- Scenario B (Unchanged or high fatigue): If RPE >= 9, struggled/fatigued_form, or recoveryState is fatigued, set "deload" or "modify_for_recovery". If performance is steady at RPE 7-8, use "maintain".
- Scenario A (Positive progress): Only choose "progress" when painReported is false, the session was completed as planned, techniqueQuality is "strict" or "mostly_good", RPE <= 6, recoveryState is "fresh" or "normal", and history supports readiness. Cap set increases at +1 set max per exercise.
- Exercise IDs: Only include exerciseId values present in nextSession.exercises (return [] if nextSession is null).
- Language: Plain everyday English. Mention only actual numbers from the payload — never fabricate progress or make medical/diagnostic claims for Knee Support, Carrying Angle, or Flat Feet.`;

  try {
    const interaction = await ai.interactions.create({
      model: AI_MODEL,
      system_instruction: SYSTEM_COACH_INSTRUCTION,
      input: prompt,
      generation_config: { thinking_level: 'minimal' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: ADAPT_JSON_SCHEMA,
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({
        error: 'The AI coach returned an empty adaptation response.',
        code: 'AI_EMPTY_RESPONSE',
      });
      return;
    }

    const rawParsed = JSON.parse(rawText);
    const validated = AdaptSessionResponseSchema.safeParse(rawParsed);
    if (!validated.success) {
      console.error(
        'Invalid /api/ai/adapt-session response shape:',
        validated.error.issues.slice(0, 4),
      );
      res.status(502).json({
        error: 'The AI coach returned an incomplete adjustment. You can apply local safety rules instead.',
        code: 'AI_INVALID_RESPONSE',
      });
      return;
    }

    // Strict server-side safety guards (Scenarios A-F):
    // 1. Pain always overrides progression.
    // 2. High fatigue / RPE >= 9 / struggled form blocks progression and shifts to deload.
    // 3. Partial sessions, repeated recent partials, missed sessions (>=2), or zero history block progression.
    const aiRequestedProgress = validated.data.adjustmentType === 'progress';
    let safeAdjustmentType = validated.data.adjustmentType;
    let overrideReason: 'pain' | 'fatigue' | 'partial' | 'missed' | 'history' | null = null;

    if (hasPain && safeAdjustmentType === 'progress') {
      safeAdjustmentType = 'safety_pause';
      overrideReason = 'pain';
    } else if (isHighFatigue && safeAdjustmentType === 'progress') {
      safeAdjustmentType = 'deload';
      overrideReason = 'fatigue';
    } else if (blockProgressionForHistory && safeAdjustmentType === 'progress') {
      safeAdjustmentType = 'maintain';
      if (isPartialSession || recentPartialCount >= 2) overrideReason = 'partial';
      else if (missedSessionsCount >= 2) overrideReason = 'missed';
      else overrideReason = 'history';
    }

    // 4. Only allow valid IDs from nextSession AND goal/equipment pool, and cap workload jumps.
    const safeChanges = validated.data.recommendedChanges
      .filter((change) => {
        if (!nextExerciseMap.has(change.exerciseId)) return false;
        if (goalFunctionalSet && !goalFunctionalSet.has(change.exerciseId)) return false;
        if (
          parsed.data.goalId === 'pushups' &&
          !/full\s*body/i.test(parsed.data.planTitle) &&
          (!PUSHUP_APPROVED_EXERCISE_IDS.has(change.exerciseId) ||
            PUSHUP_STRICT_WARMUP_IDS.has(change.exerciseId))
        ) {
          return false;
        }
        if (
          parsed.data.goalId === 'pullups' &&
          !/full\s*body/i.test(parsed.data.planTitle) &&
          (!PULLUP_APPROVED_EXERCISE_IDS.has(change.exerciseId) ||
            PULLUP_APPROVED_WARMUP_IDS.has(change.exerciseId))
        ) {
          return false;
        }
        if (allowedPoolSet && !allowedPoolSet.has(change.exerciseId)) return false;
        return true;
      })
      .map((change) => {
        const baseline = nextExerciseMap.get(change.exerciseId)!;
        const maxAllowedSets =
          safeAdjustmentType === 'progress'
            ? Math.min(6, baseline.sets + 1)
            : baseline.sets;
        const cappedSets = Math.min(maxAllowedSets, Math.max(1, change.newSets));
        const cappedRest =
          hasPain || safeAdjustmentType === 'safety_pause' || safeAdjustmentType === 'deload'
            ? Math.max(baseline.restSeconds, Math.min(240, change.newRestSeconds))
            : Math.min(240, Math.max(20, change.newRestSeconds));
        const safeReps =
          safeAdjustmentType === 'safety_pause'
            ? baseline.reps
            : (hasPain || isHighFatigue) && isRepTargetIncrease(baseline.reps, change.newReps)
              ? baseline.reps
              : safeAdjustmentType === 'maintain' && isRepTargetIncrease(baseline.reps, change.newReps)
                ? baseline.reps
                : change.newReps;
        return {
          ...change,
          newSets: cappedSets,
          newReps: safeReps,
          newRestSeconds: cappedRest,
        };
      });

    // Drop progression changes whenever safety guard downgraded AI "progress" to "maintain"/"deload"/"safety_pause".
    // Also drop no-op entries where sets, reps, and rest exactly match the baseline session.
    const dropAllForSafetyOverride =
      aiRequestedProgress &&
      (overrideReason === 'partial' || overrideReason === 'missed' || overrideReason === 'history');

    const finalChanges = dropAllForSafetyOverride
      ? []
      : safeChanges.filter((change) => {
          const baseline = nextExerciseMap.get(change.exerciseId);
          if (!baseline) return false;
          return (
            change.newSets !== baseline.sets ||
            change.newReps.trim().toLowerCase() !== baseline.reps.trim().toLowerCase() ||
            change.newRestSeconds !== baseline.restSeconds
          );
        });

    let finalHeadline = validated.data.headline;
    let finalExplanation = validated.data.explanation;
    let finalGuidance = validated.data.nextSessionGuidance;
    if (overrideReason === 'missed') {
      finalHeadline = 'Steady re-entry after missed sessions';
      finalExplanation = `There are ${missedSessionsCount} earlier scheduled sessions still unchecked. Keeping your next session steady protects consistency without piling on extra workload.`;
      finalGuidance = 'Complete the planned sets with crisp control before increasing reps or sets.';
    } else if (overrideReason === 'partial') {
      finalHeadline = 'Holding load steady after partial session';
      finalExplanation = 'Because recent planned sets were incomplete, workload stays steady so you can consolidate your current base first.';
      finalGuidance = 'Focus on finishing all planned sets cleanly before stepping up.';
    } else if (overrideReason === 'history') {
      finalHeadline = 'Baseline session logged — holding steady';
      finalExplanation = 'With no prior workout history to establish a trend yet, the next session stays as planned to confirm consistency.';
      finalGuidance = 'Log your completed reps or hold times cleanly again next session.';
    } else if (overrideReason === 'fatigue') {
      finalHeadline = 'Workload kept conservative for recovery';
      finalExplanation = 'High effort, fatigued recovery, or struggled form signals you should consolidate rather than progress load.';
      finalGuidance = 'Take generous rest and leave clean reps in reserve next session.';
    } else if (overrideReason === 'pain') {
      finalHeadline = 'Paused progression due to reported pain';
      finalExplanation = 'Because discomfort or pain was noted, progression is paused. Stop any aggravating movement and seek professional advice if symptoms persist.';
      finalGuidance = 'Keep the next session strictly light and pain-free or take extra rest.';
    }

    const isActionable = finalChanges.length > 0 && Boolean(parsed.data.nextSession);
    const adaptation = {
      ...validated.data,
      headline: finalHeadline,
      explanation: finalExplanation,
      nextSessionGuidance: finalGuidance,
      adjustmentType: safeAdjustmentType,
      recommendedChanges: finalChanges,
      seekProfessionalAdvice: overrideReason === 'pain' ? true : validated.data.seekProfessionalAdvice,
      ...(isActionable ? { status: 'pending' as const } : {}),
      targetDayId: parsed.data.nextSession?.id,
    };

    res.setHeader('Cache-Control', 'no-store');
    res.json({ adaptation, source: 'ai' });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unexpected coaching API error';
    console.error('Error in /api/ai/adapt-session:', message);
    res.status(502).json({
      error:
        'Unable to compute AI adaptation right now. You can apply local safety coaching rules instead.',
      code: 'AI_ERROR',
    });
  }
});

// Weekly Adaptive Push-ups endpoint: generates ONLY Week 2, 3, or 4 (or Week 1 retry)
app.post('/api/ai/generate-pushup-week', async (req, res) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'Weekly AI generation is temporarily unavailable. You can generate this week locally instead.',
      code: 'AI_UNAVAILABLE',
    });
    return;
  }

  const parsed = GeneratePushupWeekRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => i.message);
    res.status(400).json({
      error: details[0] || 'Please review your weekly Push-up parameters.',
      details,
      code: 'VALIDATION_ERROR',
    });
    return;
  }

  const {
    weekNumber,
    startDate,
    initialMaxReps,
    previousMaxReps,
    latestTestMaxReps,
    testSkipped,
    targetReps,
    minutesPerDay,
    profile,
    previousWeekSummary,
    availableExercises,
  } = parsed.data;

  const effectiveMax =
    typeof latestTestMaxReps === 'number' && Number.isFinite(latestTestMaxReps)
      ? latestTestMaxReps
      : previousMaxReps;

  const difficulty: 'beginner' | 'normal' | 'challenging' =
    parsed.data.difficulty ||
    (effectiveMax <= 5 ? 'beginner' : effectiveMax >= 20 ? 'challenging' : 'normal');

  const filteredExercises = filterExercisesForServer({
    availableExercises,
    selectedEquipment: profile.equipment,
    goalId: 'pushups',
    programKey: 'pushups',
    currentMaxReps: effectiveMax,
  });

  if (filteredExercises.length === 0) {
    res.status(400).json({
      error: 'No approved Push-up exercises match your equipment.',
      code: 'NO_COMPATIBLE_EXERCISES',
    });
    return;
  }

  try {
    const { week } = await generatePushupWeekWithAI({
      ai,
      weekNumber,
      startDate,
      initialMaxReps,
      previousMaxReps,
      latestTestMaxReps: latestTestMaxReps ?? null,
      testSkipped: Boolean(testSkipped),
      targetReps,
      minutesPerDay,
      difficulty,
      profile,
      previousWeekSummary,
      availableExercises: filteredExercises,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ week, source: 'ai' });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unexpected weekly coaching API error';
    console.error('Error in /api/ai/generate-pushup-week:', message);
    res.status(502).json({
      error: 'Could not generate next week with AI right now. You can retry or generate locally.',
      code: 'AI_ERROR',
    });
  }
});

// Weekly Adaptive Pull-ups endpoint: generates ONLY Week 2, 3, or 4 (or Week 1 retry)
app.post('/api/ai/generate-pullup-week', async (req, res) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'Weekly AI generation is temporarily unavailable. You can generate this week locally instead.',
      code: 'AI_UNAVAILABLE',
    });
    return;
  }

  const parsed = GeneratePushupWeekRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => i.message);
    res.status(400).json({
      error: details[0] || 'Please review your weekly Pull-up parameters.',
      details,
      code: 'VALIDATION_ERROR',
    });
    return;
  }

  const {
    weekNumber,
    startDate,
    initialMaxReps,
    previousMaxReps,
    latestTestMaxReps,
    testSkipped,
    targetReps,
    minutesPerDay,
    profile,
    previousWeekSummary,
    availableExercises,
  } = parsed.data;

  const effectiveMax =
    typeof latestTestMaxReps === 'number' && Number.isFinite(latestTestMaxReps)
      ? latestTestMaxReps
      : previousMaxReps;

  const difficulty: 'beginner' | 'normal' | 'challenging' =
    parsed.data.difficulty ||
    (effectiveMax <= 3 ? 'beginner' : effectiveMax >= PULLUP_ADVANCED_MIN_STRICT_REPS ? 'challenging' : 'normal');

  const filteredExercises = filterExercisesForServer({
    availableExercises,
    selectedEquipment: profile.equipment,
    goalId: 'pullups',
    programKey: 'pullups',
    currentMaxReps: effectiveMax,
  });

  if (filteredExercises.length === 0) {
    res.status(400).json({
      error: 'No approved Pull-up exercises available.',
      code: 'NO_COMPATIBLE_EXERCISES',
    });
    return;
  }

  try {
    const { week } = await generatePullupWeekWithAI({
      ai,
      weekNumber,
      startDate,
      initialMaxReps,
      previousMaxReps,
      latestTestMaxReps: latestTestMaxReps ?? null,
      testSkipped: Boolean(testSkipped),
      targetReps,
      minutesPerDay,
      difficulty,
      profile,
      previousWeekSummary,
      availableExercises: filteredExercises,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ week, source: 'ai' });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unexpected weekly coaching API error';
    console.error('Error in /api/ai/generate-pullup-week:', message);
    res.status(502).json({
      error: 'Could not generate next Pull-up week with AI right now. You can retry or generate locally.',
      code: 'AI_ERROR',
    });
  }
});

// Unknown API routes return clean JSON 404
app.all('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API route not found' });
});

async function startServer(): Promise<void> {
  const isProd = process.env.NODE_ENV === 'production';

  const httpServer = http.createServer(app);

  if (!isProd) {
    const { createServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use((req, res, next) => {
      if (
        req.path === '/' ||
        req.path === '/index.html' ||
        req.path === '/sw.js' ||
        req.path === '/registerSW.js' ||
        req.path === '/manifest.webmanifest'
      ) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      }
      next();
    });

    app.use(
      express.static(distDir, {
        index: false,
        maxAge: '7d',
        setHeaders(res, filePath) {
          if (
            filePath.endsWith('index.html') ||
            filePath.endsWith('sw.js') ||
            filePath.endsWith('registerSW.js') ||
            filePath.endsWith('.webmanifest')
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      }),
    );

    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.sendFile(indexHtml);
      } else {
        res.status(503).send('Application build not found.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Kinetic Coach server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
