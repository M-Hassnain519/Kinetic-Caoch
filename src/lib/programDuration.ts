import type { PlanDay, PlanDurationMonths, TrainingPlan } from '../types/fitness';

/** Canonical exact calendar lengths for new programmes */
export function getTargetDaysForDuration(durationMonths: PlanDurationMonths): 30 | 60 | 90 {
  if (durationMonths === 3) return 90;
  if (durationMonths === 2) return 60;
  return 30;
}

/**
 * Number of stored PlanWeek buckets kept <= 12 to satisfy Firestore rules strictly:
 * - 1 month (30 days): 5 weeks (W1–W4 = D1–28, W5 = D29–30)
 * - 2 months (60 days): 9 weeks (W1–W8 = D1–56, W9 = D57–60)
 * - 3 months (90 days): 12 weeks (W1–W11 = D1–77, W12 = D78–90 closing block)
 */
export function getStorageWeekCountForDuration(durationMonths: PlanDurationMonths): 5 | 9 | 12 {
  if (durationMonths === 3) return 12;
  if (durationMonths === 2) return 9;
  return 5;
}

/**
 * Calendar day range [startDay, endDay] (1-indexed inclusive) for each stored week bucket.
 */
export function getWeekDaySpan(
  durationMonths: PlanDurationMonths,
  weekNumber: number,
): { startDay: number; endDay: number } {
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

/** Well-spaced training day offsets within a 7-day block (1 = day 1 of week .. 7 = day 7) */
export const WEEKDAY_SLOTS: Record<number, number[]> = {
  2: [1, 4],
  3: [1, 3, 5],
  4: [1, 2, 4, 5],
  5: [1, 2, 3, 5, 6],
};

/**
 * Distribute training/recovery sessions cleanly across a partial or extended closing block
 * so the calendar covers every day up to Day 30 / Day 60 / Day 90 without exceeding it.
 */
export function getProgramDaysForWeekBucket(
  durationMonths: PlanDurationMonths,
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

  // 1M closing partial week (D29–D30): 1 light wrap-up/review session on D29 (rest on D30)
  if (spanLength === 2) {
    return [startDay];
  }

  // 2M closing partial week (D57–D60): 2 sessions (D57 and D59, rest on D58 & D60)
  if (spanLength === 4) {
    return clampedPerWeek >= 3 ? [startDay, startDay + 2] : [startDay];
  }

  // 3M closing block (D78–D90, 13 days): full week pattern in D78–D84 + taper sessions in D85–D89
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

  // Generic safe fallback proportional spacing
  const count = Math.max(1, Math.min(spanLength, Math.round((spanLength / 7) * clampedPerWeek)));
  const step = Math.max(1, Math.floor(spanLength / count));
  const days: number[] = [];
  for (let i = 0; i < count; i++) {
    const candidate = startDay + i * step;
    if (candidate <= endDay) days.push(candidate);
  }
  return days;
}

export function addDaysIso(baseIso: string, offsetDays: number): string {
  const parts = baseIso.slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return '';
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + offsetDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate(),
  ).padStart(2, '0')}`;
}

export function diffIsoDays(startIso: string, targetIso: string): number {
  const sp = startIso.slice(0, 10).split('-').map(Number);
  const tp = targetIso.slice(0, 10).split('-').map(Number);
  if (sp.length !== 3 || tp.length !== 3 || sp.some(Number.isNaN) || tp.some(Number.isNaN)) {
    return 0;
  }
  const sUtc = Date.UTC(sp[0], sp[1] - 1, sp[2]);
  const tUtc = Date.UTC(tp[0], tp[1] - 1, tp[2]);
  return Math.floor((tUtc - sUtc) / 86_400_000);
}

/**
 * Determine whether a saved TrainingPlan uses the legacy 4-weeks-per-month (28/56/84-day) format.
 * Legacy plans are preserved untouched and displayed using their actual duration.
 */
export function isLegacyPlan(plan: TrainingPlan): boolean {
  const hasExplicitProgramDay = plan.weeks.some((w) =>
    w.days.some((d) => typeof d.programDay === 'number' && Number.isFinite(d.programDay)),
  );
  if (hasExplicitProgramDay) return false;

  const expectedExactWeeks = getStorageWeekCountForDuration(plan.durationMonths);
  // 3M legacy has 12 weeks with max day <= 84; 1M legacy has 4 weeks; 2M legacy has 8 weeks.
  if (plan.durationMonths === 1 && plan.weeks.length <= 4) return true;
  if (plan.durationMonths === 2 && plan.weeks.length <= 8) return true;
  if (plan.durationMonths === 3) {
    const startIso =
      plan.startDate?.slice(0, 10) ||
      plan.weeks[0]?.days[0]?.scheduledDate?.slice(0, 10) ||
      plan.createdAt.slice(0, 10);
    const lastWeek = plan.weeks[plan.weeks.length - 1];
    const lastDate = lastWeek?.days[lastWeek.days.length - 1]?.scheduledDate?.slice(0, 10);
    if (startIso && lastDate) {
      const spanDays = diffIsoDays(startIso, lastDate) + 1;
      if (spanDays >= 85) return false;
    }
    return true;
  }
  return plan.weeks.length < expectedExactWeeks;
}

/** Actual total calendar days in a plan (30/60/90 for new plans; 28/56/84 for legacy plans). */
export function getPlanTotalDays(plan: TrainingPlan): number {
  if (isLegacyPlan(plan)) {
    return Math.max(1, plan.weeks.length) * 7;
  }
  let maxProgramDay = 0;
  for (const w of plan.weeks) {
    for (const d of w.days) {
      if (typeof d.programDay === 'number' && d.programDay > maxProgramDay) {
        maxProgramDay = d.programDay;
      }
    }
  }
  const canonical = getTargetDaysForDuration(plan.durationMonths);
  return Math.max(canonical, maxProgramDay);
}

/** Resolve exact sequential programme day (1..30/60/90 or legacy 1..28/56/84) for any PlanDay. */
export function getProgramDayForSession(
  weekNumber: number,
  day: Pick<PlanDay, 'programDay' | 'weekDay' | 'dayNumber'>,
): number {
  if (typeof day.programDay === 'number' && day.programDay >= 1) {
    return day.programDay;
  }
  const wd =
    typeof day.weekDay === 'number' && day.weekDay >= 1 && day.weekDay <= 7
      ? day.weekDay
      : Math.min(7, Math.max(1, day.dayNumber || 1));
  return (weekNumber - 1) * 7 + wd;
}

export function getMonthIndexForProgramDay(programDay: number): 1 | 2 | 3 {
  if (programDay > 60) return 3;
  if (programDay > 30) return 2;
  return 1;
}

export function getPlanDurationLabel(plan: TrainingPlan): string {
  const monthsText = `${plan.durationMonths} ${plan.durationMonths === 1 ? 'Month' : 'Months'}`;
  const totalDays = getPlanTotalDays(plan);
  return `${monthsText} (${totalDays} days)`;
}

export function getPlanDurationShortLabel(plan: TrainingPlan): string {
  const totalDays = getPlanTotalDays(plan);
  return `${plan.durationMonths}M · ${totalDays}d`;
}
