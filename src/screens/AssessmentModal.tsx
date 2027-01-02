import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Loader2,
  RotateCcw,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { requestAIPlan } from '../lib/api';
import { AssessmentVisual } from '../components/AssessmentVisual';
import {
  buildAssessmentAnswersPayload,
  DIFFICULTY_OPTIONS,
  DURATION_OPTIONS,
  findAssessmentForProgram,
  getFieldOptionLabel,
  GOAL_ASSESSMENT_FLOWS,
  isAssessmentFieldVisible,
  normalizeSavedAssessmentAnswers,
  resolveProgramKey,
  validateAssessmentField,
  type AssessmentFieldDef,
} from '../data/assessments';
import { buildKnockKneesPlan } from '../lib/knockKnees';
import { getTargetDaysForDuration } from '../lib/programDuration';
import type {
  AssessmentRecord,
  ExperienceLevel,
  GoalId,
  PlanDurationMonths,
  ProgramDifficulty,
} from '../types/fitness';

const LOADING_MESSAGES = [
  'Reviewing your answers and starting ability…',
  'Structuring training and recovery days…',
  'Balancing progression across every week…',
  'Preparing your complete schedule…',
];

function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function sanitizeGenerationError(raw: unknown): string {
  const msg = raw instanceof Error ? raw.message : '';
  if (!msg) {
    return 'Could not build your programme right now. Your answers are saved — please try again.';
  }
  const technicalPattern = /\b(gemini|llm|openai|anthropic|json|schema|prompt|token|api|endpoint|model|vertex)\b/i;
  if (technicalPattern.test(msg)) {
    return 'Could not build a complete programme right now. Your answers are saved — please try again.';
  }
  return msg;
}

function hasAnyDraftAnswer(answers: Record<string, string | string[]>): boolean {
  return Object.values(answers).some((val) =>
    Array.isArray(val) ? val.length > 0 : String(val ?? '').trim().length > 0,
  );
}

interface AssessmentModalProps {
  goalId: GoalId;
  isFullBody?: boolean;
  onClose: () => void;
  onPlanCreated?: (planId: string) => void;
}

