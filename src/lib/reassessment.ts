import type {
  AssessmentProgramKey,
  AssessmentRecord,
  GoalId,
  PlanDurationMonths,
  TrainingPlan,
} from '../types/fitness';
import { sanitizeDocId } from './syncEngine';

export interface ReassessmentEntry {
  id: string;
  programKey: AssessmentProgramKey;
  goalId: GoalId;
  createdAt: string;
  metricLabel: string;
  unit: string;
  primaryValue: number | null;
  secondaryValue: number | null;
  secondaryLabel?: string;
  secondaryUnit?: string;
  comfortLabel?: string;
  notes?: string;
  baselineAssessmentId?: string;
  source?: 'local' | 'cloud';
}

export interface ReassessmentConfig {
  programKey: AssessmentProgramKey;
  goalId: GoalId;
  title: string;
  metricLabel: string;
  inputLabel: string;
  unit: string;
  placeholder: string;
  min: number;
  max: number;
  secondaryLabel?: string;
  secondaryUnit?: string;
  secondaryPlaceholder?: string;
  secondaryMin?: number;
  secondaryMax?: number;
  isFunctionalSupport: boolean;
  nonDiagnosticNote?: string;
  promptCopy: string;
}

const FUNCTIONAL_COMFORT_OPTIONS = [
  { value: 'no_discomfort', label: 'Comfortable — no discomfort' },
  { value: 'mild_stiffness', label: 'Mild stiffness / fatigue only' },
  { value: 'moderate_discomfort', label: 'Noticeable discomfort during movement' },
  { value: 'sharp_pain', label: 'Sharp or persistent discomfort (seek advice)' },
] as const;

export const REASSESSMENT_COMFORT_OPTIONS = FUNCTIONAL_COMFORT_OPTIONS;

export function getReassessmentConfig(programKey: AssessmentProgramKey): ReassessmentConfig {
  switch (programKey) {
    case 'pushups':
      return {
        programKey,
        goalId: 'pushups',
        title: 'Push-up Reassessment',
        metricLabel: 'Max strict push-ups',
        inputLabel: 'Clean push-ups in one set',
        unit: 'reps',
        placeholder: 'e.g. 15',
        min: 0,
        max: 200,
        isFunctionalSupport: false,
        promptCopy: 'Record one crisp, pain-free set when you feel fresh (never test when sore).',
      };
    case 'pullups':
      return {
        programKey,
        goalId: 'pullups',
        title: 'Pull-up Reassessment',
        metricLabel: 'Max strict pull-ups',
        inputLabel: 'Clean pull-ups in one set',
        unit: 'reps',
        placeholder: 'e.g. 5',
        min: 0,
        max: 100,
        secondaryLabel: 'Active dead hang',
        secondaryUnit: 'sec',
        secondaryPlaceholder: 'e.g. 30',
        secondaryMin: 0,
        secondaryMax: 300,
        isFunctionalSupport: false,
        promptCopy: 'Check pull-up reps and/or hang hold separately — skip if fatigued today.',
      };
    case 'full_body':
      return {
        programKey,
        goalId: 'lower_body',
        title: 'Full Body Check-in',
        metricLabel: 'Bodyweight squats',
        inputLabel: 'Controlled squats in one set',
        unit: 'reps',
        placeholder: 'e.g. 25',
        min: 0,
        max: 300,
        secondaryLabel: 'Plank hold',
        secondaryUnit: 'sec',
        secondaryPlaceholder: 'e.g. 60',
        secondaryMin: 0,
        secondaryMax: 600,
        isFunctionalSupport: false,
        promptCopy: 'Track lower-body reps and core hold separately to reflect honest progress.',
      };
    case 'knee_support':
      return {
        programKey,
        goalId: 'knee_alignment',
        title: 'Knee Support Check-in',
        metricLabel: 'Wall sit hold',
        inputLabel: 'Pain-free wall sit duration',
        unit: 'sec',
        placeholder: 'e.g. 40',
        min: 0,
        max: 300,
        isFunctionalSupport: true,
        nonDiagnosticNote:
          'Functional strength and comfort check only — not a medical assessment or structural diagnosis.',
        promptCopy: 'Log a comfortable hold and how your knees felt during everyday movement.',
      };
    case 'carrying_angle':
      return {
        programKey,
        goalId: 'carrying_angle',
        title: 'Carrying Angle Check-in',
        metricLabel: 'Wall push-ups',
        inputLabel: 'Controlled wall push-ups',
        unit: 'reps',
        placeholder: 'e.g. 12',
        min: 0,
        max: 150,
        isFunctionalSupport: true,
        nonDiagnosticNote:
          'Tracks upper-limb strength and comfort only — not a medical assessment or bone alignment diagnosis.',
        promptCopy: 'Check arm/shoulder comfort and smooth control without forcing range.',
      };
    case 'flat_feet':
      return {
        programKey,
        goalId: 'flat_feet',
        title: 'Flat Feet Check-in',
        metricLabel: 'Controlled calf raises',
        inputLabel: 'Slow calf raises (one set)',
        unit: 'reps',
        placeholder: 'e.g. 15',
        min: 0,
        max: 150,
        isFunctionalSupport: true,
        nonDiagnosticNote:
          'Tracks foot and ankle strength/comfort only — not a medical assessment or arch diagnosis.',
        promptCopy: 'Note steady heel raises and how your feet felt standing or walking.',
      };
  }
}

