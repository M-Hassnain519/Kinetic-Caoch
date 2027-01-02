import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Clock,
  Dumbbell,
  Flame,
  HeartPulse,
  Loader2,
  Lock,
  Play,
  Plus,
  Sparkles,
  Trash2,
  Trophy,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getExerciseById } from '../data/exercises';
import { requestPullupWeekAI, requestPushupWeekAI } from '../lib/api';
import { buildPullupWeekLocal, buildPushupWeekLocal } from '../utils/planGenerator';
import {
  getPushupFinalSummary,
  getPushupInitialMax,
  getPushupOriginalTarget,
  getReadyNextPushupWeekNumber,
  isPushupWarmupDisplayItem,
  isWeeklyAdaptivePushupPlan,
  summarizePreviousWeekForAI,
} from '../lib/pushupWeekly';
import {
  getPullupFinalSummary,
  getPullupInitialMax,
  getPullupOriginalTarget,
  getReadyNextPullupWeekNumber,
  isPullupWarmupDisplayItem,
  isWeeklyAdaptivePullupPlan,
  summarizePreviousPullupWeekForAI,
} from '../lib/pullupWeekly';
import { isPushupDayCompleted } from '../lib/pushupSession';
import { isPullupDayCompleted } from '../lib/pullupSession';
import { ExerciseVisual } from '../components/ExerciseVisual';
import { ExerciseDemoPlayer } from '../components/ExerciseDemoPlayer';
import { KnockKneesPlanView } from '../components/KnockKneesPlanView';
import { getVisibleGoalTitle, isKnockKneesPlan } from '../lib/knockKnees';
import {
  addDaysIso,
  diffIsoDays,
  getPlanDurationLabel,
  getPlanTotalDays,
  getProgramDayForSession,
  getWeekDaySpan,
  isLegacyPlan,
} from '../lib/programDuration';
import {
  computePlanProgression,
  getLocalTodayIso as getProgressionTodayIso,
} from '../lib/progressionRules';
import type { GoalId, PlanDay, TrainingPlan } from '../types/fitness';

interface PlansScreenProps {
  initialPlanId?: string | null;
  onBackHome?: () => void;
  onStartAssessment: (goalId: GoalId, options?: { fullBody?: boolean }) => void;
  onLaunchWorkout: (
    plan: TrainingPlan,
    weekNumber: number,
    day: PlanDay,
    programDay?: number,
  ) => void;
}

const WEEKDAY_LABELS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const WEEKDAY_FALLBACK: Record<number, number[]> = {
  2: [1, 4],
  3: [1, 3, 5],
  4: [1, 2, 4, 5],
  5: [1, 2, 3, 5, 6],
};

function toLocalIsoDate(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseLocalIsoDate(iso?: string): Date | null {
  if (!iso) return null;
  const trimmed = iso.trim();
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnlyMatch) {
    const y = Number(dateOnlyMatch[1]);
    const m = Number(dateOnlyMatch[2]);
    const d = Number(dateOnlyMatch[3]);
    const dt = new Date(y, m - 1, d);
    if (
      Number.isNaN(dt.getTime()) ||
      dt.getFullYear() !== y ||
      dt.getMonth() !== m - 1 ||
      dt.getDate() !== d
    ) {
      return null;
    }
    return dt;
  }
  const dt = new Date(trimmed);
  if (Number.isNaN(dt.getTime())) return null;
  return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
}

function extractLocalIsoDate(iso?: string): string {
  const dt = parseLocalIsoDate(iso);
  return dt ? toLocalIsoDate(dt) : '';
}

