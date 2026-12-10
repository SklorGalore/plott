import { describe, expect, it } from 'vitest';
import { importProjectFromCsv } from '@/core/csv';
import {
  addDays,
  epochDayToIso,
  formatShortDateWithYear,
  generateTimelineTicks,
  isWeekendEpochDay,
  parseIsoToEpochDay,
  pickZoomForDateSpan,
} from '@/core/dates';
import { exceedsPngCanvasLimit } from '@/core/export';
import { computeChartLayout } from '@/core/layout';
import { collectMetadataFields, sortProjectItems, SORT_COL_START } from '@/core/metadata';
import {
  getSvgDimensions,
  planExportPages,
  renderExportPage,
} from '@/core/renderSvg';
import {
  collectItemMap,
  flattenVisibleRows,
  getDependencyCandidates,
  wouldCreateCycle,
} from '@/core/tree';

function buildMultiDecadeCsv(count: number, spanYears: number): string {
  const startBase = '1982-01-01';
  const totalDays = spanYears * 365;
  const statuses = ['Approved', 'Pending ISO', 'Forced', 'Planned'];
  const lines = ['id,group,type,name,start,end,Status,Ticket,depends_on'];
  for (let i = 0; i < count; i++) {
    const id = `entry-${i + 1}`;
    const grp = `Program ${(i % 25) + 1}`;
    const offset = Math.floor((i / count) * totalDays);
    const s = addDays(startBase, offset);
    const e = addDays(startBase, offset + 14);
    const dep = i > 0 && i % 2 === 0 ? `entry-${i}` : '';
    const status = statuses[i % statuses.length];
    lines.push(`${id},${grp},task,"Deliverable ${i + 1}",${s},${e},${status},TKT-${10000 + i},${dep}`);
  }
  return lines.join('\n');
}

describe('large-scale & multi-decade performance and correctness', () => {
  it('validates pre-1970 and century boundary dates identically to UTC', () => {
    expect(parseIsoToEpochDay('1970-01-01')).toBe(0);
    expect(parseIsoToEpochDay('1969-12-31')).toBe(-1);
    expect(epochDayToIso(parseIsoToEpochDay('1950-06-15')!)).toBe('1950-06-15');
    expect(parseIsoToEpochDay('2000-02-29')).not.toBeNull();
    expect(parseIsoToEpochDay('1900-02-29')).toBeNull();
    expect(formatShortDateWithYear('1998-07-04')).toBe("Jul '98");

    // Verify integer weekend check matches UTC weekday across negative & positive epoch days
    for (let d = -4000; d <= 25000; d += 137) {
      const wd = new Date(d * 86_400_000).getUTCDay();
      expect(isWeekendEpochDay(d)).toBe(wd === 0 || wd === 6);
    }
  });

  it('generates contiguous ticks for year and decade zoom levels across 50 years', () => {
    const start = parseIsoToEpochDay('1980-03-15')!;
    const end = parseIsoToEpochDay('2032-11-20')!;

    for (const zoom of ['year', 'decade'] as const) {
      const { topTicks, bottomTicks } = generateTimelineTicks(start, end, zoom);
      expect(topTicks.length).toBeGreaterThan(0);
      expect(bottomTicks.length).toBeGreaterThan(0);
      expect(topTicks[0].startDay).toBe(start);
      expect(topTicks[topTicks.length - 1].endDay).toBe(end);
      expect(bottomTicks[0].startDay).toBe(start);
      expect(bottomTicks[bottomTicks.length - 1].endDay).toBe(end);
      for (let i = 1; i < bottomTicks.length; i++) {
        expect(bottomTicks[i].startDay).toBe(bottomTicks[i - 1].endDay);
      }
    }

    expect(pickZoomForDateSpan(30)).toBe('week');
    expect(pickZoomForDateSpan(500)).toBe('month');
    expect(pickZoomForDateSpan(1500)).toBe('quarter');
    expect(pickZoomForDateSpan(5000)).toBe('year');
    expect(pickZoomForDateSpan(15000)).toBe('decade');
  });

  it('imports 4,500 entries across 45 years quickly, auto-selects decade zoom, and computes exact dependency candidates', () => {
    const csv = buildMultiDecadeCsv(4500, 45);
    const imported = importProjectFromCsv(csv, { title: '45-Year Infrastructure Program' });
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;

    expect(imported.summary.taskCount).toBe(4500);
    expect(imported.summary.groupCount).toBe(25);
    expect(imported.summary.dependencyCount).toBe(2249);
    expect(imported.project.settings.zoom).toBe('decade');

    const fields = collectMetadataFields(
      imported.project.items,
      imported.project.settings.visibleColumns,
    );
    const layout = computeChartLayout(imported.project, { metadataFields: fields });
    expect(layout.spansMultipleYears).toBe(true);
    expect(layout.rows).toHaveLength(4525);
    // At decade zoom (0.16 px/day), 45+ years stays compact (~2,800px instead of 300,000px)
    expect(layout.timelineWidth).toBeLessThan(4000);
    // Precomputed canIndent matches sibling structure
    expect(layout.rows[0].canIndent).toBe(false);
    expect(layout.rows[1].canIndent).toBe(false); // first child in group
    expect(layout.rows[2].canIndent).toBe(true);

    // O(N + E) getDependencyCandidates excludes self, existing deps, and transitive dependents
    const itemMap = collectItemMap(imported.project.items);
    const candidates = getDependencyCandidates(imported.project.items, 'entry-2', itemMap);
    const candidateIds = new Set(candidates.map((c) => c.id));
    expect(candidateIds.has('entry-2')).toBe(false);
    // entry-3 depends on entry-2, so entry-3 cannot be a predecessor of entry-2
    expect(wouldCreateCycle(imported.project.items, 'entry-3', 'entry-2')).toBe(true);
    expect(candidateIds.has('entry-3')).toBe(false);
    expect(candidateIds.has('entry-1')).toBe(true);

    // Sorting 4,500 items works cleanly
    const sorted = sortProjectItems(imported.project.items, {
      column: SORT_COL_START,
      direction: 'desc',
    });
    expect(flattenVisibleRows(sorted, 'indigo', undefined, undefined, 10)).toHaveLength(10);
  });

  it('lazily plans and fits 45-year 4,500-entry exports to exact 16:9 and report widths', () => {
    const csv = buildMultiDecadeCsv(4500, 45);
    const imported = importProjectFromCsv(csv, { title: '45-Year Plan' });
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;

    const slidePlan = planExportPages(imported.project, {
      preset: 'slide-16-9',
      slideFit: 'paginate',
      barLabels: 'inside',
      compactRows: true,
    });
    expect(slidePlan.pageCount).toBeGreaterThan(100);
    const slide1 = renderExportPage(slidePlan, 0);
    const slideDims = getSvgDimensions(slide1);
    expect(slideDims.width).toBe(1600);
    expect(slideDims.height).toBe(900);
    expect(slide1).toContain(`Slide 1 / ${slidePlan.pageCount}`);

    const reportPlan = planExportPages(imported.project, {
      preset: 'report',
      barLabels: 'inside',
      compactRows: true,
    });
    const reportSvg = renderExportPage(reportPlan, 0);
    const reportDims = getSvgDimensions(reportSvg);
    expect(reportDims.width).toBe(1120);
    expect(exceedsPngCanvasLimit(reportDims.width, reportDims.height, 2)).toBe(true);
    expect(exceedsPngCanvasLimit(slideDims.width, slideDims.height, 2)).toBe(false);
  });
});