export function getReassessmentIntervalDays(durationMonths: PlanDurationMonths): number[] {
  if (durationMonths === 1) return [15, 30];
  if (durationMonths === 2) return [15, 30, 45, 60];
  return [21, 45, 65, 90];
}

export function isReassessmentRecord(record: AssessmentRecord): boolean {
  return record.answers?.recordType === 'reassessment';
}

function getComfortLabel(raw?: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw) return undefined;
  const hit = FUNCTIONAL_COMFORT_OPTIONS.find((o) => o.value === raw);
  return hit ? hit.label : raw;
}

export function extractReassessmentHistory(
  assessments: AssessmentRecord[],
  programKey: AssessmentProgramKey,
): ReassessmentEntry[] {
  const cfg = getReassessmentConfig(programKey);
  return assessments
    .filter((a) => isReassessmentRecord(a) && a.answers?.programKey === programKey)
    .map((a) => {
      const pv = Number(a.answers.actualValue);
      const sv = Number(a.answers.secondaryValue);
      return {
        id: a.id,
        programKey,
        goalId: a.goalId,
        createdAt: a.createdAt,
        metricLabel: typeof a.answers.metricLabel === 'string' ? a.answers.metricLabel : cfg.metricLabel,
        unit: typeof a.answers.unit === 'string' ? a.answers.unit : cfg.unit,
        primaryValue: Number.isFinite(pv) && a.answers.actualValue !== '' ? pv : null,
        secondaryValue:
          a.answers.secondaryValue !== undefined && a.answers.secondaryValue !== '' && Number.isFinite(sv)
            ? sv
            : null,
        secondaryLabel: cfg.secondaryLabel,
        secondaryUnit: cfg.secondaryUnit,
        comfortLabel: getComfortLabel(a.answers.functionalComfort),
        notes: typeof a.answers.notes === 'string' && a.answers.notes ? a.answers.notes : undefined,
        baselineAssessmentId:
          typeof a.answers.baselineAssessmentId === 'string'
            ? a.answers.baselineAssessmentId
            : undefined,
        source: a.answers.recordSource === 'cloud' ? ('cloud' as const) : ('local' as const),
      };
    })
    .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
}

export function extractBaselineMetricValue(
  programKey: AssessmentProgramKey,
  baseline: AssessmentRecord | null,
): { value: number | null; unit: string; secondaryValue: number | null; secondaryUnit?: string } {
  const cfg = getReassessmentConfig(programKey);
  if (!baseline) return { value: null, unit: cfg.unit, secondaryValue: null, secondaryUnit: cfg.secondaryUnit };
  const a = baseline.answers;
  const parseNum = (raw: unknown): number | null => {
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
    if (typeof raw === 'string' && raw.trim() !== '') {
      const m = raw.match(/\d+(?:\.\d+)?/);
      if (m) {
        const n = Number(m[0]);
        return Number.isFinite(n) ? n : null;
      }
    }
    return null;
  };

  if (programKey === 'pushups') {
    return { value: parseNum(a.currentMaxReps), unit: 'reps', secondaryValue: null };
  }
  if (programKey === 'pullups') {
    return {
      value: parseNum(a.currentMaxReps),
      unit: 'reps',
      secondaryValue: parseNum(a.deadHangSeconds),
      secondaryUnit: 'sec',
    };
  }
  if (programKey === 'full_body') {
    return {
      value: parseNum(a.currentSquats),
      unit: 'reps',
      secondaryValue: parseNum(a.plankSeconds),
      secondaryUnit: 'sec',
    };
  }
  return { value: null, unit: cfg.unit, secondaryValue: null };
}

export interface ReassessmentDueStatus {
  isDue: boolean;
  daysSinceLastCheck: number | null;
  nextMilestoneDay: number | null;
  message: string;
}

/**
 * Checks whether a periodic check-in is gently suggested based on plan start date
 * and completed check-in history. An uncompleted reassessment is NEVER marked as failed.
 */
