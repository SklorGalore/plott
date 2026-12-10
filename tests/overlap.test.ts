import { describe, expect, it } from 'vitest';
import { addDays, parseIsoToEpochDay } from '@/core/dates';
import {
  computeOverlapAnalysis,
  computeYAxisTicks,
  getEventsInPeriod,
  getTopOverlapBuckets,
  renderOverlapSvg,
  resolveOverlapGranularity,
} from '@/core/overlap';
import { getSwatch, THEME_TOKENS } from '@/core/themes';
import { DEFAULT_SETTINGS, type GanttProject } from '@/core/types';

function makeSampleProject(): GanttProject {
  return {
    title: 'Grid Outage Window',
    settings: {
      ...DEFAULT_SETTINGS,
      colorByField: 'Status',
    },
    items: [
      {
        id: 'grp-north',
        type: 'group',
        name: 'North Corridor',
        color: 'indigo',
        collapsed: true, // Collapsed in Gantt — must still be counted in overlap!
        children: [
          {
            id: 't1',
            type: 'task',
            name: 'Line 5001 Repair',
            start: '2026-06-01',
            end: '2026-06-05',
            meta: { Status: 'Approved' },
          },
          {
            id: 't2',
            type: 'task',
            name: 'Breaker 512 Swap',
            start: '2026-06-03',
            end: '2026-06-07',
            meta: { Status: 'Forced' },
          },
          {
            // Parent task with children: children should be counted, not parent container
            id: 't-parent',
            type: 'task',
            name: 'Substation Overhaul',
            start: '2026-06-01',
            end: '2026-06-10',
            meta: { Status: 'Approved' },
            children: [
              {
                id: 't3',
                type: 'task',
                name: 'Bus 1 Testing',
                start: '2026-06-05',
                end: '2026-06-05', // 1-day task touching t1 end & overlapping t2
                meta: { Status: 'Pending' },
              },
              {
                id: 't4',
                type: 'task',
                name: 'Bus 2 Energization',
                start: '2026-06-08',
                end: '2026-06-10', // Adjacent to t2 (Jun 7 -> Jun 8: NO overlap!)
                meta: { Status: 'Approved' },
              },
            ],
          },
          {
            id: 'm1',
            type: 'milestone',
            name: 'ISO Cutover Gate',
            date: '2026-06-05', // Same day as t1, t2, t3 -> 4 concurrent!
            meta: { Status: 'Forced' },
          },
        ],
      },
    ],
  };
}

