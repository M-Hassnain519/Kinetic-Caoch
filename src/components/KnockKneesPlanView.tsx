import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Clock,
  Dumbbell,
  Flame,
  Play,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { getExerciseById } from '../data/exercises';
import {
  getKnockKneesDisplayName,
  isKnockKneesWarmupItem,
  KNOCK_KNEES_GOAL_TITLE,
  KNOCK_KNEES_GUIDANCE,
  KNOCK_KNEES_MUSCLE_GROUPS,
} from '../lib/knockKnees';
import { ExerciseDemoPlayer } from './ExerciseDemoPlayer';
import { ExerciseVisual } from './ExerciseVisual';
import { KnockKneesSafetyModal } from './KnockKneesSafetyModal';
import {
  getIsoWeekBounds,
  getLocalTodayIso,
  getRollingSevenDays,
  toLocalIsoDate,
} from '../lib/rollingWeek';
import type { PlanDay, TrainingPlan, WorkoutLog } from '../types/fitness';

export interface KnockKneesPlanViewProps {
  plan: TrainingPlan;
  workouts: WorkoutLog[];
  onLaunchWorkout: (
    plan: TrainingPlan,
    weekNumber: number,
    day: PlanDay,
    programDay?: number,
  ) => void;
  onDeletePlan: (planId: string) => void;
}