export function getReassessmentDueStatus(params: {
  plan: TrainingPlan | null;
  history: ReassessmentEntry[];
  nowMs?: number;
}): ReassessmentDueStatus {
  const nowMs = params.nowMs ?? Date.now();
  const dayMs = 86_400_000;
  const plan = params.plan;

  if (!plan) {
    return {
      isDue: false,
      daysSinceLastCheck: null,
      nextMilestoneDay: null,
      message: 'Start a programme to unlock periodic check-ins.',
    };
  }

  const startMs = plan.startDate ? Date.parse(plan.startDate) : Date.parse(plan.createdAt);
  const currentPlanDay = Number.isFinite(startMs)
    ? Math.max(1, Math.floor((nowMs - startMs) / dayMs) + 1)
    : 1;
  const milestones = getReassessmentIntervalDays(plan.durationMonths);
  const nextMilestoneDay = milestones.find((d) => d > currentPlanDay) ?? milestones[milestones.length - 1];

  const latest = params.history[0] ?? null;
  const daysSinceLastCheck = latest
    ? Math.max(0, Math.floor((nowMs - (Date.parse(latest.createdAt) || nowMs)) / dayMs))
    : null;

  // Never prompt more frequently than every 12 days (avoids weekly max-testing)
  if (daysSinceLastCheck !== null && daysSinceLastCheck < 12) {
    return {
      isDue: false,
      daysSinceLastCheck,
      nextMilestoneDay,
      message: `Last check-in ${daysSinceLastCheck === 0 ? 'today' : `${daysSinceLastCheck}d ago`}. Next suggested check-in around Day ${nextMilestoneDay}.`,
    };
  }

  const passedMilestone = milestones.find((d) => currentPlanDay >= d);
  if (passedMilestone !== undefined && (daysSinceLastCheck === null || daysSinceLastCheck >= 12)) {
    return {
      isDue: true,
      daysSinceLastCheck,
      nextMilestoneDay,
      message: `Optional Day ${passedMilestone} check-in is available whenever you feel rested.`,
    };
  }

  return {
    isDue: false,
    daysSinceLastCheck,
    nextMilestoneDay,
    message: `Next optional check-in around Day ${nextMilestoneDay}.`,
  };
}

export function buildReassessmentRecord(params: {
  programKey: AssessmentProgramKey;
  durationMonths: PlanDurationMonths;
  actualValue: number;
  secondaryValue?: number | null;
  functionalComfort?: string;
  notes?: string;
  baselineAssessmentId?: string;
  recordSource: 'local' | 'cloud';
}): AssessmentRecord {
  const cfg = getReassessmentConfig(params.programKey);
  const nowIso = new Date().toISOString();
  const answers: AssessmentRecord['answers'] = {
    recordType: 'reassessment',
    programKey: params.programKey,
    metricLabel: cfg.metricLabel,
    unit: cfg.unit,
    actualValue: params.actualValue,
    recordSource: params.recordSource,
    recordedAt: nowIso,
  };
  if (typeof params.secondaryValue === 'number' && Number.isFinite(params.secondaryValue)) {
    answers.secondaryValue = params.secondaryValue;
  }
  if (params.functionalComfort) {
    answers.functionalComfort = params.functionalComfort;
  }
  if (params.notes && params.notes.trim()) {
    answers.notes = params.notes.trim().slice(0, 280);
  }
  if (params.baselineAssessmentId) {
    answers.baselineAssessmentId = params.baselineAssessmentId;
  }

  return {
    id: sanitizeDocId(`reassess-${params.programKey}-${Date.now()}`),
    goalId: cfg.goalId,
    durationMonths: params.durationMonths,
    answers,
    createdAt: nowIso,
  };
}

export function compareReassessmentToBaseline(params: {
  latest: ReassessmentEntry | null;
  previous: ReassessmentEntry | null;
  baselineValue: number | null;
  unit: string;
}): { label: string; delta: number | null } | null {
  const { latest, previous, baselineValue, unit } = params;
  if (!latest || latest.primaryValue === null) return null;
  const hasPrev =
    previous !== null && previous !== undefined && previous.primaryValue !== null;
  const reference = hasPrev ? previous.primaryValue : baselineValue;
  if (reference === null) {
    return {
      label: `Latest recorded: ${latest.primaryValue} ${unit}`,
      delta: null,
    };
  }
  const delta = Math.round((latest.primaryValue - reference) * 100) / 100;
  const refName = hasPrev ? 'previous check-in' : 'baseline';
  const sign = delta > 0 ? '+' : '';
  return {
    label:
      delta === 0
        ? `No change vs ${refName} (${latest.primaryValue} ${unit})`
        : `${reference} → ${latest.primaryValue} ${unit} (${sign}${delta} vs ${refName})`,
    delta,
  };
}

export function formatReassessmentSummariesForAI(entries: ReassessmentEntry[]): { date: string; summary: string }[] {
  return entries.slice(0, 4).map((e) => {
    const parts: string[] = [];
    if (e.primaryValue !== null) parts.push(`${e.metricLabel}: ${e.primaryValue} ${e.unit}`);
    if (e.secondaryValue !== null && e.secondaryLabel) {
      parts.push(`${e.secondaryLabel}: ${e.secondaryValue} ${e.secondaryUnit || ''}`.trim());
    }
    if (e.comfortLabel) parts.push(`Comfort: ${e.comfortLabel}`);
    return {
      date: (e.createdAt || '').slice(0, 10),
      summary: parts.join('; ').slice(0, 180) || 'Check-in recorded',
    };
  });
}
