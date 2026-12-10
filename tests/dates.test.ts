import { describe, expect, it } from 'vitest';
import {
  addDays,
  diffDays,
  epochDayToIso,
  formatDateRange,
  generateTimelineTicks,
  inclusiveDurationDays,
  isValidIsoDate,
  isWeekendIso,
  parseIsoToEpochDay,
} from '@/core/dates';

describe('dates', () => {
  it('validates ISO dates strictly including leap years', () => {
    expect(isValidIsoDate('2024-02-29')).toBe(true);
    expect(isValidIsoDate('2026-02-29')).toBe(false);
    expect(isValidIsoDate('2026-04-31')).toBe(false);
    expect(isValidIsoDate('2026-13-01')).toBe(false);
    expect(isValidIsoDate('not-a-date')).toBe(false);
  });

  it('performs timezone-safe UTC day arithmetic across month and DST boundaries', () => {
    // 2026-03-08 is US DST spring-forward day
    expect(addDays('2026-03-07', 1)).toBe('2026-03-08');
    expect(addDays('2026-03-07', 2)).toBe('2026-03-09');
    expect(diffDays('2026-03-07', '2026-03-10')).toBe(3);
    expect(inclusiveDurationDays('2026-04-06', '2026-04-06')).toBe(1);
    expect(inclusiveDurationDays('2026-04-06', '2026-04-12')).toBe(7);

    const epoch = parseIsoToEpochDay('2026-12-31')!;
    expect(epochDayToIso(epoch + 1)).toBe('2027-01-01');
  });

  it('detects weekends accurately', () => {
    // 2026-04-04 is Saturday, 2026-04-05 is Sunday, 2026-04-06 is Monday
    expect(isWeekendIso('2026-04-04')).toBe(true);
    expect(isWeekendIso('2026-04-05')).toBe(true);
    expect(isWeekendIso('2026-04-06')).toBe(false);
  });

  it('formats human-friendly date ranges', () => {
    expect(formatDateRange('2026-04-06', '2026-04-17')).toBe('Apr 6 – Apr 17 · 12d');
    expect(formatDateRange('2026-04-06', '2026-04-06')).toBe('Apr 6 · 1d');
  });

  it('generates contiguous ticks for day, week, month, and quarter zoom levels', () => {
    const start = parseIsoToEpochDay('2026-01-01')!;
    const end = parseIsoToEpochDay('2026-07-01')!;

    for (const zoom of ['day', 'week', 'month', 'quarter'] as const) {
      const { topTicks, bottomTicks } = generateTimelineTicks(start, end, zoom);
      expect(topTicks.length).toBeGreaterThan(0);
      expect(bottomTicks.length).toBeGreaterThan(0);
      expect(topTicks[0].startDay).toBe(start);
      expect(topTicks[topTicks.length - 1].endDay).toBe(end);
      expect(bottomTicks[0].startDay).toBe(start);
      expect(bottomTicks[bottomTicks.length - 1].endDay).toBe(end);
    }
  });
});
