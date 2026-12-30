import { getExerciseById } from '../data/exercises';
import type {
  AdaptationHistoryContext,
  ExerciseCompletionStatus,
  ExerciseMetricType,
  ExercisePerformanceComparison,
  GoalConsistencySummary,
  LoggedExercise,
  TrainingPlan,
  WorkoutCompletionStatus,
  WorkoutLog,
} from '../types/fitness';

export interface ParsedPrescription {
  raw: string;
  mode: 'fixed' | 'range' | 'ambiguous';
  metricType: ExerciseMetricType;
  /** Canonical unit stored for numeric logging ('reps', 'sec', 'm', 'km', 'yd', 'ft', 'mi', or '') */
  unit: string;
  /** Short human unit label displayed next to the input */
  unitLabel: string;
  min: number | null;
  max: number | null;
  /** Sensible default value for user confirmation (never concatenates ranges; null if ambiguous) */
  suggestedValue: number | null;
  perSide: boolean;
  /** Original unit text when converted (e.g. 'min' converted to 'sec') */
  sourceUnit?: string;
}

export interface SetValueValidation {
  valid: boolean;
  value: number | null;
  error: string | null;
}

export interface ExercisePersonalBest {
  exerciseId: string;
  name: string;
  metricType: ExerciseMetricType;
  unit: string;
  bestValue: number;
  achievedAt: string;
}

export interface WorkoutExerciseSummary {
  completedExercises: LoggedExercise[];
  skippedExercises: LoggedExercise[];
  partialExercises: LoggedExercise[];
  unfinishedExercises: LoggedExercise[];
  completedSets: number;
  totalSets: number;
}

const MAX_BY_METRIC: Record<ExerciseMetricType, number> = {
  reps: 500,
  time: 3600,
  distance: 100000,
  unknown: 500,
};

function detectPerSide(raw: string): boolean {
  return /\b(each|per)\s*(side|leg|arm|foot|hand)\b|\be\.?s\.?\b/i.test(raw);
}

function normalizeUnitToken(raw: string): {
  metricType: ExerciseMetricType;
  unit: string;
  unitLabel: string;
  multiplier: number;
  sourceUnit?: string;
} | null {
  const lower = raw.toLowerCase();

  // Check minutes first so "min" is never mistaken for meters ("m")
  if (/\b(minutes?|mins?)\b|\d\s*min\b/i.test(lower)) {
    return {
      metricType: 'time',
      unit: 'sec',
      unitLabel: 'sec',
      multiplier: 60,
      sourceUnit: 'min',
    };
  }

  // Seconds / hold durations
  if (/\b(seconds?|secs?)\b|\d\s*s\b(?!\s*et)/i.test(lower)) {
    return {
      metricType: 'time',
      unit: 'sec',
      unitLabel: 'sec',
      multiplier: 1,
    };
  }

  // Explicit distance units
  if (/\b(kilometers?|kilometres?|km)\b/i.test(lower)) {
    return { metricType: 'distance', unit: 'km', unitLabel: 'km', multiplier: 1 };
  }
  if (/\b(meters?|metres?)\b|\d\s*m\b(?!\s*(?:in|ax))/i.test(lower)) {
    return { metricType: 'distance', unit: 'm', unitLabel: 'm', multiplier: 1 };
  }
  if (/\b(yards?|yds?)\b/i.test(lower)) {
    return { metricType: 'distance', unit: 'yd', unitLabel: 'yd', multiplier: 1 };
  }
  if (/\b(feet|foot|ft)\b/i.test(lower)) {
    return { metricType: 'distance', unit: 'ft', unitLabel: 'ft', multiplier: 1 };
  }
  if (/\b(miles?|mi)\b/i.test(lower)) {
    return { metricType: 'distance', unit: 'mi', unitLabel: 'mi', multiplier: 1 };
  }

  // Explicit repetition wording
  if (/\b(reps?|repetitions?)\b/i.test(lower)) {
    return { metricType: 'reps', unit: 'reps', unitLabel: 'reps', multiplier: 1 };
  }

  // "hold" wording without explicit seconds usually refers to seconds
  if (/\bhold\b/i.test(lower)) {
    return { metricType: 'time', unit: 'sec', unitLabel: 'sec', multiplier: 1 };
  }

  return null;
}

