import type { ZoomLevel } from './types';

const MS_PER_DAY = 86_400_000;

const DAYS_IN_MONTH = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Exact proleptic Gregorian YYYY-MM-DD -> UTC epoch day integer (Howard Hinnant algorithm).
 * Zero allocations, exact for all years including pre-1970 dates.
 */
function daysFromCivil(year: number, month: number, day: number): number {
  const yr = month <= 2 ? year - 1 : year;
  const era = Math.floor(yr / 400);
  const yoe = yr - era * 400;
  const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

function isDigit(code: number): boolean {
  return code >= 48 && code <= 57;
}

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
  const s = iso.trim();
  if (s.length !== 10 || s.charCodeAt(4) !== 45 || s.charCodeAt(7) !== 45) {
    return null;
  }
  const c0 = s.charCodeAt(0);
  const c1 = s.charCodeAt(1);
  const c2 = s.charCodeAt(2);
  const c3 = s.charCodeAt(3);
  const c5 = s.charCodeAt(5);
  const c6 = s.charCodeAt(6);
  const c8 = s.charCodeAt(8);
  const c9 = s.charCodeAt(9);
  if (
    !isDigit(c0) ||
    !isDigit(c1) ||
    !isDigit(c2) ||
    !isDigit(c3) ||
    !isDigit(c5) ||
    !isDigit(c6) ||
    !isDigit(c8) ||
    !isDigit(c9)
  ) {
    return null;
  }

  const year = (c0 - 48) * 1000 + (c1 - 48) * 100 + (c2 - 48) * 10 + (c3 - 48);
  const month = (c5 - 48) * 10 + (c6 - 48);
  const day = (c8 - 48) * 10 + (c9 - 48);
  if (month < 1 || month > 12 || day < 1) return null;

  const maxDay = month === 2 && isLeapYear(year) ? 29 : DAYS_IN_MONTH[month];
  if (day > maxDay) return null;

  return daysFromCivil(year, month, day);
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
  // 1970-01-01 (epochDay 0) was a Thursday (4); Sunday=0, Saturday=6
  const weekday = (((epochDay + 4) % 7) + 7) % 7;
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
  if (
    a.length === 10 &&
    b.length === 10 &&
    a.charCodeAt(4) === 45 &&
    a.charCodeAt(7) === 45 &&
    b.charCodeAt(4) === 45 &&
    b.charCodeAt(7) === 45
  ) {
    return a <= b ? a : b;
  }
  return requireEpochDay(a) <= requireEpochDay(b) ? a : b;
}

export function maxIso(a: string, b: string): string {
  if (
    a.length === 10 &&
    b.length === 10 &&
    a.charCodeAt(4) === 45 &&
    a.charCodeAt(7) === 45 &&
    b.charCodeAt(4) === 45 &&
    b.charCodeAt(7) === 45
  ) {
    return a >= b ? a : b;
  }
  return requireEpochDay(a) >= requireEpochDay(b) ? a : b;
}

export function formatShortDate(iso: string): string {
  const day = parseIsoToEpochDay(iso);
  if (day === null) return iso;
  const { month, day: d } = epochDayToParts(day);
  return `${MONTH_SHORT[month]} ${d}`;
}

export function formatShortDateWithYear(iso: string): string {
  const day = parseIsoToEpochDay(iso);
  if (day === null) return iso;
  const { year, month } = epochDayToParts(day);
  return `${MONTH_SHORT[month]} '${String(year).slice(-2)}`;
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

export function startOfYear(year: number): number {
  return daysFromCivil(year, 1, 1);
}

export function pickZoomForDateSpan(spanDays: number): ZoomLevel {
  if (spanDays <= 180) return 'week';
  if (spanDays <= 730) return 'month';
  if (spanDays <= 2555) return 'quarter';
  if (spanDays <= 9125) return 'year';
  return 'decade';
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

  if (zoom === 'quarter') {
    let yearCursor = startDay;
    while (yearCursor < endDay) {
      const { year } = epochDayToParts(yearCursor);
      const nextYear = Math.min(endDay, startOfYear(year + 1));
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

  if (zoom === 'year') {
    // Top: Decades (e.g. "2020s"); Bottom: Individual years ("2020", "2021", ...)
    let decCursor = startDay;
    while (decCursor < endDay) {
      const { year } = epochDayToParts(decCursor);
      const decadeStartYear = Math.floor(year / 10) * 10;
      const nextDecade = Math.min(endDay, startOfYear(decadeStartYear + 10));
      topTicks.push({
        startDay: decCursor,
        endDay: nextDecade,
        label: `${decadeStartYear}s`,
      });
      decCursor = nextDecade;
    }

    let yearCursor = startDay;
    while (yearCursor < endDay) {
      const { year } = epochDayToParts(yearCursor);
      const nextYear = Math.min(endDay, startOfYear(year + 1));
      bottomTicks.push({
        startDay: yearCursor,
        endDay: nextYear,
        label: String(year),
        isMajor: year % 5 === 0,
      });
      yearCursor = nextYear;
    }
    return { topTicks, bottomTicks };
  }

  // zoom === 'decade': Top: Decades ("1990s", "2000s", ...); Bottom: 5-year spans ("1995", "2000", ...)
  let decCursor = startDay;
  while (decCursor < endDay) {
    const { year } = epochDayToParts(decCursor);
    const decadeStartYear = Math.floor(year / 10) * 10;
    const nextDecade = Math.min(endDay, startOfYear(decadeStartYear + 10));
    topTicks.push({
      startDay: decCursor,
      endDay: nextDecade,
      label: `${decadeStartYear}s`,
    });
    decCursor = nextDecade;
  }

  let spanCursor = startDay;
  while (spanCursor < endDay) {
    const { year } = epochDayToParts(spanCursor);
    const nextBlockYear = Math.floor(year / 5) * 5 + 5;
    const nextBlock = Math.min(endDay, startOfYear(nextBlockYear));
    bottomTicks.push({
      startDay: spanCursor,
      endDay: nextBlock,
      label: String(year),
      isMajor: year % 10 === 0,
    });
    spanCursor = nextBlock;
  }
  return { topTicks, bottomTicks };
}
