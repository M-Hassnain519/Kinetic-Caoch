import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Play,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { findAssessmentForProgram, resolveProgramKey } from '../data/assessments';
import {
  findGoalCatalogForPlan,
  GOAL_CATALOG,
  GOAL_CATALOG_BY_KEY,
  HERO_BANNER_IMAGE,
  type GoalCatalogItem,
  type GoalCategoryId,
} from '../data/goalVisuals';
import { GoalCard } from '../components/GoalCard';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { getPlanDurationLabel, getPlanTotalDays } from '../lib/programDuration';
import { computePlanProgression, getLocalTodayIso } from '../lib/progressionRules';
import { getVisibleGoalTitle, isKnockKneesPlan } from '../lib/knockKnees';
import type {
  ActiveWorkoutDraft,
  GoalId,
  TrainingPlan,
  WorkoutLog,
} from '../types/fitness';

interface HomeScreenProps {
  onOpenPlan: (planId: string) => void;
  onStartAssessment: (goalId: GoalId, options?: { fullBody?: boolean }) => void;
  onResumeDraft?: () => void;
  onDiscardDraft?: () => void;
}

interface GoalCategoryConfig {
  id: GoalCategoryId;
  label: string;
}

// Extensible category chips covering strictly the six real goals
const GOAL_CATEGORIES: GoalCategoryConfig[] = [
  { id: 'all', label: 'All Goals' },
  { id: 'upper_body', label: 'Upper Body' },
  { id: 'lower_body', label: 'Lower Body' },
  { id: 'strength', label: 'Strength' },
  { id: 'support', label: 'Support & Mobility' },
];

function parseIsoDayUtc(iso?: string): number | null {
  if (!iso) return null;
  const parts = iso.slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  return Date.UTC(parts[0], parts[1] - 1, parts[2]);
}