/**
 * Parses an exercise prescription string into a structured representation.
 * Never concatenates range endpoints (e.g. "8–10 reps" => min: 8, max: 10, suggestedValue: 8).
 * Never invents numbers for ambiguous or qualitative strings.
 */
export function parsePrescription(
  raw: string,
  catalogIsTimeBased = false,
): ParsedPrescription {
  const cleaned = String(raw || '').trim();
  const perSide = detectPerSide(cleaned);

  if (!cleaned) {
    return {
      raw: '',
      mode: 'ambiguous',
      metricType: catalogIsTimeBased ? 'time' : 'unknown',
      unit: catalogIsTimeBased ? 'sec' : '',
      unitLabel: catalogIsTimeBased ? 'sec' : '',
      min: null,
      max: null,
      suggestedValue: null,
      perSide: false,
    };
  }

  // Clearly qualitative / non-fixed prescriptions
  if (/\b(amrap|max\s*effort|to\s*failure|as\s*many|until\s+tired|feel|easy|comfort)\b/i.test(cleaned)) {
    const unitInfo = normalizeUnitToken(cleaned);
    const metricType: ExerciseMetricType =
      unitInfo?.metricType ?? (catalogIsTimeBased ? 'time' : 'reps');
    return {
      raw: cleaned,
      mode: 'ambiguous',
      metricType,
      unit: unitInfo?.unit ?? (metricType === 'time' ? 'sec' : 'reps'),
      unitLabel: unitInfo?.unitLabel ?? (metricType === 'time' ? 'sec' : 'reps'),
      min: null,
      max: null,
      suggestedValue: null,
      perSide,
    };
  }

  const detectedUnit = normalizeUnitToken(cleaned);
  const metricType: ExerciseMetricType =
    detectedUnit?.metricType ?? (catalogIsTimeBased ? 'time' : 'reps');
  const unit = detectedUnit?.unit ?? (metricType === 'time' ? 'sec' : 'reps');
  const unitLabel = detectedUnit?.unitLabel ?? (metricType === 'time' ? 'sec' : 'reps');
  const multiplier = detectedUnit?.multiplier ?? 1;

  // Match a range first: "8-10", "8–10", "8 — 10", "8 to 10", "30-45 sec"
  const rangeMatch = cleaned.match(
    /(\d+(?:\.\d+)?)\s*(?:[-–—~]|\bto\b)\s*(\d+(?:\.\d+)?)/i,
  );
  if (rangeMatch) {
    const a = Number(rangeMatch[1]);
    const b = Number(rangeMatch[2]);
    if (Number.isFinite(a) && Number.isFinite(b) && a > 0 && b > 0) {
      const low = Math.min(a, b) * multiplier;
      const high = Math.max(a, b) * multiplier;
      // Avoid rounding distance decimals unnecessarily
      const roundVal = (n: number) =>
        metricType === 'distance' ? Math.round(n * 100) / 100 : Math.round(n);
      const min = roundVal(low);
      const max = roundVal(high);
      return {
        raw: cleaned,
        mode: min === max ? 'fixed' : 'range',
        metricType,
        unit,
        unitLabel,
        min,
        max,
        suggestedValue: min,
        perSide,
        sourceUnit: detectedUnit?.sourceUnit,
      };
    }
  }

  // Match a single leading numeric prescription (must not be followed by "/" or another ambiguous ratio)
  const singleMatch = cleaned.match(/^[^\d]*?(\d+(?:\.\d+)?)(?:\b|$)/);
  if (singleMatch) {
    const rawNum = Number(singleMatch[1]);
    // Ensure there isn't a second unrelated number like "2 x 10" causing wrong interpretation
    const restAfter = cleaned.slice((singleMatch.index ?? 0) + singleMatch[0].length);
    const hasMultiplication = /^\s*[x×]\s*\d+/i.test(restAfter);
    if (!hasMultiplication && Number.isFinite(rawNum) && rawNum > 0) {
      const scaled = rawNum * multiplier;
      const value =
        metricType === 'distance' ? Math.round(scaled * 100) / 100 : Math.round(scaled);
      return {
        raw: cleaned,
        mode: 'fixed',
        metricType,
        unit,
        unitLabel,
        min: value,
        max: value,
        suggestedValue: value,
        perSide,
        sourceUnit: detectedUnit?.sourceUnit,
      };
    }
  }

  return {
    raw: cleaned,
    mode: 'ambiguous',
    metricType: detectedUnit?.metricType ?? (catalogIsTimeBased ? 'time' : 'unknown'),
    unit: detectedUnit?.unit ?? (catalogIsTimeBased ? 'sec' : ''),
    unitLabel: detectedUnit?.unitLabel ?? (catalogIsTimeBased ? 'sec' : ''),
    min: null,
    max: null,
    suggestedValue: null,
    perSide,
  };
}

