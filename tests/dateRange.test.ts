import { describe, expect, it } from 'vitest';
import { epochDayToIso, parseIsoToEpochDay } from '@/core/dates';
import { computeChartLayout } from '@/core/layout';
import { filterProjectItems, hasActiveFilter } from '@/core/metadata';
import {
  getSvgDimensions,
  planExportPages,
  renderExportPage,
} from '@/core/renderSvg';
import { DEFAULT_SETTINGS, type GanttProject } from '@/core/types';

const multiDecadeProject: GanttProject = {
  title: 'Multi-Decade Asset Plan',
  settings: {
    ...DEFAULT_SETTINGS,
    zoom: 'decade',
  },
  items: [
    {
      id: 'g1',
      type: 'group',
      name: 'Fleet Upgrades',
      color: 'indigo',
      children: [
        {
          id: 't-past',
          type: 'task',
          name: '1998 Substation Build',
          start: '1998-03-01',
          end: '1999-06-30',
        },
        {
          id: 't-overlap-left',
          type: 'task',
          name: '2025-2026 Cross-Year Overhaul',
          start: '2025-10-01',
          end: '2026-06-15',
        },
        {
          id: 't-inside',
          type: 'task',
          name: '2026 Q2 Relay Upgrade',
          start: '2026-04-01',
          end: '2026-06-30',
        },
        {
          id: 'ms-inside',
          type: 'milestone',
          name: '2026 Cutover',
          date: '2026-09-15',
        },
        {
          id: 't-overlap-right',
          type: 'task',
          name: '2026-2027 Tie-In',
          start: '2026-11-01',
          end: '2027-04-01',
        },
        {
          id: 't-future',
          type: 'task',
          name: '2038 Retirement Study',
          start: '2038-01-01',
          end: '2038-12-31',
        },
      ],
    },
  ],
};

describe('custom date ranges for viewing and export', () => {
  it('filters overlapping tasks/milestones and locks timeline bounds to the custom range', () => {
    const filter = {
      query: '',
      fields: {},
      dateRange: { start: '2026-01-01', end: '2026-12-31', hideOutside: true },
    };
    expect(hasActiveFilter(filter)).toBe(true);

    const filtered = filterProjectItems(multiDecadeProject.items, filter);
    expect(filtered.totalLeafCount).toBe(6);
    expect(filtered.matchedLeafCount).toBe(4); // excludes 1998 and 2038

    const layout = computeChartLayout(multiDecadeProject, { filter });
    expect(epochDayToIso(layout.startDay)).toBe('2026-01-01');
    expect(epochDayToIso(layout.endDay - 1)).toBe('2026-12-31');
    expect(layout.rows.map((r) => r.id)).toEqual([
      'g1',
      't-overlap-left',
      't-inside',
      'ms-inside',
      't-overlap-right',
    ]);

    // Left-clipped bar keeps its label visible inside the viewport (labelX >= 0)
    const leftClipped = layout.rowGeometries.find((g) => g.row.id === 't-overlap-left')!;
    expect(leftClipped.barX).toBeLessThan(0);
    if (leftClipped.labelPlacement === 'inside') {
      expect(leftClipped.labelX).toBeGreaterThanOrEqual(0);
    }
  });

  it('supports clipping timeline axis without hiding outside rows when hideOutside is false', () => {
    const filter = {
      query: '',
      fields: {},
      dateRange: { start: '2026-01-01', end: '2026-12-31', hideOutside: false },
    };

    const layout = computeChartLayout(multiDecadeProject, { filter });
    expect(layout.matchedLeafCount).toBe(6);
    expect(layout.rows).toHaveLength(7); // group + all 6 children
    expect(epochDayToIso(layout.startDay)).toBe('2026-01-01');
    expect(epochDayToIso(layout.endDay - 1)).toBe('2026-12-31');
  });

  it('handles open-ended and inverted date ranges safely', () => {
    const startOnly = computeChartLayout(multiDecadeProject, {
      dateRangeOverride: { start: '2026-01-01', end: null, hideOutside: true },
    });
    expect(startOnly.startDay).toBe(parseIsoToEpochDay('2026-01-01'));
    expect(startOnly.rows.some((r) => r.id === 't-past')).toBe(false);
    expect(startOnly.rows.some((r) => r.id === 't-future')).toBe(true);

    const inverted = computeChartLayout(multiDecadeProject, {
      dateRangeOverride: { start: '2026-06-15', end: '2026-01-01', hideOutside: true },
    });
    expect(inverted.totalDays).toBeGreaterThanOrEqual(1);
    expect(epochDayToIso(inverted.startDay)).toBe('2026-06-15');
  });

  it('exports custom date ranges cleanly at fitted zoom and exact 16:9 slide dimensions', () => {
    const plan = planExportPages(multiDecadeProject, {
      preset: 'slide-16-9',
      slideFit: 'paginate',
      dateRangeMode: 'custom',
      customStartDate: '2026-01-01',
      customEndDate: '2026-12-31',
      hideOutsideDateRange: true,
    });

    expect(epochDayToIso(plan.sharedBounds.startDay)).toBe('2026-01-01');
    expect(epochDayToIso(plan.sharedBounds.endDay - 1)).toBe('2026-12-31');
    expect(plan.allRows.map((r) => r.id)).toEqual([
      'g1',
      't-overlap-left',
      't-inside',
      'ms-inside',
      't-overlap-right',
    ]);
    // Fitted tick zoom for 1 year on a 1600px slide should be month/quarter (not decade!)
    expect(['month', 'quarter']).toContain(plan.fittedAxisZoom);

    const svg = renderExportPage(plan, 0);
    const dims = getSvgDimensions(svg);
    expect(dims.width).toBe(1600);
    expect(dims.height).toBe(900);
    expect(svg).toContain('2026 Q2 Relay Upgrade');
    expect(svg).not.toContain('1998 Substation Build');
    expect(svg).not.toContain('2038 Retirement Study');
  });
});
