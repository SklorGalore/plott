import type { ZoomLevel } from './types';

const MS_PER_DAY = 86_400_000;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const MONTH_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * Validate and convert YYYY-MM-DD into a UTC epoch day integer.
 * Returns null if invalid (including non-existent dates like 2026-02-30).
 */
export function parseIsoToEpochDay(iso: string): number | null {
  const match = ISO_DATE_RE.exec(iso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const utcMs = Date.UTC(year, month - 1, day);
  const check = new Date(utcMs);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return Math.floor(utcMs / MS_PER_DAY);
}

export function isValidIsoDate(iso: string): boolean {
  return parseIsoToEpochDay(iso) !== null;
}

export function epochDayToIso(epochDay: number): string {
  const d = new Date(epochDay * MS_PER_DAY);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function epochDayToParts(epochDay: number): {
  year: number;
  month: number; // 0..11
  day: number; // 1..31
  weekday: number; // 0=Sun..6=Sat
} {
  const d = new Date(epochDay * MS_PER_DAY);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth(),
    day: d.getUTCDate(),
    weekday: d.getUTCDay(),
  };
}

export function requireEpochDay(iso: string): number {
  const parsed = parseIsoToEpochDay(iso);
  if (parsed === null) {
    throw new Error(`Invalid ISO date: "${iso}"`);
  }
  return parsed;
}

export function addDays(iso: string, deltaDays: number): string {
  return epochDayToIso(requireEpochDay(iso) + Math.round(deltaDays));
}

export function diffDays(startIso: string, endIso: string): number {
  return requireEpochDay(endIso) - requireEpochDay(startIso);
}

export function inclusiveDurationDays(startIso: string, endIso: string): number {
  return Math.max(1, diffDays(startIso, endIso) + 1);
}

export function isWeekendEpochDay(epochDay: number): boolean {
  const { weekday } = epochDayToParts(epochDay);
  return weekday === 0 || weekday === 6;
}

export function isWeekendIso(iso: string): boolean {
  return isWeekendEpochDay(requireEpochDay(iso));
}

export function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function minIso(a: string, b: string): string {
  return requireEpochDay(a) <= requireEpochDay(b) ? a : b;
}

export function maxIso(a: string, b: string): string {
  return requireEpochDay(a) >= requireEpochDay(b) ? a : b;
}

export function formatShortDate(iso: string): string {
  const day = parseIsoToEpochDay(iso);
  if (day === null) return iso;
  const { month, day: d } = epochDayToParts(day);
  return `${MONTH_SHORT[month]} ${d}`;
}

export function formatMediumDate(iso: string): string {
  const day = parseIsoToEpochDay(iso);
  if (day === null) return iso;
  const { year, month, day: d } = epochDayToParts(day);
  return `${MONTH_SHORT[month]} ${d}, ${year}`;
}

export function formatDateRange(startIso: string, endIso: string): string {
  const dur = inclusiveDurationDays(startIso, endIso);
  if (startIso === endIso) {
    return `${formatShortDate(startIso)} · 1d`;
  }
  return `${formatShortDate(startIso)} – ${formatShortDate(endIso)} · ${dur}d`;
}

export function startOfWeekMonday(epochDay: number): number {
  const { weekday } = epochDayToParts(epochDay);
  // Sunday=0 -> -6, Monday=1 -> 0, Tuesday=2 -> -1, etc.
  const offset = weekday === 0 ? -6 : 1 - weekday;
  return epochDay + offset;
}

export function startOfMonth(year: number, month: number): number {
  return Math.floor(Date.UTC(year, month, 1) / MS_PER_DAY);
}

export function startOfNextMonth(year: number, month: number): number {
  return Math.floor(Date.UTC(year, month + 1, 1) / MS_PER_DAY);
}

export function startOfQuarter(year: number, quarterIndex: number): number {
  return Math.floor(Date.UTC(year, quarterIndex * 3, 1) / MS_PER_DAY);
}

export interface AxisTick {
  startDay: number;
  endDay: number; // exclusive
  label: string;
  subLabel?: string;
  isMajor?: boolean;
}

export interface TimelineTicks {
  topTicks: AxisTick[];
  bottomTicks: AxisTick[];
}

export function generateTimelineTicks(
  startDay: number,
  endDay: number, // exclusive
  zoom: ZoomLevel,
): TimelineTicks {
  const topTicks: AxisTick[] = [];
  const bottomTicks: AxisTick[] = [];

  if (endDay <= startDay) {
    return { topTicks, bottomTicks };
  }

  if (zoom === 'day') {
    // Top: Month + Year; Bottom: Day number + weekday initial
    let cursor = startDay;
    while (cursor < endDay) {
      const { year, month } = epochDayToParts(cursor);
      const nextMonth = Math.min(endDay, startOfNextMonth(year, month));
      topTicks.push({
        startDay: cursor,
        endDay: nextMonth,
        label: `${MONTH_LONG[month]} ${year}`,
      });
      cursor = nextMonth;
    }

    for (let d = startDay; d < endDay; d++) {
      const { day, weekday } = epochDayToParts(d);
      bottomTicks.push({
        startDay: d,
        endDay: d + 1,
        label: String(day),
        subLabel: WEEKDAY_SHORT[weekday]?.[0],
        isMajor: weekday === 1,
      });
    }
    return { topTicks, bottomTicks };
  }

  if (zoom === 'week') {
    // Top: Month + Year; Bottom: Weeks starting Monday
    let cursor = startDay;
    while (cursor < endDay) {
      const { year, month } = epochDayToParts(cursor);
      const nextMonth = Math.min(endDay, startOfNextMonth(year, month));
      topTicks.push({
        startDay: cursor,
        endDay: nextMonth,
        label: `${MONTH_LONG[month]} ${year}`,
      });
      cursor = nextMonth;
    }

    let weekCursor = startOfWeekMonday(startDay);
    while (weekCursor < endDay) {
      const weekEnd = weekCursor + 7;
      const clampedStart = Math.max(startDay, weekCursor);
      const clampedEnd = Math.min(endDay, weekEnd);
      const { month, day } = epochDayToParts(weekCursor);
      bottomTicks.push({
        startDay: clampedStart,
        endDay: clampedEnd,
        label: `${MONTH_SHORT[month]} ${day}`,
        isMajor: true,
      });
      weekCursor = weekEnd;
    }
    return { topTicks, bottomTicks };
  }

  if (zoom === 'month') {
    // Top: Year; Bottom: Month short name
    let yearCursor = startDay;
    while (yearCursor < endDay) {
      const { year } = epochDayToParts(yearCursor);
      const nextYear = Math.min(endDay, Math.floor(Date.UTC(year + 1, 0, 1) / MS_PER_DAY));
      topTicks.push({
        startDay: yearCursor,
        endDay: nextYear,
        label: String(year),
      });
      yearCursor = nextYear;
    }

    let monthCursor = startDay;
    while (monthCursor < endDay) {
      const { year, month } = epochDayToParts(monthCursor);
      const nextMonth = Math.min(endDay, startOfNextMonth(year, month));
      bottomTicks.push({
        startDay: monthCursor,
        endDay: nextMonth,
        label: MONTH_SHORT[month],
        isMajor: true,
      });
      monthCursor = nextMonth;
    }
    return { topTicks, bottomTicks };
  }

  // zoom === 'quarter'
  let yearCursor = startDay;
  while (yearCursor < endDay) {
    const { year } = epochDayToParts(yearCursor);
    const nextYear = Math.min(endDay, Math.floor(Date.UTC(year + 1, 0, 1) / MS_PER_DAY));
    topTicks.push({
      startDay: yearCursor,
      endDay: nextYear,
      label: String(year),
    });
    yearCursor = nextYear;
  }

  let qCursor = startDay;
  while (qCursor < endDay) {
    const { year, month } = epochDayToParts(qCursor);
    const qIdx = Math.floor(month / 3);
    const nextQ = Math.min(endDay, startOfQuarter(year, qIdx + 1));
    bottomTicks.push({
      startDay: qCursor,
      endDay: nextQ,
      label: `Q${qIdx + 1}`,
      isMajor: true,
    });
    qCursor = nextQ;
  }
  return { topTicks, bottomTicks };
}