export const KnockKneesPlanView: React.FC<KnockKneesPlanViewProps> = ({
  plan,
  workouts,
  onLaunchWorkout,
  onDeletePlan,
}) => {
  const week = plan.weeks[0];
  const weekDays = week?.days || [];

  // Map sessions onto their original non-consecutive Mon/Wed/Fri weekday rhythm
  const sessionByWeekDay = useMemo(() => {
    const map: Record<number, PlanDay> = {};
    const fallbackOrder = [1, 3, 5];
    weekDays.forEach((d, idx) => {
      const wd = d.weekDay && d.weekDay >= 1 && d.weekDay <= 7 ? d.weekDay : fallbackOrder[idx % 3];
      map[wd] = d;
    });
    return map;
  }, [weekDays]);

  const [todayIso, setTodayIso] = useState<string>(() => getLocalTodayIso());

  // Keep rolling 7-day strip accurate across midnight, reopen, and tab resume
  useEffect(() => {
    const syncToday = () => {
      const next = getLocalTodayIso();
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

  const rollingDays = useMemo(() => getRollingSevenDays(todayIso), [todayIso]);

  // Default selection is always local today (even on a recovery/rest day)
  const [selectedIso, setSelectedIso] = useState<string>(() => todayIso);

  // If today rolls forward past midnight and old selection leaves the 7-day window, snap to new today
  useEffect(() => {
    if (!rollingDays.some((d) => d.iso === selectedIso)) {
      setSelectedIso(todayIso);
    }
  }, [rollingDays, selectedIso, todayIso]);

  const [expandedExId, setExpandedExId] = useState<string | null>(null);
  const [safetyOpen, setSafetyOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Index completed workout local ISO dates per dayId so completion stays accurate to each day's own week
  const workoutDatesByDayId = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const w of workouts) {
      if (w.planId !== plan.id) continue;
      const localDt = new Date(w.createdAt);
      if (Number.isNaN(localDt.getTime())) continue;
      const localIso = toLocalIsoDate(localDt);
      const existing = map.get(w.dayId);
      if (existing) existing.push(localIso);
      else map.set(w.dayId, [localIso]);
    }
    return map;
  }, [workouts, plan.id]);

  const isSessionCompletedForDate = (session: PlanDay | null, targetIso: string): boolean => {
    if (!session) return false;
    const dates = workoutDatesByDayId.get(session.id);
    if (!dates || dates.length === 0) return false;
    const { startIso, endIso } = getIsoWeekBounds(targetIso);
    return dates.some((iso) => iso >= startIso && iso <= endIso);
  };

  const selectedDayInfo = rollingDays.find((d) => d.iso === selectedIso) || rollingDays[0];
  const selectedSession = sessionByWeekDay[selectedDayInfo.weekDay] || null;
  const selectedCompleted = isSessionCompletedForDate(selectedSession, selectedDayInfo.iso);
  const sessionMinutes = selectedSession?.estimatedMinutes || weekDays[0]?.estimatedMinutes || 25;
  const exerciseCount = selectedSession?.exercises.length || weekDays[0]?.exercises.length || 8;

  const warmupExercises = useMemo(
    () => (selectedSession?.exercises || []).filter((pe) => isKnockKneesWarmupItem(pe.exerciseId)),
    [selectedSession],
  );
  const mainExercises = useMemo(
    () => (selectedSession?.exercises || []).filter((pe) => !isKnockKneesWarmupItem(pe.exerciseId)),
    [selectedSession],
  );

  const renderExerciseRow = (pe: PlanDay['exercises'][number], idx: number) => {
    const def = getExerciseById(pe.exerciseId);
    const displayName = getKnockKneesDisplayName(pe.exerciseId, def?.name || pe.exerciseId);
    const isOpen = expandedExId === pe.exerciseId;

    return (
      <details
        key={pe.exerciseId}
        open={isOpen}
        onToggle={(e) => {
          const nextOpen = (e.currentTarget as HTMLDetailsElement).open;
          setExpandedExId((prev) => (nextOpen ? pe.exerciseId : prev === pe.exerciseId ? null : prev));
        }}
        className="group py-2.5"
      >
        <summary className="flex min-w-0 cursor-pointer list-none items-center justify-between gap-2.5 select-none">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {def && (
              <div className="h-10 w-12 shrink-0">
                <ExerciseVisual
                  visualKey={def.visualKey}
                  exerciseId={def.id}
                  alt={displayName}
                  aspectClass="w-12 h-10 !rounded-lg"
                  animate={false}
                />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold leading-snug text-slate-900 dark:text-slate-100">
                {idx + 1}. {displayName}
              </p>
              <p className="mt-0.5 text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
                <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                  {pe.sets} × {pe.reps}
                </span>
                <span className="text-slate-400"> · </span>
                <span>Rest {pe.restSeconds}s</span>
              </p>
            </div>
          </div>
          <ChevronDown
            className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>

        <div className="mt-2.5 space-y-3 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
          {def && isOpen && (
            <div className="mx-auto max-w-sm">
              <ExerciseDemoPlayer
                visualKey={def.visualKey}
                exerciseId={def.id}
                alt={displayName}
                aspectClass="aspect-[4/3]"
                compact
                hideBadge
                fallbackText={pe.tempoNote}
              />
            </div>
          )}
          {def && (
            <>
              <div>
                <p className="font-semibold text-slate-900 dark:text-slate-100">How to perform</p>
                <ol className="mt-1 list-inside list-decimal space-y-0.5">
                  {def.instructions.slice(0, 3).map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </div>
              {def.commonMistakes?.length ? (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">Avoid:</span>{' '}
                  {def.commonMistakes[0]}
                </p>
              ) : null}
            </>
          )}
        </div>
      </details>
    );
  };

  return (
    <div className="space-y-4">
      {/* 1. Weekly Routine Overview Card */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="space-y-3 p-4 sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-[#087F73] dark:text-teal-400">
                {KNOCK_KNEES_GOAL_TITLE} · Repeatable Weekly Routine
              </p>
              <h2 className="mt-0.5 font-display text-lg font-bold text-slate-900 dark:text-slate-100 sm:text-xl">
                {KNOCK_KNEES_GOAL_TITLE} Weekly Strengthening
              </h2>
            </div>

            {confirmDelete ? (
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onDeletePlan(plan.id);
                    setConfirmDelete(false);
                  }}
                  className="min-h-[34px] rounded-lg bg-red-600 px-3 text-xs font-medium text-white"
                >
                  Delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="min-h-[34px] px-2 text-xs text-slate-500"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                aria-label="Delete Knock Knees routine"
                className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg px-2 text-xs text-slate-500 hover:text-red-600 dark:hover:text-red-400"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Delete</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2 border-y border-slate-100 py-3 text-xs dark:border-slate-800">
            <div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Schedule</p>
              <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                Mon · Wed · Fri
              </p>
            </div>
            <div className="border-x border-slate-100 px-2.5 dark:border-slate-800">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Session</p>
              <p className="mt-0.5 font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                ~{sessionMinutes} min
              </p>
            </div>
            <div className="pl-1">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Routine</p>
              <p className="mt-0.5 font-semibold tabular-nums text-[#087F73] dark:text-teal-400">
                {exerciseCount} exercises
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {KNOCK_KNEES_MUSCLE_GROUPS.map((m) => (
                <span
                  key={m}
                  className="rounded-full bg-[#087F73]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#087F73] dark:bg-teal-500/15 dark:text-teal-300"
                >
                  {m}
                </span>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setSafetyOpen(true)}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 text-xs font-semibold text-[#087F73] hover:bg-emerald-100/70 dark:border-emerald-900/60 dark:bg-emerald-950/35 dark:text-teal-300"
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Before You Start
            </button>
          </div>
        </div>
      </section>

      {/* 2. Universal Rolling 7-Day Schedule (starts from local today) */}
      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Next 7 Days · {rollingDays[0].shortDate}–{rollingDays[6].shortDate}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              3 non-consecutive training days · 4 recovery days · Repeats weekly
            </p>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1.5">
          {rollingDays.map((d) => {
            const session = sessionByWeekDay[d.weekDay];
            const isToday = d.isToday;
            const isSelected = d.iso === selectedDayInfo.iso;
            const isDoneThisWeek = isSessionCompletedForDate(session || null, d.iso);

            return (
              <button
                key={d.iso}
                type="button"
                data-date={d.iso}
                data-weekday={d.weekDay}
                data-today={isToday ? 'true' : undefined}
                onClick={() => setSelectedIso(d.iso)}
                aria-pressed={isSelected}
                aria-current={isToday ? 'date' : undefined}
                aria-label={`${d.longWeekday} ${d.shortDate}${isToday ? ' (Today)' : ''} — ${session ? 'Training day' : 'Recovery day'}`}
                className={`flex min-h-[60px] flex-col items-center justify-center rounded-xl border px-1 py-1.5 text-center transition-all ${
                  isSelected
                    ? 'border-[#087F73] bg-[#087F73] text-white shadow-sm'
                    : isDoneThisWeek
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                      : session
                        ? 'border-[#087F73]/30 bg-[#F2FBF9] text-[#101B3D] dark:border-teal-800/60 dark:bg-[#0B2624]/45 dark:text-slate-100'
                        : 'border-dashed border-slate-200 bg-slate-50/70 text-slate-500 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-400'
                } ${isToday && !isSelected ? 'ring-1 ring-[#087F73]/60' : ''}`}
              >
                <span className="text-[10px] font-semibold uppercase tracking-wide opacity-80">
                  {d.shortWeekday}
                </span>
                <span className="mt-0.5 text-sm font-bold tabular-nums leading-none">
                  {d.dateNum}
                </span>
                <span className="mt-1 text-[9px] font-semibold uppercase leading-none">
                  {isDoneThisWeek ? 'Done' : session ? 'Train' : 'Rest'}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 3. Selected Day Exercises or Recovery Guidance */}
      {selectedSession ? (
        <section className="space-y-3 rounded-2xl border border-slate-200 border-t-[3px] border-t-[#087F73] bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-medium tabular-nums text-slate-500 dark:text-slate-400">
                {selectedDayInfo.longWeekday} · {selectedDayInfo.shortDate}
              </p>
              <h3 className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100 sm:text-lg">
                {selectedSession.title}
              </h3>
            </div>
            {selectedCompleted && (
              <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#087F73] dark:text-teal-400">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                Done
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
            <span className="inline-flex items-center gap-1 tabular-nums">
              <Clock className="h-3.5 w-3.5 text-[#087F73]" aria-hidden="true" />~
              {selectedSession.estimatedMinutes} min
            </span>
            <span className="font-medium text-slate-700 dark:text-slate-300">
              {selectedSession.exercises.length} exercises
            </span>
          </div>

          {selectedSession.coachingNote && (
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {selectedSession.coachingNote}
            </p>
          )}

          {/* Warm-up & Mobility */}
          <div className="rounded-xl border border-[#FF795B]/30 bg-[#FFF7F4] px-3 py-1 dark:bg-[#2A1D1B]/40">
            <div className="flex items-center gap-1.5 py-2 text-[11px] font-bold uppercase tracking-[0.08em] text-[#C84E32] dark:text-[#FFA28C]">
              <Flame className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Warm-up &amp; Mobility ({warmupExercises.length})</span>
            </div>
            <div className="divide-y divide-[#FF795B]/20">
              {warmupExercises.map((pe, i) => renderExerciseRow(pe, i))}
            </div>
          </div>

          {/* Main Exercises */}
          <div className="rounded-xl border border-[#087F73]/30 bg-[#F2FBF9] px-3 py-1 dark:bg-[#0B2624]/45">
            <div className="flex items-center gap-1.5 py-2 text-[11px] font-bold uppercase tracking-[0.08em] text-[#087F73] dark:text-[#5EEAD4]">
              <Dumbbell className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Main Exercises ({mainExercises.length})</span>
            </div>
            <div className="divide-y divide-[#087F73]/20">
              {mainExercises.map((pe, i) => renderExerciseRow(pe, i))}
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              onLaunchWorkout(plan, 1, selectedSession, selectedSession.programDay)
            }
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[#087F73] px-5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#06695f]"
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            {selectedCompleted ? 'Repeat Session' : 'Start Workout'}
          </button>
        </section>
      ) : (
        <section className="space-y-2 rounded-2xl border border-dashed border-emerald-300/80 bg-emerald-50/40 p-4 dark:border-emerald-800/60 dark:bg-emerald-950/20 sm:p-5">
          <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#087F73] dark:text-teal-400">
            {selectedDayInfo.longWeekday} · {selectedDayInfo.shortDate} · Recovery Day
          </p>
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Rest and let your hips, glutes, and knees adapt
          </p>
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            {KNOCK_KNEES_GUIDANCE.whyRecoveryMatters} Light walking or gentle stretching is fine if it feels comfortable.
          </p>
        </section>
      )}

      {/* 4. Concise User Guidance */}
      <details className="group overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" open>
        <summary className="flex min-h-[46px] cursor-pointer select-none items-center justify-between gap-2 px-4 py-3 text-xs font-bold text-slate-900 dark:text-slate-100">
          <span>How this routine works &amp; what to expect</span>
          <ChevronDown
            className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <div className="grid grid-cols-1 gap-3 border-t border-slate-100 px-4 pb-4 pt-3 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:text-slate-300 sm:grid-cols-2">
          <div>
            <p className="font-semibold text-slate-900 dark:text-slate-100">Why these exercises</p>
            <p className="mt-0.5">{KNOCK_KNEES_GUIDANCE.whyIncluded}</p>
          </div>
          <div>
            <p className="font-semibold text-slate-900 dark:text-slate-100">How to perform them</p>
            <p className="mt-0.5">{KNOCK_KNEES_GUIDANCE.howToPerform}</p>
          </div>
          <div>
            <p className="font-semibold text-slate-900 dark:text-slate-100">Why recovery days matter</p>
            <p className="mt-0.5">{KNOCK_KNEES_GUIDANCE.whyRecoveryMatters}</p>
          </div>
          <div>
            <p className="font-semibold text-slate-900 dark:text-slate-100">Progress takes consistency</p>
            <p className="mt-0.5">{KNOCK_KNEES_GUIDANCE.whyConsistencyMatters}</p>
          </div>
        </div>
      </details>

      <KnockKneesSafetyModal
        open={safetyOpen}
        mode="info"
        onClose={() => setSafetyOpen(false)}
      />
    </div>
  );
};
