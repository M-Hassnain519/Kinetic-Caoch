import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Moon,
  Target,
} from 'lucide-react';
import { classifyWorkoutStatus } from '../lib/workoutMetrics';
import type { PlanDay, TrainingPlan, WorkoutLog } from '../types/fitness';

interface ActivityCalendarProps {
  workouts: WorkoutLog[];
  plans: TrainingPlan[];
  accentHex?: string;
}

interface ScheduledEntry {
  planTitle: string;
  goalTitle: string;
  day: PlanDay;
  weekNumber: number;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function toLocalIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function workoutLocalIso(w: WorkoutLog): string {
  const dt = new Date(w.createdAt);
  if (Number.isNaN(dt.getTime())) return (w.createdAt || '').slice(0, 10);
  return toLocalIsoDate(dt);
}

function formatReadableDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export const ActivityCalendar: React.FC<ActivityCalendarProps> = ({
  workouts,
  plans,
}) => {
  const [todayIso, setTodayIso] = useState<string>(() => toLocalIsoDate(new Date()));
  const now = useMemo(() => {
    const [y, m, d] = todayIso.split('-').map(Number);
    return y && m && d ? new Date(y, m - 1, d) : new Date();
  }, [todayIso]);

  useEffect(() => {
    const syncToday = () => {
      const next = toLocalIsoDate(new Date());
      setTodayIso((prev) => (prev === next ? prev : next));
    };
    let timerId: number | undefined;
    const scheduleNextMidnight = () => {
      const current = new Date();
      const nextMidnight = new Date(
        current.getFullYear(),
        current.getMonth(),
        current.getDate() + 1,
        0,
        0,
        1,
      );
      const delayMs = Math.max(1000, nextMidnight.getTime() - current.getTime());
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

  const [viewYear, setViewYear] = useState<number>(now.getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(now.getMonth());
  const [selectedIso, setSelectedIso] = useState<string>(todayIso);

  // Map real logged workouts by local date
  const workoutsByDate = useMemo(() => {
    const map = new Map<string, WorkoutLog[]>();
    for (const w of workouts) {
      const iso = workoutLocalIso(w);
      if (!iso) continue;
      const list = map.get(iso);
      if (list) list.push(w);
      else map.set(iso, [w]);
    }
    return map;
  }, [workouts]);

  // Map scheduled uncompleted plan days strictly from active plans
  const scheduledByDate = useMemo(() => {
    const map = new Map<string, ScheduledEntry[]>();
    for (const p of plans) {
      if (p.status !== 'active') continue;
      for (const wk of p.weeks || []) {
        for (const d of wk.days || []) {
          if (d.completed || !d.scheduledDate) continue;
          const iso = d.scheduledDate.slice(0, 10);
          const entry: ScheduledEntry = {
            planTitle: p.planTitle,
            goalTitle: p.goalTitle,
            day: d,
            weekNumber: wk.weekNumber,
          };
          const list = map.get(iso);
          if (list) list.push(entry);
          else map.set(iso, [entry]);
        }
      }
    }
    return map;
  }, [plans]);

  const monthLabel = useMemo(
    () =>
      new Date(viewYear, viewMonth, 1).toLocaleDateString(undefined, {
        month: 'long',
        year: 'numeric',
      }),
    [viewYear, viewMonth],
  );

  // Build Monday-first grid cells
  const cells = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const mondayOffset = (firstOfMonth.getDay() + 6) % 7;

    const list: { iso: string; dayNum: number; inMonth: boolean }[] = [];
    for (let i = 0; i < mondayOffset; i++) {
      list.push({ iso: `pad-start-${i}`, dayNum: 0, inMonth: false });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      list.push({ iso, dayNum: d, inMonth: true });
    }
    return list;
  }, [viewYear, viewMonth]);

  const monthLoggedCount = useMemo(() => {
    const prefix = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-`;
    let count = 0;
    for (const [iso, list] of workoutsByDate.entries()) {
      if (iso.startsWith(prefix)) count += list.length;
    }
    return count;
  }, [workoutsByDate, viewYear, viewMonth]);

  const isViewingCurrentMonth =
    viewYear === now.getFullYear() && viewMonth === now.getMonth();

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const jumpToday = () => {
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
    setSelectedIso(todayIso);
  };

  const selectedWorkouts = workoutsByDate.get(selectedIso) || [];
  const selectedScheduled = scheduledByDate.get(selectedIso) || [];

  return (
    <section
      aria-labelledby="activity-calendar-heading"
      className="rounded-[22px] bg-white dark:bg-[#111C33] border border-[#101B3D]/10 dark:border-white/10 p-4 sm:p-5 space-y-4 shadow-[0_6px_20px_-10px_rgba(16,27,61,0.18)] dark:shadow-[0_8px_24px_-10px_rgba(0,0,0,0.5)]"
    >
      {/* Header & Month Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-[#087F73]/12 dark:bg-[#087F73]/25 text-[#087F73] dark:text-[#5EEAD4] flex items-center justify-center shrink-0">
            <CalendarDays className="w-4 h-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2
              id="activity-calendar-heading"
              className="font-display text-base sm:text-lg font-bold text-[#101B3D] dark:text-white leading-tight"
            >
              Activity Calendar
            </h2>
            <p className="text-[11px] sm:text-xs text-[#4A5A78] dark:text-slate-300 tabular-nums">
              {monthLabel} · {monthLoggedCount} logged
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {!isViewingCurrentMonth && (
            <button
              type="button"
              onClick={jumpToday}
              className="min-h-[34px] px-2.5 rounded-full bg-[#087F73]/12 dark:bg-[#087F73]/25 text-[#087F73] dark:text-[#5EEAD4] text-[11px] font-bold hover:bg-[#087F73]/20 transition-colors cursor-pointer"
            >
              Today
            </button>
          )}
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            aria-label="Previous month"
            className="w-9 h-9 rounded-full bg-[#F1F5F9] dark:bg-[#192845] text-[#101B3D] dark:text-white flex items-center justify-center hover:bg-[#E2E8F0] dark:hover:bg-[#233558] transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            aria-label="Next month"
            className="w-9 h-9 rounded-full bg-[#F1F5F9] dark:bg-[#192845] text-[#101B3D] dark:text-white flex items-center justify-center hover:bg-[#E2E8F0] dark:hover:bg-[#233558] transition-colors cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Weekday Labels + Calendar Grid */}
      <div className="space-y-1.5">
        <div className="grid grid-cols-7 gap-1 text-center">
          {WEEKDAYS.map((wd) => (
            <span
              key={wd}
              className="text-[10.5px] font-bold uppercase tracking-wide text-[#52627E] dark:text-slate-400 py-1"
            >
              {wd}
            </span>
          ))}
        </div>

        <div
          className="grid grid-cols-7 gap-1"
          role="grid"
          aria-label={`${monthLabel} workout activity calendar`}
        >
          {cells.map((cell) => {
            if (!cell.inMonth) {
              return <div key={cell.iso} className="aspect-square" aria-hidden="true" />;
            }
            const hasLog = workoutsByDate.has(cell.iso);
            const hasScheduled = scheduledByDate.has(cell.iso);
            const isToday = cell.iso === todayIso;
            const isSelected = cell.iso === selectedIso;
            const logsForDay = workoutsByDate.get(cell.iso) || [];
            const hasPain = logsForDay.some((w) => classifyWorkoutStatus(w) === 'modified');

            const statusLabel = hasLog
              ? hasPain
                ? 'modified workout logged'
                : `${logsForDay.length} workout${logsForDay.length === 1 ? '' : 's'} logged`
              : hasScheduled
                ? 'scheduled workout'
                : 'rest day';

            return (
              <button
                key={cell.iso}
                type="button"
                aria-label={`${formatReadableDate(cell.iso)}: ${statusLabel}`}
                aria-pressed={isSelected}
                onClick={() => setSelectedIso(cell.iso)}
                className={`relative h-11 sm:h-12 w-full rounded-xl flex flex-col items-center justify-center gap-0.5 text-xs sm:text-sm font-semibold tabular-nums transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-[#101B3D] text-white shadow-md ring-2 ring-[#087F73]'
                    : hasLog
                      ? hasPain
                        ? 'bg-amber-500/15 dark:bg-amber-500/25 text-amber-900 dark:text-amber-200 border border-amber-500/35'
                        : 'bg-[#087F73]/15 dark:bg-[#087F73]/30 text-[#065F56] dark:text-[#6EE7B7] border border-[#087F73]/30'
                      : hasScheduled
                        ? 'bg-[#3867F5]/10 dark:bg-[#3867F5]/20 text-[#2451DB] dark:text-[#93B4FF] border border-[#3867F5]/25'
                        : 'bg-[#F4F7FA]/80 dark:bg-[#16233D]/60 text-[#4A5A78] dark:text-slate-300 border border-transparent hover:border-[#101B3D]/15 dark:hover:border-white/15'
                } ${isToday && !isSelected ? 'ring-1 ring-[#FF795B]' : ''}`}
              >
                <span className="leading-none">{cell.dayNum}</span>
                <span className="h-1.5 flex items-center justify-center gap-0.5" aria-hidden="true">
                  {hasLog && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        isSelected
                          ? hasPain
                            ? 'bg-amber-300'
                            : 'bg-[#5EEAD4]'
                          : hasPain
                            ? 'bg-amber-600 dark:bg-amber-400'
                            : 'bg-[#087F73] dark:bg-[#5EEAD4]'
                      }`}
                    />
                  )}
                  {hasScheduled && !hasLog && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        isSelected ? 'bg-[#93B4FF]' : 'bg-[#3867F5] dark:bg-[#86A4FF]'
                      }`}
                    />
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Compact Legend */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-[#4A5A78] dark:text-slate-300">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[#087F73] dark:bg-[#5EEAD4]" aria-hidden="true" />
          Logged
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[#3867F5] dark:bg-[#86A4FF]" aria-hidden="true" />
          Scheduled
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full ring-1 ring-[#FF795B]" aria-hidden="true" />
          Today
        </span>
      </div>

      {/* Selected Date Real-Data Summary */}
      <div
        aria-live="polite"
        className="rounded-2xl bg-[#F4F7FA] dark:bg-[#16233D] border border-[#101B3D]/8 dark:border-white/10 p-3.5 space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="font-display text-xs sm:text-sm font-bold text-[#101B3D] dark:text-white">
            {formatReadableDate(selectedIso)}
          </p>
          <span className="text-[11px] font-semibold text-[#52627E] dark:text-slate-400">
            {selectedIso === todayIso ? 'Today' : selectedWorkouts.length > 0 ? 'Active day' : selectedScheduled.length > 0 ? 'Planned' : 'Rest'}
          </span>
        </div>

        {selectedWorkouts.length === 0 && selectedScheduled.length === 0 ? (
          <div className="flex items-center gap-2.5 text-xs text-[#52627E] dark:text-slate-400">
            <Moon className="w-4 h-4 shrink-0 text-[#52627E] dark:text-slate-400" aria-hidden="true" />
            <span>Rest day — no workout logged or scheduled for this date.</span>
          </div>
        ) : (
          <div className="space-y-2">
            {selectedWorkouts.map((w) => {
              const status = classifyWorkoutStatus(w);
              const mins = Math.max(1, Math.round((w.durationSeconds || 0) / 60));
              return (
                <div
                  key={w.id}
                  className="rounded-xl bg-white dark:bg-[#0E182D] border border-[#087F73]/25 px-3 py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex items-start gap-2.5">
                    <CheckCircle2
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        status === 'modified'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-[#087F73] dark:text-[#5EEAD4]'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-bold text-[#101B3D] dark:text-white truncate">
                        {w.dayTitle}
                      </p>
                      <p className="text-[11px] text-[#4A5A78] dark:text-slate-300 tabular-nums">
                        {status === 'completed'
                          ? 'Completed'
                          : status === 'partial'
                            ? 'Partial session'
                            : 'Modified (pain noted)'}
                        {' · '}W{w.weekNumber}
                        {w.feedback?.difficultyRpe ? ` · RPE ${w.feedback.difficultyRpe}` : ''}
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-mono font-bold text-[#087F73] dark:text-[#5EEAD4] tabular-nums shrink-0">
                    <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                    {mins}m
                  </span>
                </div>
              );
            })}

            {selectedScheduled.map((entry) => {
              const isPast = selectedIso < todayIso;
              return (
                <div
                  key={`${entry.planTitle}-${entry.day.id}`}
                  className="rounded-xl bg-white dark:bg-[#0E182D] border border-[#3867F5]/25 px-3 py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex items-start gap-2.5">
                    <Target
                      className="w-4 h-4 shrink-0 mt-0.5 text-[#3867F5] dark:text-[#86A4FF]"
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-bold text-[#101B3D] dark:text-white truncate">
                        {entry.day.title}
                      </p>
                      <p className="text-[11px] text-[#4A5A78] dark:text-slate-300 tabular-nums">
                        {entry.goalTitle} · W{entry.weekNumber} · {entry.day.exercises.length} exercises ·{' '}
                        {isPast ? 'Not logged' : 'Scheduled'}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-mono font-bold text-[#2451DB] dark:text-[#93B4FF] tabular-nums shrink-0">
                    ~{entry.day.estimatedMinutes}m
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