function formatShortDate(iso?: string): string {
  const dt = parseLocalIsoDate(iso);
  if (!dt) return '';
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

function formatDateWithWeekday(iso?: string): string {
  const dt = parseLocalIsoDate(iso);
  if (!dt) return '';
  return dt.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

function getLocalTodayIso(): string {
  return toLocalIsoDate(new Date());
}

interface CalendarCell {
  key: string;
  weekNumber: number;
  weekDay: number; // 1..7
  programDay: number; // 1..30, 1..60, 1..90 (or legacy 1..28, 1..56, 1..84)
  dateIso: string;
  session: PlanDay | null;
  isUngenerated?: boolean;
}

export const PlansScreen: React.FC<PlansScreenProps> = ({
  initialPlanId,
  onBackHome,
  onStartAssessment,
  onLaunchWorkout,
}) => {
  const { plans, workouts, activeDraft, profile, deletePlan, updatePlan } = useApp();
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(
    initialPlanId || plans[0]?.id || null,
  );
  const [selectedMonth, setSelectedMonth] = useState<number>(1);
  const [selectedWeekNum, setSelectedWeekNum] = useState<number>(1);
  const [selectedCellKey, setSelectedCellKey] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [expandedExKey, setExpandedExKey] = useState<string | null>(null);
  const [genWeekBusy, setGenWeekBusy] = useState<boolean>(false);
  const [genWeekError, setGenWeekError] = useState<string | null>(null);
  const [lastGenNotice, setLastGenNotice] = useState<string | null>(null);

  // Jump straight to newly generated plan whenever initialPlanId updates
  useEffect(() => {
    if (initialPlanId && plans.some((p) => p.id === initialPlanId)) {
      setSelectedPlanId(initialPlanId);
      setSelectedMonth(1);
      setSelectedWeekNum(1);
      setSelectedCellKey(null);
      setExpandedExKey(null);
    }
  }, [initialPlanId, plans]);

  const currentPlan = useMemo(
    () => plans.find((p) => p.id === selectedPlanId) || plans[0] || null,
    [plans, selectedPlanId],
  );

  const planStartIso = useMemo(() => {
    if (!currentPlan) return '';
    const savedStart = extractLocalIsoDate(currentPlan.startDate);
    if (savedStart) return savedStart;

    let earliest: { pd: number; dateIso: string } | null = null;
    for (const wk of currentPlan.weeks) {
      for (const d of wk.days) {
        const iso = extractLocalIsoDate(d.scheduledDate);
        if (!iso) continue;
        const pd = getProgramDayForSession(wk.weekNumber, d);
        if (!earliest || pd < earliest.pd) {
          earliest = { pd, dateIso: iso };
        }
      }
    }
    if (earliest) {
      return earliest.pd === 1 ? earliest.dateIso : addDaysIso(earliest.dateIso, -(earliest.pd - 1));
    }
    return '';
  }, [currentPlan]);

  // Build exact calendar days covering 1..30 / 1..60 / 1..90 (or legacy 1..28 / 56 / 84)
  const fullCalendarByMonth = useMemo(() => {
    if (!currentPlan) return [];
    const legacy = isLegacyPlan(currentPlan);
    const totalDays = getPlanTotalDays(currentPlan);
    const sessionByProgramDay = new Map<number, { weekNumber: number; session: PlanDay }>();

    currentPlan.weeks.forEach((weekObj) => {
      const fallbackSlots = WEEKDAY_FALLBACK[weekObj.days.length] || WEEKDAY_FALLBACK[3];
      weekObj.days.forEach((d, idx) => {
        const pd =
          typeof d.programDay === 'number' && d.programDay >= 1
            ? d.programDay
            : (weekObj.weekNumber - 1) * 7 +
              (typeof d.weekDay === 'number' && d.weekDay >= 1 && d.weekDay <= 7
                ? d.weekDay
                : fallbackSlots[idx] ?? Math.min(7, idx + 1));
        sessionByProgramDay.set(pd, { weekNumber: weekObj.weekNumber, session: d });
      });
    });

    const totalMonths = legacy
      ? Math.max(1, Math.ceil(currentPlan.weeks.length / 4))
      : Math.max(1, Math.ceil(totalDays / 30));

    const adaptivePushup = isWeeklyAdaptivePushupPlan(currentPlan);
    const adaptivePullup = isWeeklyAdaptivePullupPlan(currentPlan);

    const months: {
      monthIndex: number;
      startDay: number;
      endDay: number;
      hasRealDates: boolean;
      weeks: { weekNumber: number; cells: (CalendarCell | null)[] }[];
    }[] = [];

    for (let m = 1; m <= totalMonths; m++) {
      const startDay = legacy ? (m - 1) * 28 + 1 : (m - 1) * 30 + 1;
      const endDay = Math.min(totalDays, legacy ? m * 28 : m * 30);
      const dayCells: CalendarCell[] = [];
      let hasRealDates = false;

      for (let pd = startDay; pd <= endDay; pd++) {
        const hit = sessionByProgramDay.get(pd);
        const calendarWeekNum = Math.ceil(pd / 7);
        const weekExists = currentPlan.weeks.some((w) => w.weekNumber === calendarWeekNum);
        const isUngenerated = (adaptivePushup || adaptivePullup) && pd <= 28 && !weekExists;
        const weekNum =
          hit?.weekNumber ??
          (isUngenerated
            ? calendarWeekNum
            : Math.min(currentPlan.weeks.length, calendarWeekNum));
        const wd = ((pd - 1) % 7) + 1;
        const dateIso =
          extractLocalIsoDate(hit?.session.scheduledDate) ||
          (planStartIso ? addDaysIso(planStartIso, pd - 1) : '');
        if (dateIso) hasRealDates = true;
        dayCells.push({
          key: `d${pd}`,
          weekNumber: weekNum,
          weekDay: wd,
          programDay: pd,
          dateIso,
          session: hit?.session || null,
          isUngenerated,
        });
      }

      const weeksInMonth: { weekNumber: number; cells: (CalendarCell | null)[] }[] = [];

      if (hasRealDates) {
        let currentRow: (CalendarCell | null)[] = new Array(7).fill(null);
        let rowWeekNum = dayCells[0]?.weekNumber ?? 1;
        let hasContent = false;
        let lastCol = -1;

        for (const cell of dayCells) {
          const dt = parseLocalIsoDate(cell.dateIso);
          if (!dt) continue;
          const col = (dt.getDay() + 6) % 7; // Mon=0..Sun=6 in local timezone
          if (hasContent && (col === 0 || col <= lastCol)) {
            weeksInMonth.push({ weekNumber: rowWeekNum, cells: currentRow });
            currentRow = new Array(7).fill(null);
            hasContent = false;
          }
          if (!hasContent) {
            rowWeekNum = cell.weekNumber;
          }
          currentRow[col] = cell;
          hasContent = true;
          lastCol = col;
        }
        if (hasContent) {
          weeksInMonth.push({ weekNumber: rowWeekNum, cells: currentRow });
        }
      } else {
        // Missing start/scheduled dates: pack sequentially without inventing weekday dates
        for (let i = 0; i < dayCells.length; i += 7) {
          const slice = dayCells.slice(i, i + 7);
          const row: (CalendarCell | null)[] = new Array(7).fill(null);
          slice.forEach((cell, idx) => {
            row[idx] = cell;
          });
          weeksInMonth.push({ weekNumber: slice[0]?.weekNumber ?? 1, cells: row });
        }
      }

      months.push({ monthIndex: m, startDay, endDay, hasRealDates, weeks: weeksInMonth });
    }
    return months;
  }, [currentPlan, planStartIso]);

  const activeMonthData = useMemo(
    () =>
      fullCalendarByMonth.find((m) => m.monthIndex === selectedMonth) ||
      fullCalendarByMonth[0] ||
      null,
    [fullCalendarByMonth, selectedMonth],
  );

  const currentWeek = useMemo(() => {
    if (!currentPlan) return null;
    return (
      currentPlan.weeks.find((w) => w.weekNumber === selectedWeekNum) ||
      currentPlan.weeks[0] ||
      null
    );
  }, [currentPlan, selectedWeekNum]);

  const [todayIso, setTodayIso] = useState<string>(
    () => getProgressionTodayIso() || getLocalTodayIso(),
  );

  // Keep today's local calendar indicator accurate across midnight, reopen, and tab resume
  useEffect(() => {
    const syncToday = () => {
      const next = getProgressionTodayIso() || getLocalTodayIso();
      setTodayIso((prev) => (prev === next ? prev : next));
    };
    let timerId: number | undefined;
    const scheduleNextMidnight = () => {
      const now = new Date();
      const nextMidnight = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + 1,
        0,
        0,
        1,
      );
      const delayMs = Math.max(1000, nextMidnight.getTime() - now.getTime());
      timerId = window.setTimeout(() => {
        syncToday();
        scheduleNextMidnight();
      }, delayMs);
    };
    scheduleNextMidnight();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') syncToday();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', syncToday);
    return () => {
      if (timerId !== undefined) window.clearTimeout(timerId);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', syncToday);
    };
  }, []);

  const progression = useMemo(
    () =>
      currentPlan
        ? computePlanProgression(currentPlan, workouts, activeDraft, todayIso)
        : null,
    [currentPlan, workouts, activeDraft, todayIso],
  );

  // Resolve selected calendar cell (allows training/recovery days for preview or launch; never lands on rest day by default)
  const selectedCell: CalendarCell | null = useMemo(() => {
    if (!fullCalendarByMonth.length) return null;
    const allCells = fullCalendarByMonth
      .flatMap((m) => m.weeks.flatMap((w) => w.cells))
      .filter((c): c is CalendarCell => c !== null);
    if (selectedCellKey) {
      const found = allCells.find((c) => c.key === selectedCellKey);
      if (found && (found.session || found.isUngenerated)) return found;
    }
    if (progression?.nextRequiredDay) {
      const nextCell = allCells.find(
        (c) => c.session?.id === progression.nextRequiredDay!.dayId,
      );
      if (nextCell) return nextCell;
    }
    const weekCells = allCells.filter((c) => c.weekNumber === (currentWeek?.weekNumber || 1));
    return weekCells.find((c) => c.session) || allCells.find((c) => c.session) || null;
  }, [fullCalendarByMonth, selectedCellKey, currentWeek, progression]);

  const completionStats = useMemo(() => {
    if (!progression) return { done: 0, total: 0, pct: 0 };
    return {
      done: progression.completedCount,
      total: progression.totalRequiredCount,
      pct: progression.progressPercent,
    };
  }, [progression]);

  const currentProgramDay = useMemo(() => {
    if (!currentPlan || !planStartIso) return null;
    const totalDays = getPlanTotalDays(currentPlan);
    if (progression?.isPlanComplete) {
      return { day: totalDays, total: totalDays, label: 'All complete' };
    }
    if (progression?.nextRequiredDay) {
      const nextPd = progression.nextRequiredDay.programDay;
      return { day: nextPd, total: totalDays, label: `Next: Day ${nextPd}` };
    }
    const rawDay = diffIsoDays(planStartIso, todayIso) + 1;
    if (rawDay < 1) {
      return { day: 0, total: totalDays, label: `Starts ${formatShortDate(planStartIso)}` };
    }
    const clamped = Math.min(totalDays, rawDay);
    return { day: clamped, total: totalDays, label: `Day ${clamped} of ${totalDays}` };
  }, [currentPlan, planStartIso, todayIso, progression]);

  if (plans.length === 0) {
    return (
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 sm:p-10 text-center max-w-lg mx-auto mt-4">
        <CalendarDays
          className="w-9 h-9 text-[var(--kc-accent-text)] mx-auto"
          aria-hidden="true"
        />
        <h1 className="mt-3 font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
          Training Plans
        </h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          Complete a goal assessment to generate a full 1, 2, or 3-month training schedule.
        </p>
        <button
          type="button"
          onClick={() => (onBackHome ? onBackHome() : onStartAssessment('pushups'))}
          className="mt-5 inline-flex items-center gap-2 min-h-[44px] px-5 rounded-xl bg-[var(--kc-accent)] hover:bg-[var(--kc-accent-hover)] text-[var(--kc-accent-on)] text-sm font-semibold transition-colors"
        >
          {onBackHome ? (
            <>
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Choose a Goal</span>
            </>
          ) : (
            <>
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Create First Plan</span>
            </>
          )}
        </button>
      </div>
    );
  }

  const daysPerWeekCount =
    currentPlan?.daysPerWeek || currentPlan?.weeks[0]?.days.length || 0;
  const totalCalendarDays = currentPlan ? getPlanTotalDays(currentPlan) : 0;
  const durationLabel = currentPlan ? getPlanDurationLabel(currentPlan) : '';

  return (
    <div className="space-y-4 sm:space-y-5 w-full min-w-0">
      {/* Page header with clean return to Home */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          {onBackHome && (
            <button
              type="button"
              onClick={onBackHome}
              aria-label="Back to Home"
              className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] -ml-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 transition-colors"
            >
              <ArrowLeft className="w-5 h-5" aria-hidden="true" />
            </button>
          )}
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 truncate">
            {currentPlan ? getVisibleGoalTitle(currentPlan) : 'Plans'}
          </h1>
        </div>
        <button
          type="button"
          onClick={() =>
            currentPlan
              ? onStartAssessment(
                  currentPlan.goalId,
                  currentPlan.goalTitle === 'Full Body Workout' ? { fullBody: true } : undefined,
                )
              : onBackHome
                ? onBackHome()
                : onStartAssessment('pushups')
          }
          className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl bg-[var(--kc-accent)] hover:bg-[var(--kc-accent-hover)] text-[var(--kc-accent-on)] text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>New Plan</span>
        </button>
      </div>

      {/* Plan selector (wraps cleanly on mobile; visually deduplicates identical programme chips without deleting data) */}
      {(() => {
        const chipMap = new Map<string, { plan: TrainingPlan; label: string }>();
        for (const p of plans) {
          const isKk = isKnockKneesPlan(p);
          const label = isKk
            ? `${getVisibleGoalTitle(p)} · Weekly`
            : `${getVisibleGoalTitle(p)} · ${p.durationMonths}M`;
          const key = label.trim().toLowerCase();
          const existing = chipMap.get(key);
          if (!existing) {
            chipMap.set(key, { plan: p, label });
            continue;
          }
          // Prefer currently viewed plan, then active plan, then more recently updated/created plan
          const isBetter =
            p.id === currentPlan?.id ||
            (existing.plan.id !== currentPlan?.id &&
              p.status === 'active' &&
              existing.plan.status !== 'active') ||
            (existing.plan.id !== currentPlan?.id &&
              p.status === existing.plan.status &&
              (Date.parse(p.updatedAt || p.createdAt || '') || 0) >
                (Date.parse(existing.plan.updatedAt || existing.plan.createdAt || '') || 0));
          if (isBetter) {
            chipMap.set(key, { plan: p, label });
          }
        }
        const visibleChips = Array.from(chipMap.values());
        if (visibleChips.length <= 1) return null;
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            {visibleChips.map(({ plan: p, label }) => {
              const active = currentPlan?.id === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setSelectedPlanId(p.id);
                    setSelectedMonth(1);
                    setSelectedWeekNum(1);
                    setSelectedCellKey(null);
                  }}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-medium whitespace-nowrap border transition-colors ${
                    active
                      ? 'bg-slate-900 dark:bg-slate-100 border-slate-900 dark:border-slate-100 text-white dark:text-slate-900'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        );
      })()}

      {currentPlan && (() => {
        const isPushupPlan =
          currentPlan.goalId === 'pushups' && !/full\s*body/i.test(currentPlan.goalTitle);
        const isPullupPlan =
          currentPlan.goalId === 'pullups' && !/full\s*body/i.test(currentPlan.goalTitle);
        const isAdaptivePushup = isWeeklyAdaptivePushupPlan(currentPlan);
        const isAdaptivePullup = isWeeklyAdaptivePullupPlan(currentPlan);
        const isAdaptiveWeeklyPlan = isAdaptivePushup || isAdaptivePullup;
        const isGroupedStrengthPlan = isPushupPlan || isPullupPlan;
        const goalShortLabel = isPullupPlan ? 'Pull-ups' : 'Push-ups';
        const goalSingularLabel = isPullupPlan ? 'Pull-up' : 'Push-up';
        const goalLowerLabel = isPullupPlan ? 'pull-up' : 'push-up';
        const readyNextWeekNum = isAdaptivePushup
          ? getReadyNextPushupWeekNumber(currentPlan)
          : isAdaptivePullup
            ? getReadyNextPullupWeekNumber(currentPlan)
            : null;
        const adaptiveFinalSummary = isAdaptivePushup
          ? getPushupFinalSummary(currentPlan)
          : isAdaptivePullup
            ? getPullupFinalSummary(currentPlan)
            : null;

        const handleGenerateAdaptiveWeek = async (targetWeekNum: 2 | 3 | 4) => {
          if (genWeekBusy) return;
          setGenWeekBusy(true);
          setGenWeekError(null);
          setLastGenNotice(null);
          try {
            const prevWeekNum = targetWeekNum - 1;
            const prevWeek = currentPlan.weeks.find((w) => w.weekNumber === prevWeekNum);
            const prevTestDay = prevWeek?.days.find((d) => d.isWeeklyTest);
            const initialMaxReps = isAdaptivePullup
              ? getPullupInitialMax(currentPlan)
              : getPushupInitialMax(currentPlan);
            const targetReps = isAdaptivePullup
              ? getPullupOriginalTarget(currentPlan)
              : getPushupOriginalTarget(currentPlan);
            const prevMeta = isAdaptivePullup ? prevWeek?.adaptivePullup : prevWeek?.adaptivePushup;
            const prevMaxReps =
              prevMeta?.previousMaxReps ??
              prevTestDay?.previousMaxReps ??
              initialMaxReps;
            const recordedScore =
              typeof prevTestDay?.recordedTestMaxReps === 'number'
                ? prevTestDay.recordedTestMaxReps
                : typeof prevMeta?.achievedMaxReps === 'number'
                  ? prevMeta.achievedMaxReps
                  : null;
            const testSkipped =
              recordedScore === null &&
              (Boolean(prevTestDay?.testSkipped) ||
                prevMeta?.testStatus === 'missed_continued');
            const w1Week = currentPlan.weeks.find((w) => w.weekNumber === 1);
            const w1Meta = isAdaptivePullup ? w1Week?.adaptivePullup : w1Week?.adaptivePushup;
            const minutesPerDay = w1Meta?.minutesPerDay || 20;

            const prevSummary = isAdaptivePullup
              ? summarizePreviousPullupWeekForAI(
                  currentPlan,
                  workouts,
                  prevWeekNum,
                  recordedScore,
                  prevMaxReps,
                )
              : summarizePreviousWeekForAI(
                  currentPlan,
                  workouts,
                  prevWeekNum,
                  recordedScore,
                  prevMaxReps,
                );

            let newWeek;
            let genSource: 'ai' | 'local_engine' = 'local_engine';
            const resolvedStartDate = currentPlan.startDate || planStartIso || getLocalTodayIso();
            const buildLocalFallback = () =>
              isAdaptivePullup
                ? buildPullupWeekLocal({
                    weekNumber: targetWeekNum,
                    startDate: resolvedStartDate,
                    initialMaxReps,
                    previousMaxReps: prevMaxReps,
                    latestTestMaxReps: recordedScore,
                    testSkipped,
                    targetReps,
                    minutesPerDay,
                    experience: profile.experience,
                    equipment: profile.equipment,
                    age: profile.age,
                    heightCm: profile.heightCm,
                    weightKg: profile.weightKg,
                    gender: profile.gender,
                    previousWeekAnalysis: prevSummary.analysis,
                  })
                : buildPushupWeekLocal({
                    weekNumber: targetWeekNum,
                    startDate: resolvedStartDate,
                    initialMaxReps,
                    previousMaxReps: prevMaxReps,
                    latestTestMaxReps: recordedScore,
                    testSkipped,
                    targetReps,
                    minutesPerDay,
                    experience: profile.experience,
                    equipment: profile.equipment,
                    age: profile.age,
                    heightCm: profile.heightCm,
                    weightKg: profile.weightKg,
                    gender: profile.gender,
                    previousWeekAnalysis: prevSummary.analysis,
                  });

            const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
            if (!isOffline) {
              try {
                const aiRes = isAdaptivePullup
                  ? await requestPullupWeekAI({
                      weekNumber: targetWeekNum,
                      startDate: resolvedStartDate,
                      initialMaxReps,
                      previousMaxReps: prevMaxReps,
                      latestTestMaxReps: recordedScore,
                      testSkipped,
                      targetReps,
                      minutesPerDay,
                      profile,
                      previousWeekSummary: prevSummary,
                    })
                  : await requestPushupWeekAI({
                      weekNumber: targetWeekNum,
                      startDate: resolvedStartDate,
                      initialMaxReps,
                      previousMaxReps: prevMaxReps,
                      latestTestMaxReps: recordedScore,
                      testSkipped,
                      targetReps,
                      minutesPerDay,
                      profile,
                      previousWeekSummary: prevSummary,
                    });
                newWeek = aiRes.week;
                genSource = 'ai';
              } catch {
                newWeek = buildLocalFallback();
                genSource = 'local_engine';
              }
            } else {
              newWeek = buildLocalFallback();
              genSource = 'local_engine';
            }

            const mergedWeeks = [
              ...currentPlan.weeks.filter((w) => w.weekNumber !== targetWeekNum),
              newWeek,
            ].sort((a, b) => a.weekNumber - b.weekNumber);

            await updatePlan({
              ...currentPlan,
              weeks: mergedWeeks,
              status: 'active',
              updatedAt: new Date().toISOString(),
            });
            setSelectedWeekNum(targetWeekNum);
            setSelectedCellKey(`d${(targetWeekNum - 1) * 7 + 1}`);
            setLastGenNotice(
              `Week ${targetWeekNum} generated (${genSource === 'ai' ? 'AI Coach' : 'Local coaching engine — offline fallback'}).`,
            );
          } catch (err) {
            setGenWeekError(
              err instanceof Error ? err.message : 'Could not generate next week.',
            );
          } finally {
            setGenWeekBusy(false);
          }
        };

        const handleContinueWithoutTest = async (weekNumber: number, dayId: string) => {
          const nextWeeks = currentPlan.weeks.map((w) => {
            if (w.weekNumber !== weekNumber) return w;
            return {
              ...w,
              adaptivePushup: w.adaptivePushup
                ? {
                    ...w.adaptivePushup,
                    testStatus: 'missed_continued' as const,
                    achievedMaxReps: undefined,
                  }
                : undefined,
              adaptivePullup: w.adaptivePullup
                ? {
                    ...w.adaptivePullup,
                    testStatus: 'missed_continued' as const,
                    achievedMaxReps: undefined,
                  }
                : undefined,
              days: w.days.map((d) =>
                d.id === dayId
                  ? {
                      ...d,
                      testSkipped: true,
                      testSkippedReason: 'continued_without_test',
                      recordedTestMaxReps: undefined,
                      recordedTestAt: undefined,
                    }
                  : d,
              ),
            };
          });
          await updatePlan({
            ...currentPlan,
            weeks: nextWeeks,
            updatedAt: new Date().toISOString(),
          });
        };

        if (isKnockKneesPlan(currentPlan)) {
          return (
            <KnockKneesPlanView
              plan={currentPlan}
              workouts={workouts}
              onLaunchWorkout={onLaunchWorkout}
              onDeletePlan={(id) => {
                void deletePlan(id);
              }}
            />
          );
        }

        return (
        <div className="space-y-4">
          {/* A. PLAN OVERVIEW */}
          {isGroupedStrengthPlan ? (
            <section className="rounded-2xl overflow-hidden border border-[#087F73]/30 shadow-sm bg-white dark:bg-slate-900">
              <div className="relative bg-gradient-to-br from-[#101B3D] via-[#0B3C49] to-[#087F73] text-white p-4 sm:p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#FFB39F]">
                      30 Days / 4 Weeks · {goalShortLabel}
                    </p>
                    <h2 className="mt-1 font-display text-xl sm:text-2xl font-extrabold tracking-tight text-white">
                      {currentPlan.planTitle}
                    </h2>
                    {currentPlan.targetFocus && (
                      <p className="mt-0.5 text-xs text-white/80">
                        Goal: {currentPlan.targetFocus}
                      </p>
                    )}
                  </div>
                  {confirmDeleteId === currentPlan.id ? (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          void deletePlan(currentPlan.id);
                          setConfirmDeleteId(null);
                        }}
                        className="min-h-[34px] px-3 rounded-lg bg-red-600 text-white text-xs font-semibold"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[34px] px-2 text-xs text-white/80"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(currentPlan.id)}
                      aria-label="Delete plan"
                      className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs text-white/90 shrink-0 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span className="hidden sm:inline">Delete</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-xl bg-white/10 backdrop-blur-sm px-3 py-2.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-white/70">
                      Current
                    </p>
                    <p className="mt-0.5 font-display text-sm sm:text-base font-extrabold tabular-nums">
                      {currentProgramDay?.label || 'Day 1'} / W{selectedWeekNum}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white/10 backdrop-blur-sm px-3 py-2.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-white/70">
                      Sessions
                    </p>
                    <p className="mt-0.5 font-display text-sm sm:text-base font-extrabold tabular-nums">
                      {completionStats.done}/{completionStats.total}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white/10 backdrop-blur-sm px-3 py-2.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-white/70">
                      Progress
                    </p>
                    <p className="mt-0.5 font-display text-sm sm:text-base font-extrabold text-[#7FF0DF] tabular-nums">
                      {completionStats.pct}%
                    </p>
                  </div>
                </div>

                <div
                  role="progressbar"
                  aria-valuenow={completionStats.pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`${goalShortLabel} completion percentage`}
                  className="h-2 w-full rounded-full bg-white/20 overflow-hidden"
                >
                  <div
                    className="h-full rounded-full bg-[#FF795B] transition-all duration-300"
                    style={{ width: `${completionStats.pct}%` }}
                  />
                </div>
              </div>
              <details className="group border-t border-slate-100 dark:border-slate-800">
                <summary className="px-4 sm:px-5 py-3 flex items-center justify-between gap-2 cursor-pointer select-none text-xs font-medium text-[var(--kc-accent-text)] min-h-[42px]">
                  <span>Plan overview, checkpoints &amp; safety</span>
                  <ChevronDown
                    className="w-4 h-4 transition-transform group-open:rotate-180 shrink-0"
                    aria-hidden="true"
                  />
                </summary>
                <div className="px-4 sm:px-5 pb-4 pt-1 space-y-3 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {currentPlan.summary && <p>{currentPlan.summary}</p>}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <h3 className="font-semibold text-slate-900 dark:text-slate-100">Objectives</h3>
                      <ul className="mt-1 space-y-1 list-disc list-inside">
                        {currentPlan.objectives.map((o, i) => (
                          <li key={i}>{o}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <h3 className="font-semibold text-slate-900 dark:text-slate-100">Checkpoints</h3>
                      <ul className="mt-1 space-y-1">
                        {currentPlan.checkpoints.map((cp, i) => (
                          <li key={i}>
                            <span className="font-medium text-slate-800 dark:text-slate-200 tabular-nums">
                              W{cp.week}:
                            </span>{' '}
                            {cp.label} — {cp.guidance}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-500 pt-2 border-t border-slate-100 dark:border-slate-800">
                    {currentPlan.safetyCaveat}
                  </p>
                </div>
              </details>
            </section>
          ) : (
          <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="p-4 sm:p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] sm:text-xs font-medium text-[var(--kc-accent-text)]">
                    {currentPlan.goalTitle} ·{' '}
                    {currentPlan.status.charAt(0).toUpperCase() + currentPlan.status.slice(1)}
                  </p>
                  <h2 className="mt-0.5 font-display text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100">
                    {currentPlan.planTitle}
                  </h2>
                </div>

                {confirmDeleteId === currentPlan.id ? (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        void deletePlan(currentPlan.id);
                        setConfirmDeleteId(null);
                      }}
                      className="min-h-[36px] px-3 rounded-lg bg-red-600 text-white text-xs font-medium"
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="min-h-[36px] px-2 text-xs text-slate-500"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(currentPlan.id)}
                    aria-label="Delete plan"
                    className="inline-flex items-center gap-1 min-h-[36px] px-2 rounded-lg text-xs text-slate-500 hover:text-red-600 dark:hover:text-red-400 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Delete</span>
                  </button>
                )}
              </div>

              {/* Clean hairline overview metric strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-3 sm:gap-y-0 border-y border-[var(--kc-border)] py-3 text-xs sm:divide-x sm:divide-[var(--kc-border)]">
                <div className="sm:pr-3">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Duration</p>
                  <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                    {durationLabel}
                  </p>
                </div>
                <div className="sm:px-3">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Current day</p>
                  <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                    {currentProgramDay?.label || 'Day 1'}
                  </p>
                </div>
                <div className="sm:px-3">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Frequency</p>
                  <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                    {daysPerWeekCount} days / week
                  </p>
                </div>
                <div className="sm:pl-3">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Progress</p>
                  <p className="mt-0.5 font-semibold text-[var(--kc-accent-text)] tabular-nums">
                    {completionStats.pct}% ({completionStats.done}/{completionStats.total})
                  </p>
                </div>
              </div>

              {/* Completion progress bar */}
              <div className="space-y-1">
                <div
                  role="progressbar"
                  aria-valuenow={completionStats.pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`${currentPlan.goalTitle} completion percentage`}
                  className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"
                >
                  <div
                    className="h-full rounded-full bg-[var(--kc-accent)] transition-all duration-300"
                    style={{ width: `${completionStats.pct}%` }}
                  />
                </div>
              </div>

              {(currentPlan.targetFocus ||
                currentPlan.experienceLevel ||
                currentPlan.difficulty ||
                currentPlan.progressionStrategy) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-600 dark:text-slate-300 pt-1">
                  {currentPlan.targetFocus && (
                    <p>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        Target focus:
                      </span>{' '}
                      {currentPlan.targetFocus}
                    </p>
                  )}
                  {currentPlan.difficulty && (
                    <p>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        Difficulty:
                      </span>{' '}
                      {currentPlan.difficulty.charAt(0).toUpperCase() +
                        currentPlan.difficulty.slice(1)}
                    </p>
                  )}
                  {currentPlan.experienceLevel && (
                    <p>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        Experience:
                      </span>{' '}
                      {currentPlan.experienceLevel.charAt(0).toUpperCase() +
                        currentPlan.experienceLevel.slice(1)}
                    </p>
                  )}
                  {currentPlan.progressionStrategy && (
                    <p className="sm:col-span-2">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        Progression strategy:
                      </span>{' '}
                      {currentPlan.progressionStrategy}
                    </p>
                  )}
                </div>
              )}
            </div>

            <details className="group border-t border-slate-100 dark:border-slate-800">
              <summary className="px-4 sm:px-5 py-3 flex items-center justify-between gap-2 cursor-pointer select-none text-xs font-medium text-[var(--kc-accent-text)] min-h-[42px]">
                <span>Objectives, recovery rules, checkpoints &amp; safety</span>
                <ChevronDown
                  className="w-4 h-4 transition-transform group-open:rotate-180 shrink-0"
                  aria-hidden="true"
                />
              </summary>
              <div className="px-4 sm:px-5 pb-4 pt-1 space-y-4 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {currentPlan.summary && <p>{currentPlan.summary}</p>}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <h3 className="font-semibold text-slate-900 dark:text-slate-100">Objectives</h3>
                    <ul className="mt-1.5 space-y-1 list-disc list-inside">
                      {currentPlan.objectives.map((o, i) => (
                        <li key={i}>{o}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                      Recovery Considerations
                    </h3>
                    <ul className="mt-1.5 space-y-1 list-disc list-inside">
                      {currentPlan.recoveryConsiderations.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                      Checkpoints
                    </h3>
                    <ul className="mt-1.5 space-y-1">
                      {currentPlan.checkpoints.map((cp, i) => (
                        <li key={i}>
                          <span className="font-medium text-slate-800 dark:text-slate-200 tabular-nums">
                            W{cp.week}:
                          </span>{' '}
                          {cp.label} — {cp.guidance}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-500 pt-2 border-t border-slate-100 dark:border-slate-800">
                  {currentPlan.safetyCaveat}
                </p>
              </div>
            </details>
          </section>
          )}

          {/* ADAPTIVE PUSH-UP / PULL-UP: Final 30-Day Comparison Summary (when Week 4 completes) */}
          {isAdaptiveWeeklyPlan && adaptiveFinalSummary?.isFinalWeekComplete && (
            <section
              data-testid={isAdaptivePullup ? 'pullup-final-summary-card' : 'pushup-final-summary-card'}
              className="rounded-2xl bg-gradient-to-br from-[#101B3D] to-[#087F73] text-white p-4 sm:p-5 space-y-3 shadow-md"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#FFB39F]">
                    30-Day {goalSingularLabel} Summary
                  </p>
                  <h2 className="font-display text-xl font-extrabold">
                    {adaptiveFinalSummary.targetAchieved
                      ? 'Target Achieved!'
                      : '30-Day Cycle Complete'}
                  </h2>
                </div>
                <Trophy className="w-6 h-6 text-[#FFB39F] shrink-0" aria-hidden="true" />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                <div className="rounded-xl bg-white/10 p-2.5">
                  <p className="text-[10px] uppercase text-white/75">Starting Max</p>
                  <p className="font-mono text-lg font-extrabold tabular-nums">
                    {adaptiveFinalSummary.initialMaxReps}
                  </p>
                </div>
                <div className="rounded-xl bg-white/10 p-2.5">
                  <p className="text-[10px] uppercase text-white/75">Latest Test</p>
                  <p className="font-mono text-lg font-extrabold tabular-nums">
                    {adaptiveFinalSummary.latestWeeklyMaxReps ?? '—'}
                  </p>
                </div>
                <div className="rounded-xl bg-white/10 p-2.5">
                  <p className="text-[10px] uppercase text-white/75">Final Max</p>
                  <p className="font-mono text-lg font-extrabold tabular-nums">
                    {adaptiveFinalSummary.finalAchievedMaxReps ?? '—'}
                  </p>
                </div>
                <div className="rounded-xl bg-white/15 p-2.5">
                  <p className="text-[10px] uppercase text-white/75">Target</p>
                  <p className="font-mono text-lg font-extrabold tabular-nums text-[#7EE8DA]">
                    {adaptiveFinalSummary.originalTargetReps}
                  </p>
                </div>
              </div>
              <p className="text-xs text-white/85 tabular-nums">
                Actual improvement:{' '}
                <strong className="text-white">
                  {adaptiveFinalSummary.actualImprovementReps !== null
                    ? `${adaptiveFinalSummary.actualImprovementReps >= 0 ? '+' : ''}${adaptiveFinalSummary.actualImprovementReps} strict ${goalLowerLabel} reps`
                    : 'No Sunday test score recorded'}
                </strong>
                . Recorded weekly tests:{' '}
                {adaptiveFinalSummary.weeklyRecords
                  .map((r) =>
                    r.maxReps !== null
                      ? `W${r.weekNumber}: ${r.maxReps}`
                      : r.status === 'missed_continued'
                        ? `W${r.weekNumber}: skipped`
                        : `W${r.weekNumber}: —`,
                  )
                  .join(' · ')}
              </p>
            </section>
          )}

          {/* ADAPTIVE PUSH-UP / PULL-UP: Generate Next Week Card */}
          {isAdaptiveWeeklyPlan && readyNextWeekNum !== null && (() => {
            const prevWeek = currentPlan.weeks.find((w) => w.weekNumber === readyNextWeekNum - 1);
            const prevTestDay = prevWeek?.days.find((d) => d.isWeeklyTest);
            const completedNormal = (prevWeek?.days || []).filter((d) => !d.isWeeklyTest && d.completed).length;
            const prevMeta = isAdaptivePullup ? prevWeek?.adaptivePullup : prevWeek?.adaptivePushup;
            const prevScore =
              typeof prevTestDay?.recordedTestMaxReps === 'number'
                ? prevTestDay.recordedTestMaxReps
                : typeof prevMeta?.achievedMaxReps === 'number'
                  ? prevMeta.achievedMaxReps
                  : null;
            const originalTargetForDisplay = isAdaptivePullup
              ? getPullupOriginalTarget(currentPlan)
              : getPushupOriginalTarget(currentPlan);
            return (
              <section
                data-testid="generate-adaptive-week-card"
                className="rounded-2xl bg-gradient-to-br from-[#101B3D] to-[#087F73] text-white p-4 sm:p-5 space-y-3 shadow-md"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#FFB39F]">
                      Week {readyNextWeekNum - 1} Complete · Adaptive Step
                    </p>
                    <h2 className="font-display text-lg font-extrabold">
                      Ready to Generate Week {readyNextWeekNum}
                    </h2>
                  </div>
                  <Sparkles className="w-5 h-5 text-[#FFB39F] shrink-0" aria-hidden="true" />
                </div>
                <p className="text-xs text-white/85 leading-relaxed">
                  Based on your real Week {readyNextWeekNum - 1} data ({completedNormal}/4 workouts completed ·{' '}
                  {prevScore !== null
                    ? `Sunday test: ${prevScore} strict ${goalLowerLabel}s`
                    : 'Sunday test skipped — keeping conservative baseline'}
                  ). Original target stays at{' '}
                  <strong className="text-white">{originalTargetForDisplay} strict {goalLowerLabel}s</strong>.
                </p>
                {genWeekError && (
                  <p className="text-xs text-[#FFD1C7]">{genWeekError}</p>
                )}
                <button
                  type="button"
                  data-testid="plans-generate-next-week-btn"
                  disabled={genWeekBusy}
                  onClick={() => void handleGenerateAdaptiveWeek(readyNextWeekNum)}
                  className="w-full min-h-[46px] rounded-xl bg-white text-[#101B3D] text-sm font-bold inline-flex items-center justify-center gap-2 hover:bg-white/95 transition-colors disabled:opacity-60"
                >
                  {genWeekBusy ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      <span>Generating Week {readyNextWeekNum}…</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4 text-[#087F73]" aria-hidden="true" />
                      <span>Generate Week {readyNextWeekNum} Plan</span>
                    </>
                  )}
                </button>
              </section>
            );
          })()}

          {lastGenNotice && (
            <p
              role="status"
              data-testid="week-generated-notice"
              className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200"
            >
              {lastGenNotice}
            </p>
          )}

          {/* B. FULL-DURATION MONTHLY CALENDAR */}
          <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Training Calendar
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {totalCalendarDays} days total
                  {activeMonthData
                    ? ` · Showing Days ${activeMonthData.startDay}–${activeMonthData.endDay}`
                    : ''}{' '}
                  · Tap any training day to view
                </p>
              </div>

              {fullCalendarByMonth.length > 1 && (
                <div
                  role="group"
                  aria-label="Select plan month"
                  className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl"
                >
                  {fullCalendarByMonth.map((m) => (
                    <button
                      key={m.monthIndex}
                      type="button"
                      aria-pressed={activeMonthData?.monthIndex === m.monthIndex}
                      aria-label={`Month ${m.monthIndex}`}
                      onClick={() => {
                        setSelectedMonth(m.monthIndex);
                        const firstW = m.weeks[0]?.weekNumber || 1;
                        setSelectedWeekNum(firstW);
                        const firstTrain = m.weeks
                          .flatMap((w) => w.cells)
                          .find((c) => Boolean(c && c.session));
                        setSelectedCellKey(firstTrain?.key || null);
                      }}
                      className={`min-h-[36px] min-w-[40px] px-2.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                        activeMonthData?.monthIndex === m.monthIndex
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      M{m.monthIndex}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Weekday header row (shown only when real dates are available) */}
            {activeMonthData?.hasRealDates && (
              <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                {WEEKDAY_LABELS.map((lbl, idx) => (
                  <span key={idx}>{lbl}</span>
                ))}
              </div>
            )}

            {/* Calendar rows: exact days within selected month (30 / 60 / 90 or legacy 28 / 56 / 84) */}
            {activeMonthData && (
              <div className="space-y-1.5">
                {activeMonthData.weeks.map((wk, rowIdx) => (
                  <div key={`${activeMonthData.monthIndex}-${rowIdx}`} className="grid grid-cols-7 gap-1">
                    {wk.cells.map((cell, colIdx) => {
                      if (!cell) {
                        return (
                          <div
                            key={`empty-${rowIdx}-${colIdx}`}
                            aria-hidden="true"
                            className="min-h-[46px] sm:min-h-[52px]"
                          />
                        );
                      }
                      const isSelected = selectedCell?.key === cell.key;
                      const isTraining = Boolean(cell.session);
                      const isWeeklyTestCell = Boolean(cell.session?.isWeeklyTest);
                      const isTestSkippedCell = Boolean(cell.session?.testSkipped);
                      const isRecovery = cell.session?.sessionType === 'recovery';
                      const dayState = progression?.getCalendarDayStatus(
                        cell.programDay,
                        cell.session,
                        cell.dateIso,
                      );
                      const status = dayState?.status || (isTraining ? 'locked' : 'rest');
                      const isDone = status === 'completed';
                      const isInProgress = status === 'in_progress';
                      const isMissed = status === 'missed';
                      const isLocked = status === 'locked';
                      const isToday = Boolean(cell.dateIso && cell.dateIso === todayIso);
                      const cellDateLabel = cell.dateIso ? formatDateWithWeekday(cell.dateIso) : '';

                      if (cell.isUngenerated) {
                        return (
                          <button
                            key={cell.key}
                            type="button"
                            data-ungenerated="true"
                            data-program-day={cell.programDay}
                            data-date={cell.dateIso || undefined}
                            data-today={isToday ? 'true' : undefined}
                            aria-current={isToday ? 'date' : undefined}
                            aria-pressed={isSelected}
                            onClick={() => {
                              setSelectedWeekNum(cell.weekNumber);
                              setSelectedCellKey(cell.key);
                            }}
                            aria-label={`Day ${cell.programDay}${cellDateLabel ? `, ${cellDateLabel}` : ''} — Week ${cell.weekNumber} not yet generated`}
                            className={`min-h-[46px] sm:min-h-[52px] rounded-lg border border-dashed flex flex-col items-center justify-center px-0.5 py-1 text-[11px] sm:text-xs tabular-nums transition-all bg-slate-50/70 dark:bg-slate-900/40 text-slate-400 dark:text-slate-500 border-slate-300/80 dark:border-slate-700/80 ${
                              isSelected
                                ? 'ring-2 ring-[var(--kc-accent-stroke)] ring-offset-1 ring-offset-[var(--kc-surface)]'
                                : isToday
                                  ? 'ring-1 ring-slate-500/70 dark:ring-slate-400/70'
                                  : ''
                            }`}
                          >
                            <span className="font-medium leading-none">D{cell.programDay}</span>
                            <span className="mt-1 leading-none text-[8px] sm:text-[9px] font-medium uppercase">
                              {cell.weekDay === 7 ? 'Test?' : '—'}
                            </span>
                          </button>
                        );
                      }

                      if (!isTraining) {
                        return (
                          <div
                            key={cell.key}
                            data-rest-day="true"
                            data-day-status="rest"
                            data-date={cell.dateIso || undefined}
                            data-today={isToday ? 'true' : undefined}
                            aria-current={isToday ? 'date' : undefined}
                            aria-label={`Day ${cell.programDay}${cellDateLabel ? `, ${cellDateLabel}` : ''} — Rest day`}
                            className={`min-h-[46px] sm:min-h-[52px] rounded-lg border border-dashed flex flex-col items-center justify-center px-0.5 py-1 text-[11px] sm:text-xs tabular-nums select-none cursor-default ${
                              isToday
                                ? 'bg-slate-100/90 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-slate-400 dark:border-slate-500 ring-1 ring-slate-500/70 dark:ring-slate-400/70'
                                : 'bg-slate-50/80 dark:bg-slate-900/60 text-slate-400 dark:text-slate-500 border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            <span className="font-medium leading-none">D{cell.programDay}</span>
                            <span className="mt-1 leading-none text-[9px] sm:text-[10px] font-medium uppercase">
                              Rest
                            </span>
                          </div>
                        );
                      }

                      let cellStyle =
                        'bg-[var(--kc-accent-soft)] text-[var(--kc-accent-text)] border-[var(--kc-accent-stroke)]/40';
                      let cellBadge = isWeeklyTestCell ? 'Test' : isRecovery ? 'Rec' : 'Go';
                      let statusLabel = cell.session!.title;

                      if (isTestSkippedCell) {
                        cellStyle =
                          'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700 border-dashed';
                        cellBadge = 'Skip';
                        statusLabel = 'Sunday test missed — continued without test score';
                      } else if (isDone) {
                        cellStyle = isWeeklyTestCell
                          ? 'bg-[#101B3D] text-white border-[#087F73]'
                          : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700';
                        cellBadge =
                          isWeeklyTestCell && typeof cell.session?.recordedTestMaxReps === 'number'
                            ? `${cell.session.recordedTestMaxReps}r`
                            : '✓';
                        statusLabel = isWeeklyTestCell
                          ? `completed Sunday test (${cell.session?.recordedTestMaxReps ?? 'logged'} reps)`
                          : 'completed workout';
                      } else if (isInProgress) {
                        cellStyle =
                          'bg-[var(--kc-accent-soft)] text-[var(--kc-accent-text)] border-[var(--kc-accent-stroke)]';
                        cellBadge = 'Live';
                        statusLabel = `${cell.session!.title} (in progress)`;
                      } else if (isMissed) {
                        cellStyle =
                          'bg-rose-50 dark:bg-rose-950/45 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-700';
                        cellBadge = isWeeklyTestCell ? 'Test!' : 'Miss';
                        statusLabel = `${cell.session!.title} (missed — ready to resume)`;
                      } else if (isLocked) {
                        cellStyle = isWeeklyTestCell
                          ? 'bg-[#101B3D]/5 dark:bg-slate-800/70 text-[#101B3D]/70 dark:text-slate-300 border-[#FF795B]/40'
                          : 'bg-slate-100/80 dark:bg-slate-800/50 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700/80';
                        cellBadge = isWeeklyTestCell ? 'Test' : 'Lock';
                        statusLabel = `${cell.session!.title} (locked — preview only)`;
                      } else if (isWeeklyTestCell) {
                        cellStyle =
                          'bg-[#FFF5F2] dark:bg-[#2C1A17] text-[#C84E32] dark:text-[#FFA28C] border-[#FF795B]/60';
                        cellBadge = 'Test';
                        statusLabel = `${cell.session!.title} (Sunday max strict test)`;
                      } else if (isRecovery) {
                        cellStyle =
                          'bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300 border-amber-300 dark:border-amber-700';
                        cellBadge = 'Rec';
                      }

                      return (
                        <button
                          key={cell.key}
                          type="button"
                          data-day-status={isTestSkippedCell ? 'test_skipped' : status}
                          data-program-day={cell.programDay}
                          data-date={cell.dateIso || undefined}
                          data-today={isToday ? 'true' : undefined}
                          aria-current={isToday ? 'date' : undefined}
                          aria-pressed={isSelected}
                          onClick={() => {
                            setSelectedWeekNum(cell.weekNumber);
                            setSelectedCellKey(cell.key);
                          }}
                          aria-label={`Day ${cell.programDay}${cellDateLabel ? `, ${cellDateLabel}` : ''} — ${statusLabel}`}
                          className={`min-h-[46px] sm:min-h-[52px] rounded-lg border flex flex-col items-center justify-center px-0.5 py-1 text-[11px] sm:text-xs tabular-nums transition-all ${cellStyle} ${
                            isSelected
                              ? 'ring-2 ring-[var(--kc-accent-stroke)] ring-offset-1 ring-offset-[var(--kc-surface)]'
                              : isToday
                                ? 'ring-1 ring-slate-500/70 dark:ring-slate-400/70'
                                : ''
                          }`}
                        >
                          <span className="font-semibold leading-none">
                            D{cell.programDay}
                          </span>
                          <span className="mt-1 leading-none text-[9px] sm:text-[10px] font-semibold uppercase inline-flex items-center gap-0.5">
                            {isLocked && !isWeeklyTestCell ? (
                              <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                            ) : (
                              cellBadge
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            )}

            {/* Compact Legend */}
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400 pt-1">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[var(--kc-accent)]" />
                Available
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500/80" />
                Done
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-rose-500/80" />
                Missed
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-amber-400/80" />
                Recovery
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-slate-300 dark:bg-slate-600" />
                Locked
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm border border-dashed border-slate-400 dark:border-slate-500" />
                Rest
              </span>
            </div>
          </section>

          {/* D. SELECTED DAY WORKOUT DETAILS (or Read-Only Preview / Rest Day guidance) */}
          {selectedCell && (() => {
            const selectedDayState = progression?.getCalendarDayStatus(
              selectedCell.programDay,
              selectedCell.session,
              selectedCell.dateIso,
            );
            const selectedStatus = selectedDayState?.status || (selectedCell.session ? 'locked' : 'rest');
            const isSelectedLocked = selectedStatus === 'locked';
            const isSelectedMissed = selectedStatus === 'missed';
            const isSelectedInProgress = selectedStatus === 'in_progress';
            const isSelectedDone = selectedStatus === 'completed';

            return (
            <section
              data-testid="selected-day-panel"
              data-day-status={selectedStatus}
              className={`rounded-2xl border p-4 sm:p-5 space-y-3 transition-colors ${
                isSelectedLocked
                  ? 'bg-slate-50/80 dark:bg-slate-900/60 border-dashed border-slate-300 dark:border-slate-700'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 border-t-[3px] border-t-[var(--kc-accent)]'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    Day {selectedCell.programDay} · Week {selectedCell.weekNumber}
                    {selectedCell.dateIso ? ` · ${formatDateWithWeekday(selectedCell.dateIso)}` : ''}
                  </p>
                  <h3 className="mt-0.5 text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100">
                    {selectedCell.isUngenerated
                      ? `Week ${selectedCell.weekNumber} — Not Yet Generated`
                      : selectedCell.session
                        ? selectedCell.session.title
                        : 'Rest & Recovery Day'}
                  </h3>
                </div>
                {isSelectedDone ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400 shrink-0">
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    Done
                  </span>
                ) : isSelectedLocked ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400 shrink-0">
                    <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                    Locked
                  </span>
                ) : isSelectedMissed ? (
                  <span className="text-xs font-semibold text-rose-600 dark:text-rose-400 shrink-0">
                    Missed · Next up
                  </span>
                ) : isSelectedInProgress ? (
                  <span className="text-xs font-semibold text-[var(--kc-accent-text)] shrink-0">
                    In progress
                  </span>
                ) : selectedCell.session ? (
                  <span className="text-xs font-semibold text-[var(--kc-accent-text)] shrink-0">
                    Available
                  </span>
                ) : null}
              </div>

              {selectedCell.session ? (
                <>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                    <span className="capitalize font-medium text-[var(--kc-accent-text)]">
                      {selectedCell.session.sessionType} session
                    </span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                      ~{selectedCell.session.estimatedMinutes} min
                    </span>
                    {isGroupedStrengthPlan && (
                      <span className="tabular-nums font-medium text-slate-700 dark:text-slate-300">
                        {selectedCell.session.exercises.length} exercises
                      </span>
                    )}
                  </div>

                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {selectedCell.session.adaptationNote || selectedCell.session.coachingNote}
                  </p>

                  {/* Full exercise list: grouped into Warm-up / Main Workout / Recovery for Push-ups */}
                  {(() => {
                    const renderExRow = (
                      pe: PlanDay['exercises'][number],
                      globalIdx: number,
                    ) => {
                      const ex = getExerciseById(pe.exerciseId);
                      const isLastEx = globalIdx === selectedCell.session!.exercises.length - 1;
                      const betweenExRest = Math.min(120, Math.max(30, pe.restSeconds + 15));
                      const rowKey = `${currentPlan.id}-${selectedCellKey || 'sel'}-${pe.exerciseId}-${globalIdx}`;
                      const isOpen = expandedExKey === rowKey;
                      return (
                        <details
                          key={rowKey}
                          open={isOpen}
                          onToggle={(e) => {
                            const nextOpen = (e.currentTarget as HTMLDetailsElement).open;
                            setExpandedExKey((prev) => {
                              if (nextOpen) return rowKey;
                              return prev === rowKey ? null : prev;
                            });
                          }}
                          className="group py-2.5"
                        >
                          <summary className="flex items-center justify-between gap-2.5 cursor-pointer select-none min-w-0 list-none">
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                              {ex && (
                                <div className="w-12 h-10 shrink-0">
                                  <ExerciseVisual
                                    visualKey={ex.visualKey}
                                    exerciseId={ex.id}
                                    alt={ex.name}
                                    aspectClass="w-12 h-10 !rounded-lg"
                                    animate={false}
                                  />
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <p
                                  className={`text-sm font-semibold text-slate-900 dark:text-slate-100 ${
                                    isGroupedStrengthPlan ? 'leading-snug' : 'truncate'
                                  }`}
                                >
                                  {globalIdx + 1}. {ex?.name || pe.exerciseId}
                                </p>
                                {isGroupedStrengthPlan ? (
                                  <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                                    <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                                      {pe.sets} × {pe.reps}
                                    </span>
                                    <span className="text-slate-400 dark:text-slate-500"> · </span>
                                    <span>Rest {pe.restSeconds}s</span>
                                  </p>
                                ) : (
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                    Rest {pe.restSeconds}s
                                    {!isLastEx ? ` · ${betweenExRest}s before next` : ''}
                                  </p>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {!isGroupedStrengthPlan && (
                                <span className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap tabular-nums">
                                  {pe.sets} × {pe.reps}
                                </span>
                              )}
                              <ChevronDown
                                className="w-4 h-4 text-slate-400 transition-transform group-open:rotate-180"
                                aria-hidden="true"
                              />
                            </div>
                          </summary>

                          <div className="mt-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 space-y-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                            {ex && isOpen && (
                              <div className="max-w-sm mx-auto">
                                <ExerciseDemoPlayer
                                  visualKey={ex.visualKey}
                                  exerciseId={ex.id}
                                  alt={ex.name}
                                  aspectClass="aspect-[4/3]"
                                  compact
                                  fallbackText={pe.tempoNote}
                                />
                              </div>
                            )}
                            {ex ? (
                              <>
                                <div>
                                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                                    How to perform
                                  </p>
                                  <ol className="mt-1 list-decimal list-inside space-y-0.5">
                                    {ex.instructions.slice(0, 3).map((s, i) => (
                                      <li key={i}>{s}</li>
                                    ))}
                                  </ol>
                                </div>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-1.5 border-t border-slate-200/70 dark:border-slate-700/70">
                                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                                    Safety:
                                  </span>{' '}
                                  {ex.safetyNotes}
                                </p>
                              </>
                            ) : (
                              <p>Follow {pe.tempoNote || 'slow, controlled form'} with steady breathing.</p>
                            )}
                          </div>
                        </details>
                      );
                    };

                    if (!isGroupedStrengthPlan) {
                      return (
                        <div className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800">
                          {selectedCell.session.exercises.map((pe, idx) => renderExRow(pe, idx))}
                        </div>
                      );
                    }

                    const isRecoverySession = selectedCell.session.sessionType === 'recovery';
                    const isWeeklyTestSession = Boolean(selectedCell.session.isWeeklyTest);
                    const isWarmupRow = (pe: PlanDay['exercises'][number], idx: number) => {
                      if (isWeeklyTestSession) return idx < selectedCell.session!.exercises.length - 1;
                      if (isPullupPlan) return isPullupWarmupDisplayItem(pe.exerciseId);
                      return isPushupWarmupDisplayItem(pe.exerciseId, pe.sets, pe.restSeconds);
                    };
                    const indexed = selectedCell.session.exercises.map((pe, idx) => ({ pe, idx }));
                    const warmups = isRecoverySession
                      ? indexed
                      : indexed.filter(({ pe, idx }) => isWarmupRow(pe, idx));
                    const mains = isRecoverySession
                      ? []
                      : indexed.filter(({ pe, idx }) => !isWarmupRow(pe, idx));

                    return (
                      <div className="space-y-3 pt-1">
                        {isRecoverySession ? (
                          <div
                            data-testid="pushup-section-recovery"
                            className="rounded-xl border border-emerald-200/80 dark:border-emerald-800/60 bg-emerald-50/40 dark:bg-emerald-950/20 px-3 py-1"
                          >
                            <div className="flex items-center gap-1.5 py-2 text-[11px] font-bold uppercase tracking-[0.08em] text-[#087F73] dark:text-[#5EEAD4]">
                              <HeartPulse className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Recovery &amp; Mobility ({warmups.length})</span>
                            </div>
                            <div className="divide-y divide-emerald-200/60 dark:divide-emerald-800/40">
                              {warmups.map(({ pe, idx }) => renderExRow(pe, idx))}
                            </div>
                          </div>
                        ) : (
                          <>
                            {warmups.length > 0 && (
                              <div
                                data-testid="pushup-section-warmup"
                                className="rounded-xl border border-[#FF795B]/30 bg-[#FFF7F4] dark:bg-[#2A1D1B]/40 px-3 py-1"
                              >
                                <div className="flex items-center gap-1.5 py-2 text-[11px] font-bold uppercase tracking-[0.08em] text-[#C84E32] dark:text-[#FFA28C]">
                                  <Flame className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Warm-up ({warmups.length})</span>
                                </div>
                                <div className="divide-y divide-[#FF795B]/20">
                                  {warmups.map(({ pe, idx }) => renderExRow(pe, idx))}
                                </div>
                              </div>
                            )}
                            {mains.length > 0 && (
                              <div
                                data-testid="pushup-section-main"
                                className="rounded-xl border border-[#087F73]/30 bg-[#F2FBF9] dark:bg-[#0B2624]/45 px-3 py-1"
                              >
                                <div className="flex items-center gap-1.5 py-2 text-[11px] font-bold uppercase tracking-[0.08em] text-[#087F73] dark:text-[#5EEAD4]">
                                  <Dumbbell className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Main Workout ({mains.length})</span>
                                </div>
                                <div className="divide-y divide-[#087F73]/20">
                                  {mains.map(({ pe, idx }) => renderExRow(pe, idx))}
                                </div>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    );
                  })()}

                  {isSelectedLocked ? (
                    <div
                      role="note"
                      data-testid="locked-day-notice"
                      className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3.5 flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed"
                    >
                      <Lock
                        className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <div>
                        <p className="font-semibold text-slate-800 dark:text-slate-100">
                          Read-only preview · Locked
                        </p>
                        <p className="mt-0.5">
                          {selectedDayState?.lockReason ||
                            'Complete the previous required workout first to unlock this session.'}
                        </p>
                      </div>
                    </div>
                  ) : (() => {
                    const isCompletedStandaloneStrengthDay =
                      (isPushupPlan &&
                        isPushupDayCompleted(
                          currentPlan,
                          selectedCell.weekNumber,
                          selectedCell.session!.id,
                          workouts,
                        )) ||
                      (isPullupPlan &&
                        isPullupDayCompleted(
                          currentPlan,
                          selectedCell.weekNumber,
                          selectedCell.session!.id,
                          workouts,
                        ));
                    const isCompletedPullupDay =
                      isPullupPlan &&
                      isPullupDayCompleted(
                        currentPlan,
                        selectedCell.weekNumber,
                        selectedCell.session!.id,
                        workouts,
                      );
                    const matchesDraft =
                      !isCompletedStandaloneStrengthDay &&
                      activeDraft &&
                      activeDraft.planId === currentPlan.id &&
                      activeDraft.weekNumber === selectedCell.weekNumber &&
                      activeDraft.dayId === selectedCell.session!.id;
                    const isSundayTest = Boolean(selectedCell.session!.isWeeklyTest);
                    const isTestSkipped = Boolean(selectedCell.session!.testSkipped);
                    return (
                      <div className="space-y-2.5">
                        {isCompletedStandaloneStrengthDay && (
                          <div
                            data-testid={
                              isCompletedPullupDay
                                ? 'pullup-completed-day-banner'
                                : 'pushup-completed-day-banner'
                            }
                            className="rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800/70 px-3.5 py-2.5 flex items-center gap-2 text-xs font-semibold text-[#087F73] dark:text-[#7EE8DA]"
                          >
                            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>
                              Completed{selectedCell.session!.isWeeklyTest && typeof selectedCell.session!.recordedTestMaxReps === 'number'
                                ? ` · ${selectedCell.session!.recordedTestMaxReps} strict reps recorded`
                                : ' · Saved workout report available'}
                            </span>
                          </div>
                        )}
                        {isSundayTest && isTestSkipped && (
                          <div
                            data-testid="missed-test-continued-notice"
                            className="rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800 p-3 text-xs text-amber-900 dark:text-amber-200"
                          >
                            Missed Sunday test — you chose to continue without recording a rep count. No test score was fabricated.
                          </div>
                        )}
                        <button
                          type="button"
                          data-testid={isCompletedStandaloneStrengthDay ? 'view-completed-report-btn' : 'launch-workout-btn'}
                          onClick={() =>
                            onLaunchWorkout(
                              currentPlan,
                              selectedCell.weekNumber,
                              selectedCell.session!,
                              selectedCell.programDay,
                            )
                          }
                          className={`w-full min-h-[46px] rounded-xl inline-flex items-center justify-center gap-2 text-sm font-semibold transition-colors ${
                            isCompletedStandaloneStrengthDay
                              ? 'bg-[#087F73]/10 dark:bg-[#087F73]/20 border border-[#087F73]/30 text-[#087F73] dark:text-[#7EE8DA] hover:bg-[#087F73]/15'
                              : selectedCell.session!.completed && !matchesDraft
                                ? 'border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                                : 'bg-[var(--kc-accent)] hover:bg-[var(--kc-accent-hover)] text-[var(--kc-accent-on)]'
                          }`}
                        >
                          {isCompletedStandaloneStrengthDay ? (
                            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                          )}
                          <span>
                            {isCompletedStandaloneStrengthDay
                              ? 'View Completed Report'
                              : matchesDraft
                                ? 'Resume Workout'
                                : isSundayTest && !selectedCell.session!.completed
                                  ? isTestSkipped || isSelectedMissed
                                    ? 'Take Test Today'
                                    : 'Start Sunday Max Test'
                                  : isSelectedMissed
                                    ? 'Start Missed Session'
                                    : selectedCell.session!.completed
                                      ? isSundayTest
                                        ? 'Retake Test'
                                        : 'Repeat Workout'
                                      : 'Play Workout'}
                          </span>
                        </button>
                        {isSundayTest && !selectedCell.session!.completed && !isTestSkipped && (
                          <button
                            type="button"
                            data-testid="continue-without-test-btn"
                            onClick={() =>
                              void handleContinueWithoutTest(
                                selectedCell.weekNumber,
                                selectedCell.session!.id,
                              )
                            }
                            className="w-full min-h-[42px] rounded-xl border border-dashed border-amber-400 dark:border-amber-700 bg-amber-50/60 dark:bg-amber-950/25 text-xs font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100/70 transition-colors"
                          >
                            Missed Sunday test? Continue Without Test Result
                          </button>
                        )}
                      </div>
                    );
                  })()}
                </>
              ) : selectedCell.isUngenerated ? (
                <div
                  data-testid="ungenerated-week-notice"
                  className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-dashed border-slate-300 dark:border-slate-700 p-4 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed space-y-1.5"
                >
                  <p className="font-semibold text-slate-800 dark:text-slate-100">
                    Adaptive schedule not generated yet
                  </p>
                  <p>
                    Week {selectedCell.weekNumber} will be built after Week {selectedCell.weekNumber - 1}&apos;s Sunday maximum strict {goalLowerLabel} test (or after choosing to continue without a test result). No future workouts are pre-invented.
                  </p>
                </div>
              ) : (
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  {currentPlan.weeks.find((w) => w.weekNumber === selectedCell.weekNumber)
                    ?.recoveryGuidance ||
                    'Scheduled rest day. Light walking, hydration, and steady sleep support muscle and tendon adaptation before your next session.'}
                </p>
              )}
            </section>
            );
          })()}

          {/* C. WEEKLY BREAKDOWN */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {currentPlan.weeks.map((week) => {
                const doneCount = week.days.filter((d) => d.completed).length;
                const active = currentWeek?.weekNumber === week.weekNumber;
                return (
                  <button
                    key={week.weekNumber}
                    type="button"
                    onClick={() => {
                      setSelectedWeekNum(week.weekNumber);
                      const firstPd = week.days[0]
                        ? getProgramDayForSession(week.weekNumber, week.days[0])
                        : (week.weekNumber - 1) * 7 + 1;
                      setSelectedMonth(
                        isLegacyPlan(currentPlan)
                          ? Math.ceil(week.weekNumber / 4)
                          : Math.ceil(firstPd / 30),
                      );
                      setSelectedCellKey(`d${firstPd}`);
                    }}
                    className={`min-h-[36px] px-3 rounded-lg text-xs font-medium whitespace-nowrap tabular-nums transition-colors ${
                      active
                        ? 'bg-[var(--kc-accent)] text-[var(--kc-accent-on)]'
                        : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    W{week.weekNumber} ({doneCount}/{week.days.length})
                  </button>
                );
              })}
            </div>

            {currentWeek && (() => {
              const legacy = isLegacyPlan(currentPlan);
              const span = legacy
                ? {
                    startDay: (currentWeek.weekNumber - 1) * 7 + 1,
                    endDay: Math.min(totalCalendarDays, currentWeek.weekNumber * 7),
                  }
                : getWeekDaySpan(currentPlan.durationMonths, currentWeek.weekNumber);
              const trainingDaysSet = new Set(
                currentWeek.days.map((d) => getProgramDayForSession(currentWeek.weekNumber, d)),
              );
              const restDays: number[] = [];
              for (let pd = span.startDay; pd <= span.endDay; pd++) {
                if (!trainingDaysSet.has(pd)) restDays.push(pd);
              }
              return (
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
                  <div>
                    <h3 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100">
                      Week {currentWeek.weekNumber}: {currentWeek.focus}
                    </h3>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      Days {span.startDay}–{span.endDay} · {currentWeek.days.length} training{' '}
                      {currentWeek.days.length === 1 ? 'day' : 'days'} · {restDays.length} rest{' '}
                      {restDays.length === 1 ? 'day' : 'days'}
                    </p>
                    {currentWeek.progressionFocus && (
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          Progression:
                        </span>{' '}
                        {currentWeek.progressionFocus}
                      </p>
                    )}
                    {currentWeek.recoveryGuidance && (
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          Recovery:
                        </span>{' '}
                        {currentWeek.recoveryGuidance}
                      </p>
                    )}
                  </div>

                  <div className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800">
                    {currentWeek.days.map((day) => {
                      const pd = getProgramDayForSession(currentWeek.weekNumber, day);
                      const rowState = progression?.getCalendarDayStatus(pd, day, day.scheduledDate);
                      const rowStatus = rowState?.status || (day.completed ? 'completed' : 'locked');
                      const rowLabel =
                        rowStatus === 'completed'
                          ? 'Done'
                          : rowStatus === 'in_progress'
                            ? 'In progress'
                            : rowStatus === 'missed'
                              ? 'Missed'
                              : rowStatus === 'locked'
                                ? 'Locked'
                                : 'Available';
                      const rowClass =
                        rowStatus === 'completed'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : rowStatus === 'missed'
                            ? 'text-rose-600 dark:text-rose-400'
                            : rowStatus === 'locked'
                              ? 'text-slate-400 dark:text-slate-500'
                              : 'text-[var(--kc-accent-text)]';
                      return (
                        <button
                          key={day.id}
                          type="button"
                          onClick={() => {
                            setSelectedCellKey(`d${pd}`);
                            setSelectedMonth(
                              legacy ? Math.ceil(currentWeek.weekNumber / 4) : Math.ceil(pd / 30),
                            );
                          }}
                          className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/40 rounded-lg px-1.5 -mx-1.5 transition-colors"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                              {day.title}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                              Day {pd}
                              {day.scheduledDate ? ` · ${formatDateWithWeekday(day.scheduledDate)}` : ''} ·{' '}
                              {day.exercises.length} exercises · ~{day.estimatedMinutes}m
                            </p>
                          </div>
                          <span className={`text-[11px] font-medium shrink-0 inline-flex items-center gap-1 ${rowClass}`}>
                            {rowStatus === 'locked' && <Lock className="w-3 h-3" aria-hidden="true" />}
                            <span>{rowLabel}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {restDays.length > 0 && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800 tabular-nums">
                      Rest days:{' '}
                      {restDays.map((pd) => `Day ${pd}`).join(', ')}
                    </p>
                  )}
                </div>
              );
            })()}
          </section>
        </div>
        );
      })()}
    </div>
  );
};