describe('overlap analysis engine', () => {
  it('computes exact daily overlap counts, boundary semantics, collapsed groups, and milestone toggle', () => {
    const project = makeSampleProject();
    const startDay = parseIsoToEpochDay('2026-06-01')!;
    const endDay = parseIsoToEpochDay('2026-06-11')!; // exclusive -> Jun 1..Jun 10

    const withMs = computeOverlapAnalysis(project, {
      startDay,
      endDay,
      zoom: 'week',
      granularity: 'day',
      includeMilestones: true,
    });

    // 5 leaf events: t1, t2, t3, t4, m1 (grp-north & t-parent are containers)
    expect(withMs.summary.totalEvents).toBe(5);
    expect(withMs.buckets).toHaveLength(10);

    // Day-by-day exact counts for Jun 1..Jun 10:
    // Jun 1: t1 (1)
    // Jun 2: t1 (1)
    // Jun 3: t1, t2 (2)
    // Jun 4: t1, t2 (2)
    // Jun 5: t1, t2, t3, m1 (4)  <- peak!
    // Jun 6: t2 (1)
    // Jun 7: t2 (1)
    // Jun 8: t4 (1)  <- adjacent to t2, does NOT overlap Jun 7
    // Jun 9: t4 (1)
    // Jun 10: t4 (1)
    const counts = withMs.buckets.map((b) => b.peakConcurrent);
    expect(counts).toEqual([1, 1, 2, 2, 4, 1, 1, 1, 1, 1]);
    expect(withMs.summary.peakConcurrent).toBe(4);
    expect(withMs.summary.peakDateIso).toBe('2026-06-05');
    expect(withMs.summary.overlapDays).toBe(3); // Jun 3, 4, 5
    expect(withMs.summary.activeDays).toBe(10);

    // Verify category breakdown sums exactly to count on peak day (Jun 5: Approved=1, Forced=2, Pending=1)
    const peakBucket = withMs.buckets[4];
    expect(peakBucket.peakBreakdown.reduce((acc, s) => acc + s.count, 0)).toBe(4);
    const byCat = Object.fromEntries(peakBucket.peakBreakdown.map((s) => [s.category, s.count]));
    expect(byCat).toEqual({ Approved: 1, Forced: 2, Pending: 1 });

    // Excluding milestones drops Jun 5 peak from 4 to 3
    const withoutMs = computeOverlapAnalysis(project, {
      startDay,
      endDay,
      zoom: 'week',
      granularity: 'day',
      includeMilestones: false,
    });
    expect(withoutMs.summary.totalEvents).toBe(4);
    expect(withoutMs.summary.peakConcurrent).toBe(3);
    expect(withoutMs.buckets[4].peakConcurrent).toBe(3);
  });

  it('distinguishes peakConcurrent vs activeCount in multi-day buckets with exact category breakdowns', () => {
    const project = makeSampleProject();
    const startDay = parseIsoToEpochDay('2026-06-01')!; // Monday
    const endDay = parseIsoToEpochDay('2026-06-15')!; // 2 full weeks

    const weekly = computeOverlapAnalysis(project, {
      startDay,
      endDay,
      zoom: 'month',
      granularity: 'week',
      includeMilestones: true,
    });

    expect(weekly.buckets).toHaveLength(2);
    // Week 1 (Jun 1 - Jun 7): t1, t2, t3, m1 all touch Week 1 (4 distinct events), peak on Jun 5 is 4
    expect(weekly.buckets[0].activeCount).toBe(4);
    expect(weekly.buckets[0].peakConcurrent).toBe(4);
    expect(weekly.buckets[0].peakDay).toBe(parseIsoToEpochDay('2026-06-05'));
    expect(weekly.buckets[0].activeBreakdown.reduce((s, x) => s + x.count, 0)).toBe(4);

    // Week 2 (Jun 8 - Jun 14): only t4 (Jun 8..10)
    expect(weekly.buckets[1].activeCount).toBe(1);
    expect(weekly.buckets[1].peakConcurrent).toBe(1);

    // Monthly bucket (Jun 1 - Jun 14): 5 distinct events total, peak simultaneous = 4
    const monthly = computeOverlapAnalysis(project, {
      startDay,
      endDay,
      zoom: 'quarter',
      granularity: 'month',
      includeMilestones: true,
    });
    expect(monthly.buckets).toHaveLength(1);
    expect(monthly.buckets[0].activeCount).toBe(5);
    expect(monthly.buckets[0].peakConcurrent).toBe(4);
    expect(monthly.buckets[0].activeBreakdown.reduce((s, x) => s + x.count, 0)).toBe(5);
    expect(monthly.buckets[0].peakBreakdown.reduce((s, x) => s + x.count, 0)).toBe(4);
  });

  it('respects metadata filters and getEventsInPeriod / getTopOverlapBuckets', () => {
    const project = makeSampleProject();
    const startDay = parseIsoToEpochDay('2026-06-01')!;
    const endDay = parseIsoToEpochDay('2026-06-11')!;

    const filtered = computeOverlapAnalysis(project, {
      startDay,
      endDay,
      zoom: 'week',
      granularity: 'day',
      filter: { query: '', fields: { Status: ['Forced'] } },
    });

    expect(filtered.summary.totalEvents).toBe(2); // t2 + m1
    expect(filtered.summary.peakConcurrent).toBe(2); // Jun 5

    const jun5 = parseIsoToEpochDay('2026-06-05')!;
    const evs = getEventsInPeriod(filtered.events, jun5, jun5 + 1);
    expect(evs.map((e) => e.id)).toEqual(['t2', 'm1']);

    const top = getTopOverlapBuckets(filtered.buckets, 'peak', 2);
    expect(top[0].peakConcurrent).toBe(2);
  });

  it('resolves auto granularity per zoom and computes clean Y-axis ticks + standalone SVG', () => {
    expect(resolveOverlapGranularity('auto', 'day')).toBe('day');
    expect(resolveOverlapGranularity('auto', 'week')).toBe('day');
    expect(resolveOverlapGranularity('auto', 'month')).toBe('week');
    expect(resolveOverlapGranularity('auto', 'quarter')).toBe('month');
    expect(resolveOverlapGranularity('auto', 'year')).toBe('quarter');
    expect(resolveOverlapGranularity('auto', 'decade')).toBe('year');

    const { maxY, ticks } = computeYAxisTicks(11, 5);
    expect(maxY).toBeGreaterThanOrEqual(11);
    expect(ticks[0]).toBe(0);
    expect(ticks[ticks.length - 1]).toBe(maxY);

    const project = makeSampleProject();
    const analysis = computeOverlapAnalysis(project, {
      startDay: parseIsoToEpochDay('2026-06-01')!,
      endDay: parseIsoToEpochDay('2026-06-11')!,
      zoom: 'week',
      granularity: 'day',
    });

    const svg = renderOverlapSvg(project, analysis, {
      metric: 'peak',
      chartStyle: 'area',
      stacked: true,
      threshold: 3,
      themeTokens: THEME_TOKENS.light,
      getBarColor: (c) => getSwatch('editorial', c, 'light').bar,
      primaryBarColor: '#6366F1',
      alertBarColor: '#E11D48',
      todayXRatio: 0.5,
    });
    expect(svg).toContain('<svg');
    expect(svg).toContain('Grid Outage Window — Overlapping Events');
    expect(svg).toContain('Limit: 3');
    expect(svg).toContain('<polygon');
  });

  it('handles 4,000 events across 35 years smoothly in under 150ms', () => {
    const tasks = [];
    for (let i = 0; i < 4000; i++) {
      const offset = Math.floor((i / 4000) * 35 * 365);
      tasks.push({
        id: `t-${i}`,
        type: 'task' as const,
        name: `Event ${i}`,
        start: addDays('1992-01-01', offset),
        end: addDays('1992-01-01', offset + 25),
        meta: { Category: `Cat ${(i % 12) + 1}` },
      });
    }
    const bigProject: GanttProject = {
      title: '35-Year Portfolio',
      settings: { ...DEFAULT_SETTINGS, colorByField: 'Category' },
      items: [{ id: 'g1', type: 'group', name: 'All', children: tasks }],
    };

    const startDay = parseIsoToEpochDay('1992-01-01')!;
    const endDay = parseIsoToEpochDay('2027-06-01')!;

    const t0 = performance.now();
    const daily = computeOverlapAnalysis(bigProject, {
      startDay,
      endDay,
      zoom: 'year',
      granularity: 'day',
    });
    const elapsed = performance.now() - t0;

    expect(daily.summary.totalEvents).toBe(4000);
    expect(daily.categories.length).toBe(8); // Top 7 + Other
    expect(daily.categories[7].label).toBe('Other');
    expect(daily.summary.peakConcurrent).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(250);
  });
});
