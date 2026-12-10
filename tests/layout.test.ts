import { describe, expect, it } from 'vitest';
import { computeChartLayout } from '@/core/layout';
import { DEFAULT_SETTINGS, type GanttProject } from '@/core/types';

const fixtureProject: GanttProject = {
  title: 'Layout Fixture',
  settings: {
    ...DEFAULT_SETTINGS,
    zoom: 'week',
  },
  items: [
    {
      id: 'g1',
      type: 'group',
      name: 'Engineering',
      color: 'indigo',
      children: [
        {
          id: 'wide-task',
          type: 'task',
          name: 'Core API',
          start: '2026-04-06',
          end: '2026-04-25', // 20 days * 19px = 380px -> label fits inside
          progress: 50,
        },
        {
          id: 'narrow-task',
          type: 'task',
          name: 'Very Long Task Name That Overflows',
          start: '2026-04-10',
          end: '2026-04-11', // 2 days * 19px = 38px -> label overflows to right
          progress: 25,
        },
        {
          id: 'ms-1',
          type: 'milestone',
          name: 'Release',
          date: '2026-04-26',
          color: 'rose',
          dependsOn: ['wide-task', 'narrow-task'],
        },
      ],
    },
  ],
};

describe('computeChartLayout', () => {
  it('places labels inside wide bars and to the right of narrow bars', () => {
    const layout = computeChartLayout(fixtureProject, { todayOverride: '2026-04-15' });
    expect(layout.rowGeometries).toHaveLength(4);

    const summary = layout.rowGeometries[0];
    expect(summary.kind).toBe('summary');
    expect(summary.barWidth).toBeGreaterThan(0);

    const wide = layout.rowGeometries[1];
    expect(wide.kind).toBe('task');
    expect(wide.labelPlacement).toBe('inside');
    expect(wide.progressWidth).toBeCloseTo(wide.barWidth * 0.5, 1);

    const narrow = layout.rowGeometries[2];
    expect(narrow.kind).toBe('task');
    expect(narrow.labelPlacement).toBe('right');
    expect(narrow.labelX).toBeGreaterThan(narrow.barX + narrow.barWidth);

    const milestone = layout.rowGeometries[3];
    expect(milestone.kind).toBe('milestone');
    expect(milestone.labelPlacement).toBe('right');

    expect(layout.todayX).not.toBeNull();
    expect(layout.weekendBands.length).toBeGreaterThan(0);
    expect(layout.dependencyEdges).toHaveLength(2);
    expect(layout.dependencyEdges[0].path).toContain('M ');
    expect(layout.dependencyEdges[0].arrowPath).toContain('Z');
  });

  it('adjusts row height for compact and dense density and hides weekends in month/quarter zoom', () => {
    const compactMonth: GanttProject = {
      ...fixtureProject,
      settings: {
        ...fixtureProject.settings,
        density: 'compact',
        zoom: 'month',
      },
    };
    const layout = computeChartLayout(compactMonth, { todayOverride: '2026-04-15' });
    expect(layout.rowHeight).toBe(34);
    expect(layout.weekendBands).toHaveLength(0);

    const denseProject: GanttProject = {
      ...fixtureProject,
      settings: {
        ...fixtureProject.settings,
        density: 'dense',
      },
    };
    const denseLayout = computeChartLayout(denseProject, { todayOverride: '2026-04-15' });
    expect(denseLayout.rowHeight).toBe(22);
    expect(denseLayout.rowGeometries[1].barHeight).toBe(14);
    expect(denseLayout.rowGeometries[3].milestoneSize).toBe(9);
  });

  it('extends endDay and axis ticks to fill minTimelineWidth on wide viewports', () => {
    const quarterProject: GanttProject = {
      ...fixtureProject,
      settings: { ...fixtureProject.settings, zoom: 'quarter' },
    };
    const wideLayout = computeChartLayout(quarterProject, {
      minTimelineWidth: 2000,
      todayOverride: '2026-04-15',
    });
    expect(wideLayout.timelineWidth).toBeGreaterThanOrEqual(2000);
    expect(wideLayout.bottomTicks[wideLayout.bottomTicks.length - 1].endDay).toBe(
      wideLayout.endDay,
    );
  });
});
