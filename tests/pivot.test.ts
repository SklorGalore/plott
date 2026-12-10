import { describe, expect, it } from 'vitest';
import { epochDayToIso, parseIsoToEpochDay } from '@/core/dates';
import {
  buildPivotTargetFromTick,
  computePeriodPivot,
  formatPivotTarget,
  PIVOT_BY_GROUP,
  PIVOT_BY_NONE,
  PIVOT_BY_TYPE,
  stepPivotTarget,
} from '@/core/pivot';
import { DEFAULT_SETTINGS, type GanttProject } from '@/core/types';

function makePivotFixture(): GanttProject {
  return {
    title: 'Q4 Outage Schedule',
    settings: { ...DEFAULT_SETTINGS, colorByField: 'Status' },
    items: [
      {
        id: 'g-north',
        type: 'group',
        name: 'North Corridor',
        color: 'indigo',
        children: [
          {
            id: 't-contained',
            type: 'task',
            name: 'Line 5001 Inspection',
            start: '2026-12-05',
            end: '2026-12-10',
            meta: { Status: 'Approved' },
          },
          {
            id: 't-starts',
            type: 'task',
            name: 'Transformer Overhaul',
            start: '2026-12-20',
            end: '2027-01-05',
            meta: { Status: 'Forced' },
          },
        ],
      },
      {
        id: 'g-south',
        type: 'group',
        name: 'South Loop',
        color: 'teal',
        children: [
          {
            id: 't-ends',
            type: 'task',
            name: 'Cable Splice Repair',
            start: '2026-11-25',
            end: '2026-12-06',
            meta: { Status: 'Approved' },
          },
          {
            id: 't-spans',
            type: 'task',
            name: 'Multi-Month Uprate',
            start: '2026-11-01',
            end: '2027-02-15',
            meta: { Status: 'Pending' },
          },
          {
            id: 'm-dec',
            type: 'milestone',
            name: 'Winter Readiness Gate',
            date: '2026-12-06',
            meta: { Status: 'Forced' },
          },
          {
            id: 't-outside',
            type: 'task',
            name: 'Spring Cleaning',
            start: '2027-03-01',
            end: '2027-03-10',
            meta: { Status: 'Approved' },
          },
        ],
      },
    ],
  };
}

describe('period pivot logic', () => {
  it('builds pivot targets from top and bottom axis ticks across zoom levels', () => {
    const dec1 = parseIsoToEpochDay('2026-12-01')!;
    const jan1 = parseIsoToEpochDay('2027-01-01')!;

    const monthFromTop = buildPivotTargetFromTick(
      { startDay: dec1, endDay: jan1, label: 'December 2026' },
      'top',
      'week',
    );
    expect(monthFromTop.granularity).toBe('month');
    expect(monthFromTop.title).toBe('December 2026');
    expect(monthFromTop.dateRangeLabel).toBe('2026-12-01 → 2026-12-31 · 31d');

    const dayFromBot = buildPivotTargetFromTick(
      { startDay: dec1, endDay: dec1 + 1, label: '1', subLabel: 'T' },
      'bottom',
      'day',
    );
    expect(dayFromBot.granularity).toBe('day');
    expect(dayFromBot.title).toBe('Dec 1, 2026');

    const q4Start = parseIsoToEpochDay('2026-10-01')!;
    const q4FromBot = buildPivotTargetFromTick(
      { startDay: q4Start, endDay: jan1, label: 'Q4' },
      'bottom',
      'quarter',
    );
    expect(q4FromBot.granularity).toBe('quarter');
    expect(q4FromBot.title).toBe('Q4 2026');
  });

  it('steps pivot targets cleanly across month, quarter, and year rollovers', () => {
    const dec = formatPivotTarget(
      parseIsoToEpochDay('2026-12-01')!,
      parseIsoToEpochDay('2027-01-01')!,
      'month',
    );
    const jan = stepPivotTarget(dec, 1);
    expect(jan.title).toBe('January 2027');
    expect(epochDayToIso(jan.startDay)).toBe('2027-01-01');
    expect(epochDayToIso(jan.endDay - 1)).toBe('2027-01-31');

    const backToDec = stepPivotTarget(jan, -1);
    expect(backToDec.title).toBe('December 2026');

    const q4 = formatPivotTarget(
      parseIsoToEpochDay('2026-10-01')!,
      parseIsoToEpochDay('2027-01-01')!,
      'quarter',
    );
    const q1 = stepPivotTarget(q4, 1);
    expect(q1.title).toBe('Q1 2027');
    expect(stepPivotTarget(q1, -1).title).toBe('Q4 2026');
  });

  it('computes accurate period items, overlap days, relations, peak overlap, and metadata pivoting', () => {
    const project = makePivotFixture();
    const decTarget = formatPivotTarget(
      parseIsoToEpochDay('2026-12-01')!,
      parseIsoToEpochDay('2027-01-01')!,
      'month',
    );

    const byStatus = computePeriodPivot(project, decTarget, {
      groupBy: 'Status',
      includeMilestones: true,
    });

    // t-outside (Mar 2027) is excluded -> 5 items occur in Dec 2026
    expect(byStatus.totalItems).toBe(5);
    expect(byStatus.taskCount).toBe(4);
    expect(byStatus.milestoneCount).toBe(1);
    // On Dec 6: t-contained, t-ends, t-spans, m-dec -> 4 simultaneous!
    expect(byStatus.peakConcurrent).toBe(4);
    expect(byStatus.peakDateIso).toBe('2026-12-06');
    // Flow: contained (t-contained, m-dec -> both start & end), starts (t-starts), ends (t-ends), spans (t-spans)
    expect(byStatus.startingCount).toBe(3);
    expect(byStatus.endingCount).toBe(3);
    expect(byStatus.spanningCount).toBe(1);

    const statusCounts = Object.fromEntries(byStatus.groups.map((g) => [g.label, g.count]));
    expect(statusCounts).toEqual({ Approved: 2, Forced: 2, Pending: 1 });

    // Verify overlap days in December for t-ends (Dec 1..6 = 6d) and t-spans (31d)
    const allEntries = byStatus.groups.flatMap((g) => g.items);
    const endsEntry = allEntries.find((e) => e.event.id === 't-ends')!;
    expect(endsEntry.relation).toBe('ends');
    expect(endsEntry.overlapDays).toBe(6);
    const spansEntry = allEntries.find((e) => e.event.id === 't-spans')!;
    expect(spansEntry.relation).toBe('spans');
    expect(spansEntry.overlapDays).toBe(31);

    // Pivot by Group, Type, Flat, and excluding milestones
    const byGroup = computePeriodPivot(project, decTarget, {
      groupBy: PIVOT_BY_GROUP,
      includeMilestones: false,
    });
    expect(byGroup.totalItems).toBe(4);
    expect(byGroup.groups.map((g) => g.label)).toEqual(['North Corridor', 'South Loop']);

    const byType = computePeriodPivot(project, decTarget, { groupBy: PIVOT_BY_TYPE });
    expect(byType.groups.map((g) => `${g.label}:${g.count}`)).toEqual(['Tasks:4', 'Milestones:1']);

    const flatFiltered = computePeriodPivot(project, decTarget, {
      groupBy: PIVOT_BY_NONE,
      query: 'Transformer',
    });
    expect(flatFiltered.totalItems).toBe(1);
    expect(flatFiltered.groups[0].items[0].event.id).toBe('t-starts');
  });
});