/**
 * Validates a user-entered actual performance value for a single set before completing/saving.
 */
export function validateSetValueInput(
  rawInput: string,
  metricType: ExerciseMetricType,
  unitLabel: string,
): SetValueValidation {
  const trimmed = String(rawInput ?? '').trim();
  if (!trimmed) {
    const label = unitLabel || (metricType === 'time' ? 'seconds' : 'reps');
    return {
      valid: false,
      value: null,
      error: `Enter your completed ${label} before completing this set.`,
    };
  }

  // Reject ranges, concatenation punctuation, or trailing non-numeric text
  if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) {
    return {
      valid: false,
      value: null,
      error: 'Enter a single positive number (for example 8 or 30).',
    };
  }

  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return {
      valid: false,
      value: null,
      error: 'Value must be greater than zero.',
    };
  }

  if (metricType === 'reps' && !Number.isInteger(parsed)) {
    return {
      valid: false,
      value: null,
      error: 'Repetitions must be a whole number.',
    };
  }

  const maxAllowed = MAX_BY_METRIC[metricType] ?? 500;
  if (parsed > maxAllowed) {
    const unitDesc = unitLabel ? ` ${unitLabel}` : '';
    return {
      valid: false,
      value: null,
      error: `Value looks too high (max ${maxAllowed}${unitDesc}).`,
    };
  }

  return { valid: true, value: parsed, error: null };
}

/**
 * Parses a strictly single numeric value from a stored actualReps string.
 * Rejects concatenated/range strings like "8–10" rather than turning them into "810".
 */
export function parseStrictActualValue(
  raw: string | undefined,
  actualValue?: number,
): number | null {
  if (typeof actualValue === 'number' && Number.isFinite(actualValue) && actualValue > 0) {
    return actualValue;
  }
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return null;
  if (/[-–—~]|\bto\b/i.test(trimmed)) return null;
  const match = trimmed.match(/^(\d+(?:\.\d{1,2})?)\s*(?:reps?|sec(?:onds?)?|s|m|km|yd|ft|mi)?$/i);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isFinite(num) && num > 0 ? num : null;
}

/**
 * Resolves the metric type and unit for a LoggedExercise (supporting both new logs and legacy logs).
 */
export function inferExerciseMetric(ex: Pick<LoggedExercise, 'exerciseId' | 'targetReps' | 'metricType' | 'unit'>): {
  metricType: ExerciseMetricType;
  unit: string;
} {
  if (ex.metricType && ex.unit) {
    return { metricType: ex.metricType, unit: ex.unit };
  }
  const catalog = getExerciseById(ex.exerciseId);
  const parsed = parsePrescription(ex.targetReps, Boolean(catalog?.isTimeBased));
  return {
    metricType: parsed.metricType,
    unit: parsed.unit || (parsed.metricType === 'time' ? 'sec' : parsed.metricType === 'reps' ? 'reps' : ''),
  };
}

/**
 * Returns the highest completed numeric repetition count strictly from rep-based,
 * non-skipped exercises. Timed holds and distance values are intentionally excluded.
 */
export function computeWorkoutBestRepsOnly(exercises: LoggedExercise[]): number | undefined {
  let best: number | undefined;
  for (const ex of exercises) {
    if (ex.skipped) continue;
    const { metricType } = inferExerciseMetric(ex);
    if (metricType !== 'reps') continue;
    for (const s of ex.sets) {
      if (!s.completed) continue;
      const val = parseStrictActualValue(s.actualReps, s.actualValue);
      if (val !== null && Number.isInteger(val) && val <= MAX_BY_METRIC.reps) {
        if (best === undefined || val > best) best = val;
      }
    }
  }
  return best;
}

/**
 * Returns the highest completed value for a given metric type within a single workout,
 * excluding skipped exercises and incompatible units.
 */