export const AssessmentModal: React.FC<AssessmentModalProps> = ({
  goalId,
  isFullBody = false,
  onClose,
  onPlanCreated,
}) => {
  const {
    user,
    profile,
    assessments,
    assessmentDrafts,
    saveAssessmentAndPlan,
    saveAssessmentDraft,
    clearAssessmentDraft,
  } = useApp();

  useBodyScrollLock(true);

  const programKey = resolveProgramKey(goalId, isFullBody);
  const flow = GOAL_ASSESSMENT_FLOWS[programKey];

  // Total interactive steps = flow question steps + 1 final Review & Generate step
  const reviewStepIndex = flow.steps.length;
  const totalSteps = flow.steps.length + 1;

  // Initialize ONCE from this specific goal's draft, or else this goal's saved record (never another goal's!)
  const initialState = useRef<{
    stepIndex: number;
    durationMonths: PlanDurationMonths;
    difficulty: ProgramDifficulty;
    answers: Record<string, string | string[]>;
    restoredFromDraft: boolean;
  } | null>(null);

  if (initialState.current === null) {
    const existingDraft = assessmentDrafts[programKey];
    const savedForGoal = findAssessmentForProgram(assessments, programKey);
    const hasDraft = Boolean(
      existingDraft &&
        (existingDraft.stepIndex > 0 || hasAnyDraftAnswer(existingDraft.answers || {})),
    );

    // Build merged source preserving draft priority over saved record
    const mergedRaw: Record<string, unknown> = {
      ...(savedForGoal?.answers || {}),
      ...(existingDraft?.answers || {}),
    };
    if (existingDraft?.difficulty) {
      mergedRaw.difficulty = existingDraft.difficulty;
    }

    const normalized = normalizeSavedAssessmentAnswers(
      programKey,
      mergedRaw,
      profile.experience,
    );

    const rawStartDuration: PlanDurationMonths =
      existingDraft?.durationMonths === 1 ||
      existingDraft?.durationMonths === 2 ||
      existingDraft?.durationMonths === 3
        ? existingDraft.durationMonths
        : savedForGoal?.durationMonths === 1 ||
            savedForGoal?.durationMonths === 2 ||
            savedForGoal?.durationMonths === 3
          ? savedForGoal.durationMonths
          : 1;
    const startDuration: PlanDurationMonths = flow.fixedDurationMonths || rawStartDuration;

    const clampedStep =
      existingDraft && Number.isInteger(existingDraft.stepIndex)
        ? Math.min(reviewStepIndex, Math.max(0, existingDraft.stepIndex))
        : 0;

    initialState.current = {
      stepIndex: clampedStep,
      durationMonths: startDuration,
      difficulty: normalized.difficulty,
      answers: normalized.answers,
      restoredFromDraft: hasDraft,
    };
  }

  const [stepIndex, setStepIndex] = useState<number>(initialState.current.stepIndex);
  const [durationMonths, setDurationMonths] = useState<PlanDurationMonths>(
    initialState.current.durationMonths,
  );
  const [difficulty, setDifficulty] = useState<ProgramDifficulty>(
    initialState.current.difficulty,
  );
  const [answers, setAnswers] = useState<Record<string, string | string[]>>(
    initialState.current.answers,
  );
  const [showRestoredNote, setShowRestoredNote] = useState<boolean>(
    initialState.current.restoredFromDraft,
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [loadingMsgIdx, setLoadingMsgIdx] = useState(0);
  const [savedOutcome, setSavedOutcome] = useState<{
    savedLocally: boolean;
    syncedToCloud: boolean;
    savedAt: string;
  } | null>(null);

  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const hasSavedRef = useRef(false);
  const inFlightRef = useRef(false);

  // Rotate calm, jargon-free progress messages while generating a programme
  useEffect(() => {
    if (!saving) {
      setLoadingMsgIdx(0);
      return;
    }
    const timer = window.setInterval(() => {
      setLoadingMsgIdx((prev) => (prev + 1) % LOADING_MESSAGES.length);
    }, 3600);
    return () => window.clearInterval(timer);
  }, [saving]);

  // Focus management & Escape-to-close (draft stays auto-saved)
  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeBtnRef.current?.focus();
    return () => {
      previousFocusRef.current?.focus();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [saving, onClose]);

  // Auto-save per-goal draft on every answer, duration, difficulty, or step change
  useEffect(() => {
    if (hasSavedRef.current || savedOutcome) return;
    saveAssessmentDraft({
      programKey,
      stepIndex,
      durationMonths,
      difficulty,
      answers,
      updatedAt: new Date().toISOString(),
    });
  }, [programKey, stepIndex, durationMonths, difficulty, answers, savedOutcome, saveAssessmentDraft]);

  const fieldLookup = useMemo(() => {
    const map = new Map<string, AssessmentFieldDef>();
    for (const s of flow.steps) {
      for (const f of s.fields) {
        map.set(f.id, f);
      }
    }
    return map;
  }, [flow.steps]);

  const scrollToTop = () => {
    scrollBodyRef.current?.scrollTo({ top: 0 });
  };

  const setFieldValue = (id: string, val: string | string[]) => {
    hasSavedRef.current = false;
    setAnswers((prev) => ({ ...prev, [id]: val }));
    if (fieldErrors[id]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
  };

  const toggleMultiOption = (field: AssessmentFieldDef, value: string) => {
    const current = Array.isArray(answers[field.id]) ? (answers[field.id] as string[]) : [];
    const tappedOpt = field.options?.find((o) => o.value === value);
    let next: string[];

    if (tappedOpt?.exclusive) {
      next = current.includes(value) ? [] : [value];
    } else {
      const exclusiveValues = new Set(
        (field.options || []).filter((o) => o.exclusive).map((o) => o.value),
      );
      const withoutExclusives = current.filter((v) => !exclusiveValues.has(v));
      next = withoutExclusives.includes(value)
        ? withoutExclusives.filter((v) => v !== value)
        : [...withoutExclusives, value];
    }
    setFieldValue(field.id, next);
  };

  const handleStartOver = () => {
    const empty = normalizeSavedAssessmentAnswers(programKey, {}, profile.experience);
    hasSavedRef.current = false;
    clearAssessmentDraft(programKey);
    setAnswers(empty.answers);
    setDurationMonths(flow.fixedDurationMonths || 1);
    setDifficulty(empty.difficulty);
    setFieldErrors({});
    setGenError(null);
    setShowRestoredNote(false);
    setStepIndex(0);
    scrollToTop();
  };

  const validateSingleField = (field: AssessmentFieldDef) => {
    const raw =
      field.type === 'duration'
        ? durationMonths
        : field.type === 'difficulty'
          ? difficulty
          : answers[field.id];
    const err = validateAssessmentField(field, raw);
    setFieldErrors((prev) => {
      const next = { ...prev };
      if (err) next[field.id] = err;
      else delete next[field.id];
      return next;
    });
    return err === null;
  };

  const validateStepAt = (idx: number): boolean => {
    const stepDef = flow.steps[idx];
    if (!stepDef) return true;
    const errs: Record<string, string> = {};
    for (const f of stepDef.fields) {
      if (!isAssessmentFieldVisible(f, answers)) continue;
      const raw =
        f.type === 'duration'
          ? flow.fixedDurationMonths || durationMonths
          : f.type === 'difficulty'
            ? difficulty
            : answers[f.id];
      const err = validateAssessmentField(f, raw);
      if (err) errs[f.id] = err;
    }
    if ((programKey === 'pushups' || programKey === 'pullups') && !errs.currentMaxReps && !errs.targetReps) {
      const cur = Number(answers.currentMaxReps);
      const tgt = Number(answers.targetReps);
      if (Number.isFinite(cur) && Number.isFinite(tgt) && tgt < cur) {
        errs.targetReps = 'Choose a target equal to or higher than your current max.';
      }
    }
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleBack = () => {
    setFieldErrors({});
    if (savedOutcome) {
      setSavedOutcome(null);
      hasSavedRef.current = false;
      setStepIndex(0);
      scrollToTop();
      return;
    }
    if (stepIndex > 0) {
      setStepIndex((prev) => prev - 1);
      scrollToTop();
    } else {
      onClose();
    }
  };

  const handleNext = () => {
    if (!validateStepAt(stepIndex)) return;
    setFieldErrors({});
    setStepIndex((prev) => Math.min(reviewStepIndex, prev + 1));
    scrollToTop();
  };

  const handleGeneratePlan = async () => {
    if (saving || inFlightRef.current) return;
    setGenError(null);

    // Validate every step before generating; jump directly to the first invalid step
    for (let i = 0; i < flow.steps.length; i += 1) {
      const stepDef = flow.steps[i];
      const errs: Record<string, string> = {};
      for (const f of stepDef.fields) {
        if (!isAssessmentFieldVisible(f, answers)) continue;
        const raw =
          f.type === 'duration'
            ? flow.fixedDurationMonths || durationMonths
            : f.type === 'difficulty'
              ? difficulty
              : answers[f.id];
        const err = validateAssessmentField(f, raw);
        if (err) errs[f.id] = err;
      }
      if ((programKey === 'pushups' || programKey === 'pullups') && !errs.currentMaxReps && !errs.targetReps) {
        const cur = Number(answers.currentMaxReps);
        const tgt = Number(answers.targetReps);
        if (Number.isFinite(cur) && Number.isFinite(tgt) && tgt < cur) {
          errs.targetReps = 'Choose a target equal to or higher than your current max.';
        }
      }
      if (Object.keys(errs).length > 0) {
        setStepIndex(i);
        setFieldErrors(errs);
        scrollToTop();
        return;
      }
    }

    inFlightRef.current = true;
    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const effectiveDuration: PlanDurationMonths = flow.fixedDurationMonths || durationMonths;
      const safeAge =
        Number.isInteger(profile.age) && profile.age >= 13 && profile.age <= 100
          ? profile.age
          : 25;

      // For Push-ups & Pull-ups, derive training intensity automatically from actual starting ability & profile (no extra question)
      const effectiveDifficulty: ProgramDifficulty =
        programKey === 'pushups'
          ? (() => {
              const cur = Number(answers.currentMaxReps || 0);
              if (cur <= 5) return 'beginner';
              if (cur >= 20) return 'challenging';
              return 'normal';
            })()
          : programKey === 'pullups'
            ? (() => {
                const cur = Number(answers.currentMaxReps || 0);
                if (cur <= 3) return 'beginner';
                if (cur >= 8) return 'challenging';
                return 'normal';
              })()
            : difficulty;

      const assessmentPayload = buildAssessmentAnswersPayload(
        flow,
        answers,
        effectiveDuration,
        safeAge,
        effectiveDifficulty,
      );

      const rawExp = String(answers.experience ?? '').trim();
      const resolvedExperience: ExperienceLevel =
        rawExp === 'beginner' || rawExp === 'intermediate' || rawExp === 'advanced'
          ? rawExp
          : profile.experience;

      const rawEquip = Array.isArray(answers.equipment)
        ? answers.equipment
            .map((e) => String(e).trim().slice(0, 40))
            .filter(Boolean)
            .slice(0, 12)
        : [];
      const resolvedEquipment = rawEquip.length > 0 ? rawEquip : profile.equipment.slice(0, 12);

      const safeGender =
        profile.gender === 'female' ||
        profile.gender === 'male' ||
        profile.gender === 'non_binary' ||
        profile.gender === 'prefer_not_to_say'
          ? profile.gender
          : undefined;

      const plan =
        programKey === 'knee_support'
          ? buildKnockKneesPlan({
              startDate: todayIsoDate(),
              profile: {
                ...profile,
                age: safeAge,
                experience: resolvedExperience,
                equipment: resolvedEquipment,
                gender: safeGender,
              },
              minutesPerDay: Number(answers.minutesPerDay || 25),
              hasKneePain: String(answers.hasKneePain || 'no_pain'),
              kneePainLocation:
                answers.hasKneePain && answers.hasKneePain !== 'no_pain'
                  ? String(answers.kneePainLocation || '')
                  : undefined,
            })
          : await requestAIPlan({
              goalId: flow.goalId,
              durationMonths: effectiveDuration,
              difficulty: effectiveDifficulty,
              startDate: todayIsoDate(),
              profile: {
                ...profile,
                age: safeAge,
                experience: resolvedExperience,
                equipment: resolvedEquipment,
                gender: safeGender,
              },
              assessment: assessmentPayload,
              goalTitleOverride: programKey === 'full_body' ? 'Full Body Workout' : undefined,
              fullBody: programKey === 'full_body',
            });

      const record: AssessmentRecord = {
        id: `assess-${programKey}-${Date.now()}`,
        goalId: flow.goalId,
        durationMonths: effectiveDuration,
        answers: assessmentPayload,
        createdAt: nowIso,
      };

      await saveAssessmentAndPlan(record, plan);
      hasSavedRef.current = true;
      clearAssessmentDraft(programKey);

      if (onPlanCreated) {
        onPlanCreated(plan.id);
      } else {
        setSavedOutcome({
          savedLocally: true,
          syncedToCloud: Boolean(user),
          savedAt: nowIso,
        });
        scrollToTop();
      }
    } catch (err) {
      setGenError(sanitizeGenerationError(err));
      scrollToTop();
    } finally {
      inFlightRef.current = false;
      setSaving(false);
    }
  };

  const formatSummaryValue = (fieldId: string, suffix?: string): string => {
    const field = fieldLookup.get(fieldId);
    const raw = answers[fieldId];
    if (!field) return '';
    if (field.type === 'multiselect') {
      const arr = Array.isArray(raw) ? raw : [];
      if (arr.length === 0) return '';
      return arr.map((v) => getFieldOptionLabel(field, v)).join(', ');
    }
    const str = String(raw ?? '').trim();
    if (!str) return '';
    if (field.type === 'select') {
      return getFieldOptionLabel(field, str);
    }
    if (suffix && !str.toLowerCase().includes(suffix.toLowerCase())) {
      return `${str} ${suffix}`;
    }
    return str;
  };

  const findStepIndexForField = (fieldId: string): number =>
    flow.steps.findIndex((s) => s.fields.some((f) => f.id === fieldId));

  const currentStep = stepIndex < reviewStepIndex ? flow.steps[stepIndex] : null;
  const progressPct = savedOutcome
    ? 100
    : Math.round(((stepIndex + 1) / totalSteps) * 100);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4 overscroll-contain touch-none kinetic-backdrop-enter"
      role="dialog"
      aria-modal="true"
      aria-labelledby="assessment-title"
    >
      <div className="relative w-full sm:max-w-xl max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-[var(--kc-surface)] border border-[var(--kc-border)] overflow-hidden touch-auto kinetic-sheet-enter">
        {/* Header */}
        <div className="px-4 sm:px-6 pt-3.5 pb-3 border-b border-[var(--kc-border)] shrink-0 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              {!savedOutcome && stepIndex > 0 && (
                <button
                  type="button"
                  onClick={handleBack}
                  disabled={saving}
                  aria-label="Previous step"
                  className="min-h-[44px] min-w-[44px] -ml-2 inline-flex items-center justify-center rounded-xl text-[var(--kc-ink-muted)] hover:bg-[var(--kc-surface-muted)] hover:text-[var(--kc-ink)] shrink-0 transition-colors"
                >
                  <ArrowLeft className="w-5 h-5" aria-hidden="true" />
                </button>
              )}
              <div className="min-w-0">
                <p className="text-xs font-medium text-[var(--kc-accent-text)] tabular-nums">
                  {savedOutcome
                    ? 'Complete'
                    : stepIndex === reviewStepIndex
                      ? `Final step · ${totalSteps} of ${totalSteps}`
                      : `Step ${stepIndex + 1} of ${totalSteps}`}
                </p>
                <h2
                  id="assessment-title"
                  className="font-display text-lg font-bold text-[var(--kc-ink)] truncate"
                >
                  {flow.title}
                </h2>
              </div>
            </div>

            <button
              ref={closeBtnRef}
              type="button"
              disabled={saving}
              onClick={onClose}
              aria-label="Close assessment"
              className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl text-[var(--kc-ink-muted)] hover:bg-[var(--kc-surface-muted)] hover:text-[var(--kc-ink)] shrink-0 disabled:opacity-40 transition-colors"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          <div
            role="progressbar"
            aria-valuenow={progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`${flow.shortTitle} assessment progress`}
            className="h-1.5 w-full rounded-full bg-[var(--kc-surface-muted)] overflow-hidden"
          >
            <div
              className="h-full rounded-full bg-[var(--kc-accent)] transition-all duration-200 ease-out"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Scrollable Body */}
        <div
          ref={scrollBodyRef}
          className="px-4 sm:px-6 py-4 sm:py-5 flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-5"
        >
          {saving ? (
            <div
              role="status"
              aria-live="polite"
              aria-busy="true"
              className="py-12 px-2 flex flex-col items-center justify-center text-center space-y-4"
            >
              <div className="w-14 h-14 rounded-2xl bg-[var(--kc-accent-soft)] border border-[var(--kc-accent-stroke)]/30 flex items-center justify-center">
                <Loader2
                  className="w-7 h-7 text-[var(--kc-accent-text)] animate-spin"
                  aria-hidden="true"
                />
              </div>
              <div className="space-y-1.5 max-w-xs">
                <h3 className="font-display text-xl font-bold text-[var(--kc-ink)]">
                  Building your plan
                </h3>
                <p className="text-sm text-[var(--kc-ink-muted)] leading-relaxed min-h-[2.5rem]">
                  {LOADING_MESSAGES[loadingMsgIdx]}
                </p>
              </div>
              <p className="text-xs text-[var(--kc-ink-muted)] max-w-xs leading-relaxed tabular-nums">
                {programKey === 'knee_support'
                  ? 'Organizing your repeatable weekly Knock Knees routine.'
                  : `Creating your ${durationMonths}-month ${flow.shortTitle} schedule (${getTargetDaysForDuration(durationMonths)} days).`}
              </p>
            </div>
          ) : savedOutcome ? (
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <CheckCircle2
                  className="w-6 h-6 text-[var(--kc-accent-text)] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <h3 className="font-display text-xl font-bold text-[var(--kc-ink)]">
                    Assessment saved
                  </h3>
                  <p className="mt-1 text-sm text-[var(--kc-ink-muted)] leading-relaxed">
                    Your {flow.shortTitle} answers are saved
                    {user
                      ? savedOutcome.syncedToCloud
                        ? ' and synced to your account.'
                        : ' on this device and queued to sync automatically.'
                      : ' automatically on this device.'}
                  </p>
                </div>
              </div>

              <div className="rounded-2xl bg-[var(--kc-bg)] border border-[var(--kc-border)] divide-y divide-[var(--kc-border)]">
                <div className="px-4 py-2.5 flex items-baseline justify-between gap-3 text-xs sm:text-sm">
                  <span className="text-[var(--kc-ink-muted)]">Schedule</span>
                  <span className="font-medium text-[var(--kc-ink)] tabular-nums">
                    {programKey === 'knee_support'
                      ? 'Repeatable weekly routine'
                      : programKey === 'pushups' || programKey === 'pullups'
                        ? '30 Days / 4 Weeks'
                        : `${durationMonths} ${durationMonths === 1 ? 'Month' : 'Months'}`}
                  </span>
                </div>
                {programKey !== 'pushups' &&
                  programKey !== 'pullups' &&
                  programKey !== 'knee_support' && (
                    <div className="px-4 py-2.5 flex items-baseline justify-between gap-3 text-xs sm:text-sm">
                      <span className="text-[var(--kc-ink-muted)]">Intensity</span>
                      <span className="font-medium text-[var(--kc-ink)] capitalize">{difficulty}</span>
                    </div>
                  )}
                {flow.summaryFields.map((sf) => {
                  const formatted = formatSummaryValue(sf.id, sf.suffix);
                  if (!formatted) return null;
                  return (
                    <div
                      key={sf.id}
                      className="px-4 py-2.5 flex items-baseline justify-between gap-3 text-xs sm:text-sm"
                    >
                      <span className="text-[var(--kc-ink-muted)] shrink-0">{sf.label}</span>
                      <span className="font-medium text-[var(--kc-ink)] text-right break-words min-w-0">
                        {formatted}
                      </span>
                    </div>
                  );
                })}
              </div>

              {flow.disclaimer && (
                <p className="text-xs text-[var(--kc-ink-muted)] leading-relaxed">
                  {flow.disclaimer}
                </p>
              )}
            </div>
          ) : currentStep ? (
            <div className="space-y-5">
              {/* Quiet restored-draft strip with safe reset */}
              {showRestoredNote && (
                <div className="flex items-center justify-between gap-3 pb-2.5 border-b border-[var(--kc-border)] text-xs">
                  <span className="text-[var(--kc-ink-muted)]">Saved progress restored</span>
                  <button
                    type="button"
                    onClick={handleStartOver}
                    className="inline-flex items-center gap-1 font-semibold text-[var(--kc-accent-text)] hover:underline whitespace-nowrap shrink-0 min-h-[32px]"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Start over</span>
                  </button>
                </div>
              )}

              {/* Clear non-diagnostic note on Step 1 for functional-support goals */}
              {stepIndex === 0 && flow.disclaimer && (
                <p className="border-l-2 border-[var(--kc-accent-stroke)] pl-3 py-0.5 text-xs text-[var(--kc-ink-muted)] leading-relaxed">
                  {flow.disclaimer}
                </p>
              )}

              {(programKey === 'pushups' || programKey === 'pullups') && (
                <div className="rounded-2xl bg-gradient-to-br from-[#101B3D] to-[#087F73] text-white p-4 space-y-1.5 shadow-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#FFB39F]">
                      30 Days / 4 Weeks
                    </span>
                    <span className="text-xs font-semibold text-white/90 tabular-nums">
                      Single programme
                    </span>
                  </div>
                  <p className="text-xs text-white/85 leading-relaxed">
                    Profile used automatically: {profile.age} yrs
                    {typeof profile.heightCm === 'number' ? ` · ${profile.heightCm} cm` : ''}
                    {typeof profile.weightKg === 'number' ? ` · ${profile.weightKg} kg` : ''}
                    {profile.gender && profile.gender !== 'prefer_not_to_say'
                      ? ` · ${profile.gender.replace(/_/g, ' ')}`
                      : ''}
                    . No repeat questions.
                  </p>
                </div>
              )}

              <div className="space-y-1">
                <h3 className="font-display text-xl font-bold text-[var(--kc-ink)] text-balance">
                  {currentStep.title}
                </h3>
                {currentStep.description && (
                  <p className="text-sm text-[var(--kc-ink-muted)] leading-relaxed">
                    {currentStep.description}
                  </p>
                )}
              </div>

              <div className="space-y-5">
                {currentStep.fields
                  .filter((field) => isAssessmentFieldVisible(field, answers))
                  .map((field) => {
                  const err = fieldErrors[field.id];
                  const inputId = `assess-${programKey}-${field.id}`;
                  const errId = `${inputId}-err`;
                  const currentVal = answers[field.id];
                  const showAdvisory =
                    field.advisoryWhen &&
                    (Array.isArray(currentVal)
                      ? currentVal.some((v) => field.advisoryWhen!.values.includes(v))
                      : field.advisoryWhen.values.includes(String(currentVal ?? '')));

                  const hasVisualOptions = Boolean(field.options?.some((o) => Boolean(o.visual)));
                  const gridColsClass =
                    field.layout === 'grid3'
                      ? 'grid-cols-3 gap-2'
                      : field.layout === 'grid2'
                        ? 'grid-cols-2 gap-2.5'
                        : 'grid-cols-1 gap-2';

                  return (
                    <div key={field.id} className="space-y-2">
                      {field.type !== 'duration' && field.type !== 'difficulty' ? (
                        <label
                          htmlFor={
                            field.type === 'number' || field.type === 'text' ? inputId : undefined
                          }
                          className="block text-sm font-semibold text-[var(--kc-ink)]"
                        >
                          {field.label}
                          {!field.required && (
                            <span className="ml-1 font-normal text-[var(--kc-ink-muted)]">
                              (Optional)
                            </span>
                          )}
                        </label>
                      ) : (
                        <p className="text-sm font-semibold text-[var(--kc-ink)]">{field.label}</p>
                      )}

                      {field.helper && (
                        <p className="text-xs text-[var(--kc-ink-muted)] leading-relaxed -mt-1">
                          {field.helper}
                        </p>
                      )}

                      {/* Numeric baseline input with optional visual preset cards & reference */}
                      {field.type === 'number' && (
                        <div className="space-y-2.5">
                          {field.presets && field.presets.length > 0 && (
                            <div
                              className="grid grid-cols-3 gap-2"
                              role="group"
                              aria-label={`${field.label} quick choices`}
                            >
                              {field.presets.map((preset) => {
                                const isPicked = String(currentVal ?? '').trim() === preset.value;
                                return (
                                  <button
                                    key={preset.value}
                                    type="button"
                                    aria-pressed={isPicked}
                                    onClick={() => setFieldValue(field.id, preset.value)}
                                    className={`min-h-[58px] px-2.5 py-2 rounded-xl border text-left transition-all ${
                                      isPicked
                                        ? 'bg-gradient-to-br from-[#101B3D] to-[#087F73] border-[#087F73] text-white shadow-sm'
                                        : 'bg-[var(--kc-surface)] border-[var(--kc-border)] text-[var(--kc-ink)] hover:border-[#087F73]/50'
                                    }`}
                                  >
                                    <span className="block font-display text-base font-extrabold tabular-nums leading-tight">
                                      {preset.label}
                                    </span>
                                    {preset.sub && (
                                      <span
                                        className={`block mt-0.5 text-[10px] leading-tight truncate ${
                                          isPicked ? 'text-white/80' : 'text-[var(--kc-ink-muted)]'
                                        }`}
                                      >
                                        {preset.sub}
                                      </span>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                          <div className="flex items-center gap-3">
                            {field.visualRef && (
                              <div className="w-24 sm:w-28 shrink-0 rounded-xl border border-[var(--kc-border)] overflow-hidden">
                                <AssessmentVisual visualKey={field.visualRef} />
                              </div>
                            )}
                            <div className="relative flex-1 max-w-[200px]">
                              <input
                                id={inputId}
                                type="text"
                                inputMode="numeric"
                                pattern="[0-9]*"
                                autoComplete="off"
                                aria-invalid={Boolean(err)}
                                aria-describedby={err ? errId : undefined}
                                placeholder={field.placeholder || 'Enter number'}
                                value={String(currentVal ?? '')}
                                onChange={(e) => setFieldValue(field.id, e.target.value)}
                                onBlur={() => validateSingleField(field)}
                                className={`w-full min-h-[48px] pl-3.5 ${
                                  field.unit ? 'pr-14' : 'pr-3.5'
                                } rounded-xl bg-[var(--kc-bg)] border text-base font-medium tabular-nums text-[var(--kc-ink)] placeholder:text-[var(--kc-ink-muted)]/60 transition-colors ${
                                  err ? 'border-red-500' : 'border-[var(--kc-border)] focus:border-[var(--kc-accent-stroke)]'
                                }`}
                              />
                              {field.unit && (
                                <span
                                  aria-hidden="true"
                                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-medium text-[var(--kc-ink-muted)]"
                                >
                                  {field.unit}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Single-select option cards (visual 2/3-col grid or compact list) */}
                      {field.type === 'select' && field.options && (
                        <div
                          className={`grid ${gridColsClass}`}
                          role="radiogroup"
                          aria-label={field.label}
                          aria-invalid={Boolean(err)}
                          aria-describedby={err ? errId : undefined}
                        >
                          {field.options.map((opt) => {
                            const selected = String(currentVal ?? '') === opt.value;
                            if (opt.visual) {
                              const compact3 = field.layout === 'grid3';
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  role="radio"
                                  aria-checked={selected}
                                  onClick={() => setFieldValue(field.id, opt.value)}
                                  className={`relative w-full p-2 rounded-xl border text-left flex flex-col gap-1.5 transition-all min-w-0 ${
                                    selected
                                      ? 'bg-[var(--kc-accent-soft)] border-[var(--kc-accent-stroke)] ring-1 ring-[var(--kc-accent-stroke)]/30'
                                      : err
                                        ? 'bg-[var(--kc-surface)] border-red-400'
                                        : 'bg-[var(--kc-surface)] border-[var(--kc-border)] hover:border-[var(--kc-border-strong)]'
                                  }`}
                                >
                                  <AssessmentVisual
                                    visualKey={opt.visual}
                                    selected={selected}
                                    className={compact3 ? '!aspect-[16/11]' : ''}
                                  />
                                  {selected && (
                                    <span
                                      aria-hidden="true"
                                      className="absolute top-3 right-3 w-5 h-5 rounded-full bg-[var(--kc-accent)] text-[var(--kc-accent-on)] flex items-center justify-center"
                                    >
                                      <Check className="w-3 h-3 stroke-[3]" />
                                    </span>
                                  )}
                                  <div className="px-0.5 min-w-0">
                                    <span
                                      className={`block font-display font-semibold leading-snug ${
                                        compact3 ? 'text-xs' : 'text-[13px] sm:text-sm'
                                      } ${
                                        selected ? 'text-[var(--kc-accent-text)]' : 'text-[var(--kc-ink)]'
                                      }`}
                                    >
                                      {opt.label}
                                    </span>
                                    {opt.sub && (
                                      <span className="block text-[11px] text-[var(--kc-ink-muted)] leading-tight mt-0.5">
                                        {opt.sub}
                                      </span>
                                    )}
                                  </div>
                                </button>
                              );
                            }

                            return (
                              <button
                                key={opt.value}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                onClick={() => setFieldValue(field.id, opt.value)}
                                className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left transition-all flex items-center justify-between gap-2 min-w-0 ${
                                  selected
                                    ? 'bg-[var(--kc-accent-soft)] border-[var(--kc-accent-stroke)] text-[var(--kc-accent-text)]'
                                    : err
                                      ? 'bg-[var(--kc-surface)] border-red-400 text-[var(--kc-ink)]'
                                      : 'bg-[var(--kc-surface)] border-[var(--kc-border)] text-[var(--kc-ink)] hover:border-[var(--kc-border-strong)]'
                                }`}
                              >
                                <span className="min-w-0">
                                  <span className="block text-sm font-semibold leading-snug">
                                    {opt.label}
                                  </span>
                                  {opt.sub && (
                                    <span className="block text-[11px] text-[var(--kc-ink-muted)] leading-tight mt-0.5">
                                      {opt.sub}
                                    </span>
                                  )}
                                </span>
                                <span
                                  aria-hidden="true"
                                  className={`w-4 h-4 rounded-full border shrink-0 flex items-center justify-center ${
                                    selected
                                      ? 'border-[var(--kc-accent)] bg-[var(--kc-accent)] text-[var(--kc-accent-on)]'
                                      : 'border-[var(--kc-border-strong)]'
                                  }`}
                                >
                                  {selected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* Multi-select option cards (visual 2-col grid for equipment or compact list) */}
                      {field.type === 'multiselect' && field.options && (
                        <div
                          className={`grid ${hasVisualOptions ? 'grid-cols-2 gap-2.5' : 'grid-cols-1 gap-2'}`}
                          role="group"
                          aria-label={field.label}
                        >
                          {field.options.map((opt) => {
                            const selected =
                              Array.isArray(currentVal) && currentVal.includes(opt.value);
                            if (opt.visual) {
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  aria-pressed={selected}
                                  onClick={() => toggleMultiOption(field, opt.value)}
                                  className={`relative w-full p-2 rounded-xl border text-left flex flex-col gap-1.5 transition-all min-w-0 ${
                                    selected
                                      ? 'bg-[var(--kc-accent-soft)] border-[var(--kc-accent-stroke)] ring-1 ring-[var(--kc-accent-stroke)]/30'
                                      : err
                                        ? 'bg-[var(--kc-surface)] border-red-400'
                                        : 'bg-[var(--kc-surface)] border-[var(--kc-border)] hover:border-[var(--kc-border-strong)]'
                                  }`}
                                >
                                  <AssessmentVisual visualKey={opt.visual} selected={selected} />
                                  <span
                                    aria-hidden="true"
                                    className={`absolute top-3 right-3 w-5 h-5 rounded-md border flex items-center justify-center transition-colors ${
                                      selected
                                        ? 'bg-[var(--kc-accent)] border-[var(--kc-accent)] text-[var(--kc-accent-on)]'
                                        : 'bg-[var(--kc-surface)]/90 border-[var(--kc-border-strong)]'
                                    }`}
                                  >
                                    {selected && <Check className="w-3 h-3 stroke-[3]" />}
                                  </span>
                                  <div className="px-0.5 min-w-0">
                                    <span
                                      className={`block font-display text-[13px] sm:text-sm font-semibold leading-snug ${
                                        selected ? 'text-[var(--kc-accent-text)]' : 'text-[var(--kc-ink)]'
                                      }`}
                                    >
                                      {opt.label}
                                    </span>
                                    {opt.sub && (
                                      <span className="block text-[11px] text-[var(--kc-ink-muted)] leading-tight mt-0.5">
                                        {opt.sub}
                                      </span>
                                    )}
                                  </div>
                                </button>
                              );
                            }

                            return (
                              <button
                                key={opt.value}
                                type="button"
                                aria-pressed={selected}
                                onClick={() => toggleMultiOption(field, opt.value)}
                                className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left text-sm font-medium flex items-center justify-between gap-2 transition-all ${
                                  selected
                                    ? 'bg-[var(--kc-accent-soft)] border-[var(--kc-accent-stroke)] text-[var(--kc-accent-text)]'
                                    : err
                                      ? 'bg-[var(--kc-surface)] border-red-400 text-[var(--kc-ink)]'
                                      : 'bg-[var(--kc-surface)] border-[var(--kc-border)] text-[var(--kc-ink)] hover:border-[var(--kc-border-strong)]'
                                }`}
                              >
                                <span className="leading-snug">{opt.label}</span>
                                <span
                                  aria-hidden="true"
                                  className={`w-4 h-4 rounded border shrink-0 flex items-center justify-center ${
                                    selected
                                      ? 'bg-[var(--kc-accent)] border-[var(--kc-accent)] text-[var(--kc-accent-on)]'
                                      : 'border-[var(--kc-border-strong)]'
                                  }`}
                                >
                                  {selected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* Free-text input with optional quick-tap goal suggestions */}
                      {field.type === 'text' && (
                        <div className="space-y-2">
                          <input
                            id={inputId}
                            type="text"
                            autoComplete="off"
                            aria-invalid={Boolean(err)}
                            aria-describedby={err ? errId : undefined}
                            placeholder={field.placeholder}
                            value={String(currentVal ?? '')}
                            onChange={(e) => setFieldValue(field.id, e.target.value)}
                            onBlur={() => validateSingleField(field)}
                            className={`w-full min-h-[48px] px-3.5 rounded-xl bg-[var(--kc-bg)] border text-base sm:text-sm text-[var(--kc-ink)] placeholder:text-[var(--kc-ink-muted)]/60 transition-colors ${
                              err ? 'border-red-500' : 'border-[var(--kc-border)] focus:border-[var(--kc-accent-stroke)]'
                            }`}
                          />
                          {field.suggestions && field.suggestions.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {field.suggestions.map((suggestion) => {
                                const isPicked = String(currentVal ?? '').trim() === suggestion;
                                return (
                                  <button
                                    key={suggestion}
                                    type="button"
                                    onClick={() => setFieldValue(field.id, suggestion)}
                                    className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                                      isPicked
                                        ? 'bg-[var(--kc-accent-soft)] border-[var(--kc-accent-stroke)] text-[var(--kc-accent-text)]'
                                        : 'bg-[var(--kc-surface)] border-[var(--kc-border)] text-[var(--kc-ink-muted)] hover:text-[var(--kc-ink)] hover:border-[var(--kc-border-strong)]'
                                    }`}
                                  >
                                    {suggestion}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Duration picker: 1, 2, or 3 months */}
                      {field.type === 'duration' && (
                        <div
                          className="grid grid-cols-3 gap-2"
                          role="radiogroup"
                          aria-label={field.label}
                        >
                          {DURATION_OPTIONS.map((opt) => {
                            const selected = durationMonths === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                onClick={() => {
                                  hasSavedRef.current = false;
                                  setDurationMonths(opt.value);
                                }}
                                className={`min-h-[64px] px-2.5 py-2.5 rounded-xl border text-left transition-all ${
                                  selected
                                    ? 'bg-[var(--kc-accent-soft)] border-[var(--kc-accent-stroke)] text-[var(--kc-accent-text)]'
                                    : 'bg-[var(--kc-surface)] border-[var(--kc-border)] text-[var(--kc-ink)] hover:border-[var(--kc-border-strong)]'
                                }`}
                              >
                                <span className="block font-display text-sm sm:text-base font-bold tabular-nums">
                                  {opt.label}
                                </span>
                                <span className="text-[11px] text-[var(--kc-ink-muted)] tabular-nums">
                                  {opt.sub}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* Structured Intensity Selector: Beginner / Normal / Challenging */}
                      {field.type === 'difficulty' && (
                        <div
                          className="grid grid-cols-3 gap-2"
                          role="radiogroup"
                          aria-label={field.label}
                        >
                          {DIFFICULTY_OPTIONS.map((opt) => {
                            const selected = difficulty === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                onClick={() => {
                                  hasSavedRef.current = false;
                                  setDifficulty(opt.value);
                                }}
                                className={`min-h-[68px] px-2.5 py-2.5 rounded-xl border text-left transition-all ${
                                  selected
                                    ? 'bg-[var(--kc-accent-soft)] border-[var(--kc-accent-stroke)] text-[var(--kc-accent-text)]'
                                    : 'bg-[var(--kc-surface)] border-[var(--kc-border)] text-[var(--kc-ink)] hover:border-[var(--kc-border-strong)]'
                                }`}
                              >
                                <span className="block font-display text-xs sm:text-sm font-bold">
                                  {opt.label}
                                </span>
                                <span className="block mt-0.5 text-[10px] sm:text-[11px] text-[var(--kc-ink-muted)] leading-tight">
                                  {opt.sub}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {showAdvisory && field.advisoryWhen && (
                        <div
                          role="note"
                          className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 p-3 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200 leading-relaxed"
                        >
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                          <p>{field.advisoryWhen.message}</p>
                        </div>
                      )}

                      {err && (
                        <p
                          id={errId}
                          role="alert"
                          className="text-xs font-medium text-red-700 dark:text-red-400"
                        >
                          {err}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            /* Final Review & Generate Step */
            <div className="space-y-4">
              {genError && (
                <div
                  role="alert"
                  className="rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/80 p-3.5 flex items-start gap-2.5 text-xs sm:text-sm text-red-800 dark:text-red-200 leading-relaxed"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="min-w-0 break-words">{genError}</p>
                </div>
              )}

              <div className="space-y-1">
                <h3 className="font-display text-xl font-bold text-[var(--kc-ink)]">
                  {programKey === 'knee_support'
                    ? 'Ready to build your weekly routine'
                    : programKey === 'pushups' || programKey === 'pullups'
                      ? 'Ready to build your 30-day plan'
                      : 'Review your answers'}
                </h3>
                <p className="text-sm text-[var(--kc-ink-muted)] leading-relaxed">
                  {programKey === 'knee_support'
                    ? 'Repeatable Monday / Wednesday / Friday sessions with recovery days in between — no 30-day lock or max-rep test.'
                    : programKey === 'pushups'
                      ? 'Tap any row to edit before creating your 30 Days / 4 Weeks Push-ups programme.'
                      : programKey === 'pullups'
                        ? 'Tap any row to edit before creating your 30 Days / 4 Weeks Pull-ups programme.'
                        : `Tap any row to adjust before creating your ${durationMonths}-month ${flow.shortTitle} programme.`}
                </p>
              </div>

              {(programKey === 'pushups' || programKey === 'pullups') && (
                <div
                  data-testid={
                    programKey === 'pullups'
                      ? 'pullup-fixed-duration-banner'
                      : 'pushup-fixed-duration-banner'
                  }
                  className="rounded-2xl bg-gradient-to-br from-[#101B3D] to-[#087F73] text-white p-4 space-y-1.5 shadow-sm"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#FFB39F]">
                      Fixed Programme
                    </span>
                    <span className="text-xs font-bold tabular-nums">30 Days / 4 Weeks</span>
                  </div>
                  <p className="text-xs text-white/85 leading-relaxed">
                    Week 1 generates first (4 workouts, Tue &amp; Fri rest, Sunday max{' '}
                    {programKey === 'pullups' ? 'strict pull-up' : ''} test). Weeks 2–4 adapt weekly using your real performance and test results. Profile used automatically: {profile.age} yrs
                    {typeof profile.heightCm === 'number' ? ` · ${profile.heightCm} cm` : ''}
                    {typeof profile.weightKg === 'number' ? ` · ${profile.weightKg} kg` : ''}
                    {profile.gender && profile.gender !== 'prefer_not_to_say'
                      ? ` · ${profile.gender.replace(/_/g, ' ')}`
                      : ''}
                    .
                  </p>
                </div>
              )}

              {programKey !== 'pushups' &&
                programKey !== 'pullups' &&
                programKey !== 'knee_support' && (
                <div className="space-y-2">
                  <p className="text-sm font-semibold text-[var(--kc-ink)]">Training intensity</p>
                  <div
                    className="grid grid-cols-3 gap-2"
                    role="radiogroup"
                    aria-label="Training intensity"
                  >
                    {DIFFICULTY_OPTIONS.map((opt) => {
                      const selected = difficulty === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          onClick={() => {
                            hasSavedRef.current = false;
                            setDifficulty(opt.value);
                          }}
                          className={`min-h-[64px] px-2.5 py-2.5 rounded-xl border text-left transition-all ${
                            selected
                              ? 'bg-[var(--kc-accent-soft)] border-[var(--kc-accent-stroke)] text-[var(--kc-accent-text)]'
                              : 'bg-[var(--kc-surface)] border-[var(--kc-border)] text-[var(--kc-ink)] hover:border-[var(--kc-border-strong)]'
                          }`}
                        >
                          <span className="block font-display text-xs sm:text-sm font-bold">
                            {opt.label}
                          </span>
                          <span className="block mt-0.5 text-[10px] sm:text-[11px] text-[var(--kc-ink-muted)] leading-tight">
                            {opt.sub}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="border-t border-b border-[var(--kc-border)] divide-y divide-[var(--kc-border)]">
                {programKey === 'knee_support' ? (
                  <div className="w-full py-3.5 flex items-baseline justify-between gap-3 text-left text-xs sm:text-sm">
                    <span className="text-[var(--kc-ink-muted)] shrink-0">Schedule</span>
                    <span className="font-semibold text-[var(--kc-ink)]">
                      Weekly · Mon / Wed / Fri + Recovery days
                    </span>
                  </div>
                ) : programKey === 'pushups' || programKey === 'pullups' ? (
                  <div className="w-full py-3.5 flex items-baseline justify-between gap-3 text-left text-xs sm:text-sm">
                    <span className="text-[var(--kc-ink-muted)] shrink-0">Programme duration</span>
                    <span className="font-semibold text-[var(--kc-ink)] tabular-nums">
                      30 Days / 4 Weeks
                    </span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      const idx = findStepIndexForField('durationMonths');
                      if (idx >= 0) {
                        setStepIndex(idx);
                        scrollToTop();
                      }
                    }}
                    className="w-full py-3.5 flex items-baseline justify-between gap-3 text-left text-xs sm:text-sm hover:bg-[var(--kc-surface-muted)]/60 -mx-1 px-1 rounded-lg transition-colors"
                  >
                    <span className="text-[var(--kc-ink-muted)] shrink-0">Programme duration</span>
                    <span className="font-semibold text-[var(--kc-ink)] tabular-nums">
                      {durationMonths} {durationMonths === 1 ? 'Month' : 'Months'} (
                      {getTargetDaysForDuration(durationMonths)} days)
                    </span>
                  </button>
                )}

                {flow.summaryFields.map((sf) => {
                  const fieldDef = fieldLookup.get(sf.id);
                  if (fieldDef && !isAssessmentFieldVisible(fieldDef, answers)) return null;
                  const formatted = formatSummaryValue(sf.id, sf.suffix);
                  if (!formatted) return null;
                  return (
                    <button
                      key={sf.id}
                      type="button"
                      onClick={() => {
                        const idx = findStepIndexForField(sf.id);
                        if (idx >= 0) {
                          setStepIndex(idx);
                          scrollToTop();
                        }
                      }}
                      className="w-full py-3.5 flex items-baseline justify-between gap-3 text-left text-xs sm:text-sm hover:bg-[var(--kc-surface-muted)]/60 -mx-1 px-1 rounded-lg transition-colors"
                    >
                      <span className="text-[var(--kc-ink-muted)] shrink-0">{sf.label}</span>
                      <span className="font-semibold text-[var(--kc-ink)] text-right break-words min-w-0">
                        {formatted}
                      </span>
                    </button>
                  );
                })}
              </div>

              {flow.disclaimer && (
                <p className="border-l-2 border-[var(--kc-border-strong)] pl-3 text-xs text-[var(--kc-ink-muted)] leading-relaxed">
                  {flow.disclaimer}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="px-4 sm:px-6 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] border-t border-[var(--kc-border)] bg-[var(--kc-bg)]/90 flex items-center justify-between gap-2 shrink-0">
          {savedOutcome ? (
            <>
              <button
                type="button"
                onClick={handleBack}
                className="min-h-[44px] px-4 rounded-xl text-sm font-medium text-[var(--kc-ink-muted)] hover:bg-[var(--kc-surface-muted)] hover:text-[var(--kc-ink)] transition-colors"
              >
                Edit Answers
              </button>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-6 rounded-xl bg-[var(--kc-accent)] hover:bg-[var(--kc-accent-hover)] text-[var(--kc-accent-on)] text-sm font-semibold transition-colors whitespace-nowrap"
              >
                Done
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={saving}
                onClick={handleBack}
                className="min-h-[44px] px-4 rounded-xl text-sm font-medium text-[var(--kc-ink-muted)] hover:bg-[var(--kc-surface-muted)] hover:text-[var(--kc-ink)] disabled:opacity-40 transition-colors"
              >
                {stepIndex === 0 ? 'Cancel' : 'Back'}
              </button>

              {stepIndex < reviewStepIndex ? (
                <button
                  type="button"
                  onClick={handleNext}
                  className="min-h-[44px] px-6 rounded-xl bg-[var(--kc-accent)] hover:bg-[var(--kc-accent-hover)] text-[var(--kc-accent-on)] text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  Continue
                </button>
              ) : (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleGeneratePlan()}
                  className="min-h-[44px] px-5 sm:px-6 rounded-xl bg-[var(--kc-accent)] hover:bg-[var(--kc-accent-hover)] disabled:opacity-60 text-[var(--kc-accent-on)] text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                  <span>
                    {saving
                      ? 'Building…'
                      : genError
                        ? 'Try Again'
                        : 'Generate My Plan'}
                  </span>
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
