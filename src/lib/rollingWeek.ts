/**
 * Universal local-timezone rolling 7-day calendar utilities.
 *
 * Always starts from the user's actual device-local "today" and preserves each
 * date's real weekday identity (Mon=1 .. Sun=7) across month/year boundaries
 * without UTC shifting.
 */

export interface RollingWeekDay {
  /** Local date string YYYY-MM-DD */
  iso: string;
  /** Real Monday-based weekday index (Mon=1 .. Sun=7) */
  weekDay: number;
  /** Short weekday label, e.g. "Sat" */
  shortWeekday: string;
  /** Full weekday label, e.g. "Saturday" */
  longWeekday: string;
  /** Day-of-month number, e.g. 2 */
  dateNum: number;
  /** Short month + day label, e.g. "Jan 2" */
  shortDate: string;
  /** True only for index 0 (device-local today) */
  isToday: boolean;
}

/** Format a local Date into YYYY-MM-DD without UTC conversion. */
export function toLocalIsoDate(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Return the device-local today as YYYY-MM-DD. */
export function getLocalTodayIso(now: Date = new Date()): string {
  return toLocalIsoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate()));
}

/** Parse a YYYY-MM-DD string (or ISO timestamp) into a local midnight Date. */
export function parseLocalDate(iso: string): Date | null {
  if (!iso) return null;
  const trimmed = iso.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (match) {
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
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

/**
 * Convert a JS Date weekday (Sun=0 .. Sat=6) to Monday-based (Mon=1 .. Sun=7).
 */
export function toIsoWeekDay(dt: Date): number {
  const jsDay = dt.getDay();
  return jsDay === 0 ? 7 : jsDay;
}

/**
 * Generate exactly 7 consecutive local calendar days starting at `startDate`
 * (defaults to device-local today). Handles month, year, and leap-year
 * boundaries cleanly using local Date arithmetic.
 */
export function getRollingSevenDays(startDate: Date | string = new Date()): RollingWeekDay[] {
  const base =
    typeof startDate === 'string'
      ? parseLocalDate(startDate) || new Date()
      : new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());

  const localStart = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  const days: RollingWeekDay[] = [];

  for (let i = 0; i < 7; i += 1) {
    const dt = new Date(localStart.getFullYear(), localStart.getMonth(), localStart.getDate() + i);
    days.push({
      iso: toLocalIsoDate(dt),
      weekDay: toIsoWeekDay(dt),
      shortWeekday: dt.toLocaleDateString('en-US', { weekday: 'short' }),
      longWeekday: dt.toLocaleDateString('en-US', { weekday: 'long' }),
      dateNum: dt.getDate(),
      shortDate: dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      isToday: i === 0,
    });
  }

  return days;
}

/**
 * Return the Monday–Sunday local ISO date bounds containing `iso`.
 * Used to scope repeatable weekly routine completions to each date's own week
 * so a completed session from one week does not mark the same weekday next week as done.
 */
export function getIsoWeekBounds(iso: string): { startIso: string; endIso: string } {
  const dt = parseLocalDate(iso);
  if (!dt) return { startIso: iso, endIso: iso };
  const mondayOffset = 1 - toIsoWeekDay(dt);
  const monday = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + mondayOffset);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  return {
    startIso: toLocalIsoDate(monday),
    endIso: toLocalIsoDate(sunday),
  };
}