export function computeWorkoutBestByMetric(
  exercises: LoggedExercise[],
  targetMetric: Exclude<ExerciseMetricType, 'unknown'>,
): { value: number; unit: string; exerciseName: string } | null {
  let best: { value: number; unit: string; exerciseName: string } | null = null;
  for (const ex of exercises) {
    if (ex.skipped) continue;
    const { metricType, unit } = inferExerciseMetric(ex);
    if (metricType !== targetMetric) continue;
    for (const s of ex.sets) {
      if (!s.completed) continue;
      const val = parseStrictActualValue(s.actualReps, s.actualValue);
      if (val === null || val > MAX_BY_METRIC[targetMetric]) continue;
      if (!best || val > best.value) {
        best = { value: val, unit, exerciseName: ex.name };
      }
    }
  }
  return best;
}

/**
 * Computes personal bests scoped strictly to (exerciseId, metricType) so unrelated
 * exercises and incompatible units are never compared together.
 */
export function computeExercisePersonalBests(
  workouts: WorkoutLog[],
): ExercisePersonalBest[] {
  const map = new Map<string, ExercisePersonalBest>();

  for (const w of workouts) {
    for (const ex of w.exercises || []) {
      if (ex.skipped) continue;
      const { metricType, unit } = inferExerciseMetric(ex);
      if (metricType === 'unknown') continue;
      for (const s of ex.sets || []) {
        if (!s.completed) continue;
        const val = parseStrictActualValue(s.actualReps, s.actualValue);
        if (val === null || val > MAX_BY_METRIC[metricType]) continue;
        // For reps, keep integers only
        if (metricType === 'reps' && !Number.isInteger(val)) continue;
        const key = `${ex.exerciseId}::${metricType}`;
        const prev = map.get(key);
        if (!prev || val > prev.bestValue) {
          map.set(key, {
            exerciseId: ex.exerciseId,
            name: ex.name,
            metricType,
            unit: s.unit || unit,
            bestValue: val,
            achievedAt: w.createdAt,
          });
        }
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
}

export function formatMetricValue(value: number, metricType: ExerciseMetricType, unit: string): string {
  if (metricType === 'time') {
    if (value >= 60 && value % 60 === 0) return `${value / 60} min`;
    return `${value} sec`;
  }
  if (metricType === 'distance') {
    return `${value} ${unit || 'm'}`;
  }
  return `${value} ${value === 1 ? 'rep' : 'reps'}`;
}

export function summarizeWorkoutExercises(exercises: LoggedExercise[]): WorkoutExerciseSummary {
  const completedExercises: LoggedExercise[] = [];
  const skippedExercises: LoggedExercise[] = [];
  const partialExercises: LoggedExercise[] = [];
  const unfinishedExercises: LoggedExercise[] = [];
  let completedSets = 0;
  let totalSets = 0;

  for (const ex of exercises) {
    const done = ex.sets.filter((s) => s.completed).length;
    const total = ex.sets.length;
    completedSets += done;
    totalSets += total;

    if (ex.skipped && done === 0) {
      skippedExercises.push(ex);
    } else if (total > 0 && done === total) {
      completedExercises.push(ex);
    } else if (done > 0) {
      partialExercises.push(ex);
    } else {
      unfinishedExercises.push(ex);
    }
  }

  return {
    completedExercises,
    skippedExercises,
    partialExercises,
    unfinishedExercises,
    completedSets,
    totalSets,
  };
}

/**
 * Resolves honest completion status for an individual logged exercise.
 * Skipped or unstarted exercises are never treated as completed.
 */
export function resolveExerciseStatus(ex: LoggedExercise): ExerciseCompletionStatus {
  const done = (ex.sets || []).filter((s) => s.completed).length;
  const total = (ex.sets || []).length;
  if (ex.skipped && done === 0) return 'skipped';
  if (total > 0 && done >= total) return 'completed';
  if (done > 0) return 'partial';
  return 'unstarted';
}

/**
 * Produces a clean prescribed-vs-actual snapshot when saving a completed workout log.
 * Uncompleted sets and skipped exercises NEVER retain prescribed values as actual results.
 */
export function finalizeLoggedExercisesForSave(
  exercises: LoggedExercise[],
  prescribedRestByExerciseId?: Record<string, number>,
): LoggedExercise[] {
  return exercises.map((ex) => {
    const completedSetsCount = (ex.sets || []).filter((s) => s.completed).length;
    const status = resolveExerciseStatus(ex);
    const prescribedSets = ex.prescribedSets ?? ex.targetSets;
    const prescribedReps = ex.prescribedReps ?? ex.targetReps;
    const prescribedRestSeconds =
      ex.prescribedRestSeconds ?? prescribedRestByExerciseId?.[ex.exerciseId];

    const sanitizedSets = (ex.sets || []).map((s) => {
      if (!s.completed || ex.skipped) {
        return {
          setNumber: s.setNumber,
          targetReps: s.targetReps,
          actualReps: '',
          unit: s.unit,
          completed: false,
        };
      }
      const strictVal = parseStrictActualValue(s.actualReps, s.actualValue);
      return {
        setNumber: s.setNumber,
        targetReps: s.targetReps,
        actualReps: strictVal !== null ? String(strictVal) : s.actualReps.trim(),
        actualValue: strictVal ?? undefined,
        unit: s.unit,
        completed: true,
      };
    });

    return {
      ...ex,
      prescribedSets,
      prescribedReps,
      ...(typeof prescribedRestSeconds === 'number' && Number.isFinite(prescribedRestSeconds)
        ? { prescribedRestSeconds }
        : {}),
      completedSetsCount,
      status,
      skipped: status === 'skipped',
      sets: sanitizedSets,
    };
  });
}

/**
 * Classifies an entire workout log into completed, partial, or modified (pain noted).
 */
export function classifyWorkoutStatus(w: WorkoutLog): WorkoutCompletionStatus {
  if (w.feedback?.painReported) return 'modified';
  if (
    w.feedback?.completionStatus === 'completed' ||
    w.feedback?.completionStatus === 'partial' ||
    w.feedback?.completionStatus === 'modified'
  ) {
    return w.feedback.completionStatus;
  }
  const summary = summarizeWorkoutExercises(w.exercises || []);
  if (summary.skippedExercises.length > 0) return 'partial';
  if (summary.totalSets > 0 && summary.completedSets < summary.totalSets) return 'partial';
  if (!w.feedback?.completedAsPlanned && summary.completedSets < summary.totalSets) return 'partial';
  return 'completed';
}

/**
 * Compares previous vs latest valid recorded performance strictly within the same
 * (exerciseId, metricType). Never mixes reps, seconds, or distance.
 * Skipped, incomplete, and invalid sets are excluded.
 */
export function computeExercisePerformanceComparisons(
  workouts: WorkoutLog[],
): ExercisePerformanceComparison[] {
  const sortedAsc = [...workouts].sort(
    (a, b) => (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0),
  );

  // Key: `${exerciseId}::${metricType}` -> chronological valid session bests
  const series = new Map<
    string,
    {
      exerciseId: string;
      name: string;
      metricType: Exclude<ExerciseMetricType, 'unknown'>;
      unit: string;
      entries: { value: number; date: string }[];
    }
  >();

  for (const w of sortedAsc) {
    for (const ex of w.exercises || []) {
      if (ex.skipped) continue;
      const { metricType, unit } = inferExerciseMetric(ex);
      if (metricType === 'unknown') continue;

      let sessionBest: number | null = null;
      let resolvedUnit = unit;
      for (const s of ex.sets || []) {
        if (!s.completed) continue;
        const val = parseStrictActualValue(s.actualReps, s.actualValue);
        if (val === null || val > MAX_BY_METRIC[metricType]) continue;
        if (metricType === 'reps' && !Number.isInteger(val)) continue;
        if (sessionBest === null || val > sessionBest) {
          sessionBest = val;
          resolvedUnit = s.unit || unit;
        }
      }

      if (sessionBest === null) continue;
      const key = `${ex.exerciseId}::${metricType}`;
      const existing = series.get(key);
      if (!existing) {
        series.set(key, {
          exerciseId: ex.exerciseId,
          name: ex.name,
          metricType,
          unit: resolvedUnit,
          entries: [{ value: sessionBest, date: w.createdAt }],
        });
      } else {
        existing.entries.push({ value: sessionBest, date: w.createdAt });
      }
    }
  }

  const comparisons: ExercisePerformanceComparison[] = [];
  for (const item of series.values()) {
    if (item.entries.length < 2) continue;
    const latest = item.entries[item.entries.length - 1];
    const previous = item.entries[item.entries.length - 2];
    const pb = Math.max(...item.entries.map((e) => e.value));
    const delta = Math.round((latest.value - previous.value) * 100) / 100;
    comparisons.push({
      exerciseId: item.exerciseId,
      name: item.name,
      metricType: item.metricType,
      unit: item.unit,
      previousValue: previous.value,
      previousDate: previous.date,
      latestValue: latest.value,
      latestDate: latest.date,
      delta,
      personalBest: pb,
      isPersonalBest: latest.value >= pb && latest.value > previous.value,
    });
  }

  return comparisons.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Computes honest per-goal consistency and missed/partial counts from real logged workouts
 * and scheduled dates on the active plan.
 */
export function computeGoalConsistency(
  workouts: WorkoutLog[],
  activePlan: TrainingPlan | null,
  nowMs: number = Date.now(),
): GoalConsistencySummary {
  const dayMs = 86_400_000;
  const cutoff14 = nowMs - 14 * dayMs;
  const cutoff28 = nowMs - 28 * dayMs;
  const todayIso = new Date(nowMs).toISOString().slice(0, 10);

  let fullCompletedCount = 0;
  let partialCount = 0;
  let modifiedPainCount = 0;
  let skippedExerciseTotal = 0;
  let last14DaysLogged = 0;
  let last28DaysLogged = 0;

  for (const w of workouts) {
    const status = classifyWorkoutStatus(w);
    if (status === 'modified') modifiedPainCount += 1;
    else if (status === 'partial') partialCount += 1;
    else fullCompletedCount += 1;

    const exSummary = summarizeWorkoutExercises(w.exercises || []);
    skippedExerciseTotal += exSummary.skippedExercises.length;

    const ts = Date.parse(w.createdAt) || 0;
    if (ts >= cutoff14) last14DaysLogged += 1;
    if (ts >= cutoff28) last28DaysLogged += 1;
  }

  let plannedSessionsTotal = 0;
  let plannedSessionsCompleted = 0;
  let plannedSessionsElapsed = 0;
  let estimatedMissedSessions = 0;

  if (activePlan) {
    for (const wk of activePlan.weeks || []) {
      for (const d of wk.days || []) {
        plannedSessionsTotal += 1;
        if (d.completed) plannedSessionsCompleted += 1;
        if (d.scheduledDate && d.scheduledDate < todayIso) {
          plannedSessionsElapsed += 1;
          if (!d.completed) estimatedMissedSessions += 1;
        }
      }
    }
  }

  return {
    totalLogged: workouts.length,
    fullCompletedCount,
    partialCount,
    modifiedPainCount,
    skippedExerciseTotal,
    last14DaysLogged,
    last28DaysLogged,
    plannedSessionsCompleted,
    plannedSessionsTotal,
    plannedSessionsElapsed,
    estimatedMissedSessions,
  };
}

/**
 * Builds a compact, validated history summary sent to /api/ai/adapt-session so the AI
 * can ground its recommendation in real recorded performance rather than guesswork.
 */
export function computeWorkoutHistoryContext(params: {
  workouts: WorkoutLog[];
  activePlan: TrainingPlan | null;
  reassessmentSummaries?: { date: string; summary: string }[];
  nowMs?: number;
}): AdaptationHistoryContext {
  const sortedDesc = [...params.workouts].sort(
    (a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0),
  );
  const recent = sortedDesc.slice(0, 6);
  const consistency = computeGoalConsistency(params.workouts, params.activePlan, params.nowMs);
  const pbs = computeExercisePersonalBests(params.workouts).slice(0, 8);

  const recentSessions = recent.map((w) => {
    const summary = summarizeWorkoutExercises(w.exercises || []);
    const highlights: string[] = [];
    for (const ex of (w.exercises || []).slice(0, 4)) {
      if (ex.skipped) {
        highlights.push(`${ex.name}: skipped`);
        continue;
      }
      const { metricType, unit } = inferExerciseMetric(ex);
      const completedVals = (ex.sets || [])
        .filter((s) => s.completed)
        .map((s) => parseStrictActualValue(s.actualReps, s.actualValue))
        .filter((v): v is number => v !== null);
      if (completedVals.length === 0) continue;
      const best = Math.max(...completedVals);
      highlights.push(
        `${ex.name}: ${completedVals.length}/${(ex.sets || []).length} sets, best ${formatMetricValue(best, metricType, unit)}`,
      );
    }

    return {
      date: (w.createdAt || '').slice(0, 10),
      dayTitle: (w.dayTitle || '').slice(0, 80),
      status: classifyWorkoutStatus(w),
      difficultyRpe: w.feedback?.difficultyRpe ?? 5,
      techniqueQuality: w.feedback?.techniqueQuality ?? 'mostly_good',
      recoveryState: w.feedback?.recoveryState ?? 'normal',
      painReported: Boolean(w.feedback?.painReported),
      completedSets: summary.completedSets,
      totalSets: summary.totalSets,
      skippedCount: summary.skippedExercises.length,
      highlights: highlights.slice(0, 4),
    };
  });

  const partialSessionsRecent = recentSessions.filter((s) => s.status === 'partial').length;

  return {
    previousWorkoutsCount: params.workouts.length,
    recentSessions,
    personalBests: pbs.map((pb) => ({
      name: pb.name.slice(0, 80),
      metricType: pb.metricType as Exclude<ExerciseMetricType, 'unknown'>,
      value: pb.bestValue,
      unit: pb.unit,
    })),
    reassessments: (params.reassessmentSummaries || []).slice(0, 4),
    consistency: {
      last14DaysLogged: consistency.last14DaysLogged,
      last28DaysLogged: consistency.last28DaysLogged,
      partialSessionsRecent,
      missedSessionsEstimated: consistency.estimatedMissedSessions,
    },
  };
}

export type ResolvedAdaptationDecision = 'pending' | 'accepted' | 'declined' | 'superseded' | null;

/**
 * Resolves the authoritative decision state for a workout's actionable adaptation
 * recommendation from the plan day's decision metadata, keeping the original
 * workout log immutable (matching firestore.rules) and backward-compatible.
 */
export function resolveWorkoutAdaptationDecision(
  workout: WorkoutLog,
  plans: TrainingPlan[],
): { status: ResolvedAdaptationDecision; decidedAt?: string } {
  const adaptation = workout.adaptation;
  if (!adaptation || !Array.isArray(adaptation.recommendedChanges) || adaptation.recommendedChanges.length === 0) {
    return { status: null };
  }

  const targetDayId = adaptation.targetDayId;
  const parentPlan = plans.find((p) => p.id === workout.planId);
  if (parentPlan && targetDayId) {
    for (const wk of parentPlan.weeks || []) {
      const targetDay = (wk.days || []).find((d) => d.id === targetDayId);
      if (!targetDay) continue;

      const decisionMatch = (targetDay.adaptationDecisions || []).find(
        (dec) => dec.sourceWorkoutId === workout.id,
      );
      if (decisionMatch) {
        return { status: decisionMatch.status, decidedAt: decisionMatch.decidedAt };
      }

      if (targetDay.appliedAdaptation?.sourceWorkoutId === workout.id) {
        return { status: 'accepted', decidedAt: targetDay.appliedAdaptation.appliedAt };
      }
      if (targetDay.declinedAdaptation?.sourceWorkoutId === workout.id) {
        return { status: 'declined', decidedAt: targetDay.declinedAdaptation.declinedAt };
      }

      if (
        targetDay.pendingAdaptation &&
        targetDay.pendingAdaptation.recommendedChanges.length > 0
      ) {
        if (
          targetDay.pendingAdaptationSourceWorkoutId === workout.id ||
          (!targetDay.pendingAdaptationSourceWorkoutId &&
            targetDay.pendingAdaptation.headline === adaptation.headline)
        ) {
          return { status: 'pending' };
        }
      }

      // Legacy fallback for pre-sourceWorkoutId plans
      if (
        targetDay.appliedAdaptation &&
        !targetDay.appliedAdaptation.sourceWorkoutId &&
        targetDay.appliedAdaptation.headline === adaptation.headline
      ) {
        return { status: 'accepted', decidedAt: targetDay.appliedAdaptation.appliedAt };
      }
      if (
        targetDay.declinedAdaptation &&
        !targetDay.declinedAdaptation.sourceWorkoutId &&
        targetDay.declinedAdaptation.headline === adaptation.headline
      ) {
        return { status: 'declined', decidedAt: targetDay.declinedAdaptation.declinedAt };
      }

      return { status: 'superseded' };
    }
  }

  if (adaptation.status === 'accepted' || adaptation.status === 'declined') {
    return { status: adaptation.status, decidedAt: adaptation.decidedAt };
  }
  return { status: null };
}