function formatShortStartDate(iso: string): string {
  const utc = parseIsoDayUtc(iso);
  if (utc === null) return '';
  return new Date(utc).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function computePlanMetrics(
  plan: TrainingPlan,
  workouts: WorkoutLog[],
  activeDraft: ActiveWorkoutDraft | null,
  todayIso: string,
) {
  const totalCalendarDays = getPlanTotalDays(plan);
  const progression = computePlanProgression(plan, workouts, activeDraft, todayIso);
  const completedSessions = progression.completedCount;
  const totalSessions = progression.totalRequiredCount;
  const completionPct = progression.progressPercent;

  let dayLabel = `Day 1 of ${totalCalendarDays}`;
  if (progression.isPlanComplete) {
    dayLabel = 'Programme complete';
  } else if (progression.nextRequiredDay) {
    const nextPd = progression.nextRequiredDay.programDay;
    const nextState = progression.dayStateByKey[progression.nextRequiredDay.key];
    if (nextState?.status === 'in_progress') {
      dayLabel = `Day ${nextPd} in progress`;
    } else if (nextState?.isMissed) {
      dayLabel = `Day ${nextPd} missed · Next up`;
    } else {
      dayLabel = `Next: Day ${nextPd} of ${totalCalendarDays}`;
    }
  } else {
    const startIso =
      plan.startDate?.slice(0, 10) ||
      plan.weeks[0]?.days[0]?.scheduledDate?.slice(0, 10) ||
      plan.createdAt.slice(0, 10);
    const startUtc = parseIsoDayUtc(startIso);
    if (startUtc !== null) {
      const now = new Date();
      const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
      const diffDays = Math.floor((todayUtc - startUtc) / 86_400_000) + 1;
      if (diffDays < 1) {
        const formatted = formatShortStartDate(startIso);
        dayLabel = formatted ? `Starts ${formatted}` : `Day 1 of ${totalCalendarDays}`;
      } else {
        dayLabel = `Day ${Math.min(totalCalendarDays, diffDays)} of ${totalCalendarDays}`;
      }
    }
  }

  if (isKnockKneesPlan(plan)) {
    return {
      durationLabel: 'Weekly routine',
      dayLabel: 'Mon · Wed · Fri + Recovery days',
      completionPct: 0,
      completedSessions,
      totalSessions: Math.max(3, totalSessions),
    };
  }

  const durationLabel = getPlanDurationLabel(plan);

  return {
    durationLabel,
    dayLabel,
    completionPct,
    completedSessions,
    totalSessions,
  };
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  onOpenPlan,
  onStartAssessment,
  onResumeDraft,
  onDiscardDraft,
}) => {
  const {
    plans,
    workouts,
    assessments,
    assessmentDrafts,
    notifications,
    activeDraft,
    syncStatus,
    pendingSyncCount,
    user,
    markNotificationRead,
  } = useApp();

  const [selectedCategory, setSelectedCategory] = useState<GoalCategoryId>('all');
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const chipRowRef = useRef<HTMLDivElement | null>(null);

  const todayIso = useMemo(() => getLocalTodayIso(), []);

  const activePlans = useMemo(
    () => plans.filter((p) => p.status === 'active'),
    [plans],
  );

  const unreadNotices = useMemo(
    () => notifications.filter((n) => !n.read).slice(0, 2),
    [notifications],
  );

  const filteredGoals = useMemo(() => {
    if (selectedCategory === 'all') return GOAL_CATALOG;
    return GOAL_CATALOG.filter((item) => item.categories.includes(selectedCategory));
  }, [selectedCategory]);

  const primaryActivePlan = activePlans[0] || null;
  const primaryActiveMetrics = useMemo(
    () =>
      primaryActivePlan
        ? computePlanMetrics(primaryActivePlan, workouts, activeDraft, todayIso)
        : null,
    [primaryActivePlan, workouts, activeDraft, todayIso],
  );
  const primaryActiveGoal = primaryActivePlan
    ? findGoalCatalogForPlan(primaryActivePlan)
    : null;

  const statusLine = user
    ? syncStatus === 'synced' && pendingSyncCount === 0
      ? 'Cloud synced'
      : syncStatus === 'syncing'
        ? 'Syncing…'
        : syncStatus === 'pending'
          ? `Pending sync (${pendingSyncCount})`
          : 'Sync paused'
    : 'Guest Mode · Saved on device';

  const hasActiveForGoal = (item: GoalCatalogItem) =>
    activePlans.some((p) =>
      item.fullBody
        ? p.goalTitle === 'Full Body Workout'
        : p.goalId === item.goalId && p.goalTitle !== 'Full Body Workout',
    );

  const hasAssessmentForGoal = (item: GoalCatalogItem) =>
    Boolean(
      findAssessmentForProgram(
        assessments,
        resolveProgramKey(item.goalId, item.fullBody),
      ),
    );

  const hasDraftForGoal = (item: GoalCatalogItem) => {
    const key = resolveProgramKey(item.goalId, item.fullBody);
    const d = assessmentDrafts[key];
    if (!d) return false;
    return (
      d.stepIndex > 0 ||
      Object.values(d.answers || {}).some((v) =>
        Array.isArray(v) ? v.length > 0 : String(v ?? '').trim().length > 0,
      )
    );
  };

  const markImageFailed = (key: string) => {
    setFailedImages((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  };

  const heroImage =
    primaryActiveGoal && !failedImages[`hero_${primaryActiveGoal.key}`]
      ? primaryActiveGoal.theme.image
      : HERO_BANNER_IMAGE;
  const heroImageFailed = primaryActiveGoal
    ? Boolean(failedImages[`hero_${primaryActiveGoal.key}`])
    : Boolean(failedImages.hero_default);

  const fullBodyCount = GOAL_CATALOG_BY_KEY.full_body.exerciseCount;

  return (
    <div className="space-y-5 sm:space-y-6 min-w-0 -mx-4 px-4 -mt-5 pt-3 pb-4 sm:mx-0 sm:px-0 sm:mt-0 sm:pt-0 sm:pb-0 bg-gradient-to-b from-[#101B3D]/[0.07] via-[#087F73]/[0.03] to-transparent dark:from-[#101B3D]/65 dark:via-[#087F73]/14 dark:to-transparent sm:bg-none w-[calc(100%+2rem)] sm:w-full">
      {/* Quiet top status strip */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <p className="text-xs font-medium text-[#3A4A6B] dark:text-[#9DB2CE] leading-snug">
          {statusLine}
        </p>
        <PWAInstallButton
          variant="subtle"
          className="!min-h-[32px] !py-1 !px-2.5 !text-xs shrink-0"
        />
      </div>

      {/* Section 1: Compact Wide Featured Fitness Banner (Deep Navy -> Teal + Coral Accent) */}
      <section
        aria-label="Featured fitness banner"
        className="relative rounded-[22px] sm:rounded-[26px] overflow-hidden shadow-[0_14px_30px_-14px_rgba(16,27,61,0.5)] dark:shadow-[0_16px_34px_-14px_rgba(0,0,0,0.7)] h-[164px] sm:h-[198px] lg:h-[224px] flex items-center bg-[#101B3D]"
      >
        {!heroImageFailed && (
          <img
            src={heroImage}
            alt={
              primaryActivePlan
                ? `${getVisibleGoalTitle(primaryActivePlan)} featured workout photo`
                : 'Athletes performing dynamic bodyweight training'
            }
            referrerPolicy="no-referrer"
            onError={() =>
              markImageFailed(primaryActiveGoal ? `hero_${primaryActiveGoal.key}` : 'hero_default')
            }
            className="absolute inset-0 w-full h-full object-cover object-[80%_22%]"
          />
        )}

        {/* Deep navy (#101B3D) to emerald teal (#087F73) readability overlay */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-[#101B3D]/95 via-[#101B3D]/80 to-[#087F73]/35"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#101B3D]/60 via-transparent to-transparent"
        />

        <div className="relative z-10 w-full h-full px-4 py-4 sm:px-7 sm:py-6 flex flex-col justify-between max-w-[86%] sm:max-w-lg">
          <div className="space-y-1 sm:space-y-1.5">
            <div className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="w-2 h-2 rounded-full bg-[#FF795B] shrink-0"
              />
              <span className="text-[10.5px] sm:text-xs font-bold uppercase tracking-[0.12em] text-[#FFB39F]">
                {primaryActivePlan && primaryActiveMetrics
                  ? `Active · ${primaryActiveMetrics.durationLabel}`
                  : 'Featured Challenge'}
              </span>
            </div>

            <h1 className="font-display text-[1.35rem] sm:text-[1.85rem] lg:text-[2.1rem] font-extrabold tracking-tight text-white leading-[1.08]">
              {primaryActivePlan
                ? getVisibleGoalTitle(primaryActivePlan)
                : 'Full-Body Strength'}
            </h1>

            <p className="text-[12.5px] sm:text-sm text-white/85 leading-snug whitespace-nowrap truncate">
              {primaryActivePlan && primaryActiveMetrics
                ? isKnockKneesPlan(primaryActivePlan)
                  ? 'Repeatable weekly routine · Mon / Wed / Fri'
                  : `${primaryActiveMetrics.dayLabel} · ${primaryActiveMetrics.completionPct}% done`
                : `Plans tailored to your level · ${fullBodyCount} exercises`}
            </p>
          </div>

          <div className="flex items-center gap-2.5 pt-1">
            {primaryActivePlan ? (
              <button
                type="button"
                onClick={() => onOpenPlan(primaryActivePlan.id)}
                className="min-h-[40px] sm:min-h-[44px] px-4 sm:px-5 rounded-full bg-white hover:bg-slate-100 active:scale-[0.98] text-[#101B3D] text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-md shadow-[#101B3D]/25 transition-all cursor-pointer whitespace-nowrap"
              >
                <span>View Plan</span>
                <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#087F73]" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onStartAssessment('lower_body', { fullBody: true })}
                className="min-h-[40px] sm:min-h-[44px] px-4 sm:px-5 rounded-full bg-white hover:bg-slate-100 active:scale-[0.98] text-[#101B3D] text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-md shadow-[#101B3D]/25 transition-all cursor-pointer whitespace-nowrap"
              >
                <span>Start Now</span>
                <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#087F73]" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* Live completion bar across bottom edge for active hero plan */}
        {primaryActivePlan && primaryActiveMetrics && !isKnockKneesPlan(primaryActivePlan) && (
          <div
            role="progressbar"
            aria-valuenow={primaryActiveMetrics.completionPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`${getVisibleGoalTitle(primaryActivePlan)} progress`}
            className="absolute inset-x-0 bottom-0 h-1 bg-white/20"
          >
            <div
              className="h-full bg-[#FF795B] transition-all duration-300"
              style={{ width: `${primaryActiveMetrics.completionPct}%` }}
            />
          </div>
        )}
      </section>

      {/* Unfinished workout recovery strip (shown only when a draft exists) */}
      {activeDraft && onResumeDraft && (() => {
        const done = activeDraft.exercises.reduce(
          (sum, ex) => sum + ex.sets.filter((s) => s.completed).length,
          0,
        );
        const total = activeDraft.exercises.reduce((sum, ex) => sum + ex.sets.length, 0);
        const mins = Math.floor(activeDraft.elapsedSeconds / 60);
        const secs = String(activeDraft.elapsedSeconds % 60).padStart(2, '0');
        return (
          <section
            aria-label="Unfinished workout"
            className="rounded-2xl bg-[#101B3D] text-white p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-md shadow-[#101B3D]/15"
          >
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-[#FF795B] uppercase tracking-wide">
                Workout in progress
                {activeDraft.programDay ? ` · Day ${activeDraft.programDay}` : ''}
              </p>
              <p className="mt-0.5 text-sm sm:text-base font-bold truncate">
                {activeDraft.dayTitle}
              </p>
              <p className="text-xs text-white/75 tabular-nums">
                {done}/{total} sets done · {mins}:{secs} elapsed
                {activeDraft.paused ? ' · Paused' : ''}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onResumeDraft}
                className="min-h-[42px] px-4 rounded-full bg-[#087F73] hover:bg-[#0A9688] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                <span>Resume Workout</span>
              </button>
              {onDiscardDraft && (
                <button
                  type="button"
                  onClick={onDiscardDraft}
                  className="min-h-[42px] px-3 rounded-full text-xs font-medium text-white/75 hover:bg-white/10 transition-colors cursor-pointer"
                >
                  Discard
                </button>
              )}
            </div>
          </section>
        );
      })()}

      {/* Section 2: Active Programmes (shown when the user has one or more active plans) */}
      {activePlans.length > 0 && (
        <section aria-labelledby="active-goals-heading" className="space-y-3">
          <div className="flex items-baseline justify-between gap-3">
            <h2
              id="active-goals-heading"
              className="font-display text-lg sm:text-xl font-bold tracking-tight text-[#101B3D] dark:text-white"
            >
              Active Programmes
            </h2>
            <span className="text-xs font-semibold text-[#087F73] dark:text-[#5EEAD4] tabular-nums shrink-0">
              {activePlans.length} active
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {activePlans.map((plan) => {
              const metrics = computePlanMetrics(plan, workouts, activeDraft, todayIso);
              const goal = findGoalCatalogForPlan(plan);
              const thumbFailed = Boolean(failedImages[`active_${plan.id}`]);
              return (
                <button
                  key={plan.id}
                  type="button"
                  onClick={() => onOpenPlan(plan.id)}
                  className="group w-full text-left rounded-2xl bg-white dark:bg-[#111C33] border border-[#101B3D]/10 dark:border-white/10 hover:border-[#087F73]/50 active:scale-[0.99] p-3.5 flex flex-col gap-3 shadow-sm hover:shadow-md transition-all min-w-0 relative overflow-hidden cursor-pointer"
                >
                  <div
                    aria-hidden="true"
                    className={`absolute inset-0 bg-gradient-to-br ${goal.theme.activeWashClass} pointer-events-none`}
                  />
                  <div className="relative flex items-center gap-3 min-w-0">
                    <div
                      className={`w-13 h-13 rounded-xl overflow-hidden shrink-0 ${goal.theme.fallbackBgClass}`}
                    >
                      {!thumbFailed && (
                        <img
                          src={goal.theme.image}
                          alt={`${getVisibleGoalTitle(plan)} preview`}
                          referrerPolicy="no-referrer"
                          onError={() => markImageFailed(`active_${plan.id}`)}
                          className={`w-full h-full object-cover ${goal.imagePosition || 'object-center'}`}
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="font-display text-[15px] font-bold text-[#101B3D] dark:text-white truncate">
                          {getVisibleGoalTitle(plan)}
                        </h3>
                        {isKnockKneesPlan(plan) ? (
                          <span
                            className={`text-[11px] font-bold shrink-0 ${goal.theme.accentTextClass}`}
                          >
                            Weekly
                          </span>
                        ) : (
                          <span
                            className={`font-mono text-sm font-bold tabular-nums shrink-0 ${goal.theme.accentTextClass}`}
                          >
                            {metrics.completionPct}%
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-[#4A5A78] dark:text-slate-300 tabular-nums truncate">
                        {isKnockKneesPlan(plan)
                          ? '8 exercises · Mon / Wed / Fri'
                          : `${metrics.durationLabel} · ${metrics.dayLabel}`}
                      </p>
                    </div>
                  </div>

                  {!isKnockKneesPlan(plan) && (
                  <div className="relative space-y-1.5 mt-auto">
                    <div
                      role="progressbar"
                      aria-valuenow={metrics.completionPct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={`${getVisibleGoalTitle(plan)} completion`}
                      className="h-1.5 w-full rounded-full bg-slate-200/80 dark:bg-white/10 overflow-hidden"
                    >
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${metrics.completionPct}%`,
                          backgroundColor: goal.theme.accentHex,
                        }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-xs tabular-nums">
                      <span className="text-[#4A5A78] dark:text-slate-300">
                        {metrics.completedSessions} / {metrics.totalSessions} sessions
                      </span>
                      <span
                        className={`inline-flex items-center gap-0.5 font-semibold ${goal.theme.accentTextClass} group-hover:translate-x-0.5 transition-transform`}
                      >
                        <span>Open</span>
                        <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </span>
                    </div>
                  </div>
                  )}
                  {isKnockKneesPlan(plan) && (
                    <div className="relative flex items-center justify-between text-xs mt-auto pt-1">
                      <span className="text-[#4A5A78] dark:text-slate-300">
                        Repeats weekly
                      </span>
                      <span
                        className={`inline-flex items-center gap-0.5 font-semibold ${goal.theme.accentTextClass} group-hover:translate-x-0.5 transition-transform`}
                      >
                        <span>Open</span>
                        <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </span>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Section 3: Explore Workouts + Horizontal Swipeable Category Chips + Shared Goal Cards */}
      <section aria-labelledby="explore-workouts-heading" className="space-y-3 sm:space-y-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2
            id="explore-workouts-heading"
            className="font-display text-lg sm:text-2xl font-bold tracking-tight text-[#101B3D] dark:text-white"
          >
            Explore Workouts
          </h2>
          <span className="text-xs font-semibold text-[#4A5A78] dark:text-[#9DB2CE] tabular-nums shrink-0">
            {filteredGoals.length}{' '}
            {filteredGoals.length === 1 ? 'goal' : 'goals'}
          </span>
        </div>

        {/* Horizontal swipeable compact rounded category chips */}
        <div
          ref={chipRowRef}
          role="tablist"
          aria-label="Filter workout goals by category"
          className="-mx-4 px-4 sm:mx-0 sm:px-0 flex items-center gap-2 overflow-x-auto snap-x snap-mandatory scroll-smooth no-scrollbar pb-0.5"
        >
          {GOAL_CATEGORIES.map((category) => {
            const isSelected = selectedCategory === category.id;
            return (
              <button
                key={category.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setSelectedCategory(category.id)}
                className={`snap-start shrink-0 min-h-[38px] sm:min-h-[42px] px-4 rounded-full text-[13px] font-semibold whitespace-nowrap transition-all active:scale-[0.97] cursor-pointer ${
                  isSelected
                    ? 'bg-[#087F73] text-white shadow-sm shadow-[#087F73]/30'
                    : 'bg-[#E9EEF2] text-[#1D2B44] hover:bg-[#DCE4EB] dark:bg-[#16233D] dark:text-slate-200 dark:hover:bg-[#1E2F52]'
                }`}
              >
                {category.label}
              </button>
            );
          })}
        </div>

        {/* Balanced 2-column mobile grid (~160-175px per card) expanding to 3 columns on desktop */}
        <div
          aria-label="Workout programmes"
          className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-4"
        >
          {filteredGoals.map((item) => {
            const isActive = hasActiveForGoal(item);
            const hasDraft = hasDraftForGoal(item);
            const isAssessed = !isActive && hasAssessmentForGoal(item);

            const badgeLabel = isActive
              ? 'Active'
              : hasDraft
                ? 'Resume'
                : isAssessed
                  ? 'Assessed'
                  : item.difficultyLabel;

            return (
              <GoalCard
                key={item.key}
                item={item}
                badgeLabel={badgeLabel}
                description={item.subtitle}
                footerLabel={isActive ? 'Active plan' : `${item.exerciseCount} exercises`}
                highlighted={isActive}
                onClick={() =>
                  onStartAssessment(
                    item.goalId,
                    item.fullBody ? { fullBody: true } : undefined,
                  )
                }
              />
            );
          })}
        </div>
      </section>

      {/* Coaching Updates (shown only when unread notifications exist) */}
      {unreadNotices.length > 0 && (
        <section className="rounded-2xl bg-white dark:bg-[#111C33] border border-[#101B3D]/10 dark:border-white/10 p-4 space-y-2.5 shadow-sm">
          <h2 className="font-display text-base font-bold text-[#101B3D] dark:text-white">
            Coaching Updates
          </h2>
          <div className="divide-y divide-slate-200 dark:divide-white/10">
            {unreadNotices.map((item) => (
              <div key={item.id} className="py-2.5 first:pt-0 last:pb-0">
                <p className="text-sm font-semibold text-[#101B3D] dark:text-white">
                  {item.title}
                </p>
                <p className="mt-0.5 text-xs text-[#4A5A78] dark:text-slate-300 leading-relaxed">
                  {item.body}
                </p>
                <button
                  type="button"
                  onClick={() => void markNotificationRead(item.id)}
                  className="mt-1.5 inline-flex items-center gap-1 min-h-[40px] text-xs font-semibold text-[#087F73] dark:text-[#5EEAD4] hover:underline cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Dismiss</span>
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
