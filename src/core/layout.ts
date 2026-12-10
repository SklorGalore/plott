import {
  generateTimelineTicks,
  isWeekendEpochDay,
  parseIsoToEpochDay,
  todayIso,
  type AxisTick,
} from './dates';
import { flattenVisibleRows, getProjectDateBounds } from './tree';
import type { FlatRow, GanttProject, ZoomLevel } from './types';

export const DAY_WIDTH_BY_ZOOM: Record<ZoomLevel, number> = {
  day: 36,
  week: 19,
  month: 7.5,
  quarter: 3.2,
};

export interface WeekendBand {
  startDay: number;
  x: number;
  width: number;
}

export interface GridLine {
  x: number;
  isMajor: boolean;
}

export interface RowGeometry {
  row: FlatRow;
  index: number;
  y: number;
  height: number;
  centerY: number;
  kind: 'summary' | 'task' | 'milestone' | 'empty';
  barX: number;
  barY: number;
  barWidth: number;
  barHeight: number;
  progressWidth: number;
  milestoneCx: number;
  milestoneSize: number;
  labelText: string;
  labelPlacement: 'inside' | 'right' | 'none';
  labelX: number;
  secondaryLabel?: string;
}

export interface ChartLayout {
  rows: FlatRow[];
  rowGeometries: RowGeometry[];
  startDay: number;
  endDay: number;
  totalDays: number;
  dayWidth: number;
  headerHeight: number;
  topHeaderHeight: number;
  rowHeight: number;
  timelineWidth: number;
  bodyHeight: number;
  topTicks: AxisTick[];
  bottomTicks: AxisTick[];
  weekendBands: WeekendBand[];
  gridLines: GridLine[];
  todayX: number | null;
  todayIso: string;
}

export interface LayoutOptions {
  /** Override dayWidth (e.g. fit-to-width) */
  dayWidthOverride?: number;
  /** Override "today" for deterministic tests */
  todayOverride?: string;
}

/**
 * Calibrated text width estimation for Inter/SF Pro (~11.5px font)
 * so pure layout works identically in browser and Node/Vitest.
 */
export function estimateTextWidth(text: string, fontSize = 11.5): number {
  let units = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if ('ilI1|.,;:! '.includes(ch)) {
      units += 0.34;
    } else if ('mwMW@'.includes(ch)) {
      units += 0.86;
    } else if (ch >= 'A' && ch <= 'Z') {
      units += 0.68;
    } else {
      units += 0.56;
    }
  }
  return Math.ceil(units * fontSize);
}

export function computeChartLayout(
  project: GanttProject,
  options: LayoutOptions = {},
): ChartLayout {
  const { settings, items } = project;
  const rows = flattenVisibleRows(items);
  const { startDay, endDay } = getProjectDateBounds(items, settings.zoom);
  const totalDays = Math.max(1, endDay - startDay);
  const dayWidth = options.dayWidthOverride ?? DAY_WIDTH_BY_ZOOM[settings.zoom];

  const topHeaderHeight = 26;
  const bottomHeaderHeight = 30;
  const headerHeight = topHeaderHeight + bottomHeaderHeight;
  const rowHeight = settings.density === 'compact' ? 34 : 42;
  const barHeight = settings.density === 'compact' ? 19 : 24;
  const subtaskBarHeight = settings.density === 'compact' ? 15 : 19;
  const milestoneSize = settings.density === 'compact' ? 12 : 14;

  const timelineWidth = Math.max(640, Math.ceil(totalDays * dayWidth));
  const bodyHeight = Math.max(rowHeight * 4, rows.length * rowHeight);

  const { topTicks, bottomTicks } = generateTimelineTicks(startDay, endDay, settings.zoom);

  const dayToX = (epochDay: number) => (epochDay - startDay) * dayWidth;

  // Weekend shading bands (coalesce Saturday+Sunday into single clean rectangles)
  const weekendBands: WeekendBand[] = [];
  if (settings.showWeekends && (settings.zoom === 'day' || settings.zoom === 'week')) {
    let d = startDay;
    while (d < endDay) {
      if (isWeekendEpochDay(d)) {
        const bandStart = d;
        while (d < endDay && isWeekendEpochDay(d)) {
          d++;
        }
        weekendBands.push({
          startDay: bandStart,
          x: dayToX(bandStart),
          width: (d - bandStart) * dayWidth,
        });
      } else {
        d++;
      }
    }
  }

  // Vertical grid lines derived from bottomTicks
  const gridLines: GridLine[] = bottomTicks.map((t) => ({
    x: dayToX(t.startDay),
    isMajor: Boolean(t.isMajor),
  }));

  // Today line
  const resolvedTodayIso = options.todayOverride ?? todayIso();
  const todayEpoch = parseIsoToEpochDay(resolvedTodayIso);
  let todayX: number | null = null;
  if (settings.showToday && todayEpoch !== null && todayEpoch >= startDay && todayEpoch < endDay) {
    todayX = dayToX(todayEpoch) + dayWidth * 0.5;
  }

  const rowGeometries: RowGeometry[] = rows.map((row, index) => {
    const y = index * rowHeight;
    const centerY = y + rowHeight / 2;

    if (row.item.type === 'milestone') {
      const mDay = parseIsoToEpochDay(row.item.date);
      if (mDay === null) {
        return {
          row,
          index,
          y,
          height: rowHeight,
          centerY,
          kind: 'empty',
          barX: 0,
          barY: centerY,
          barWidth: 0,
          barHeight: 0,
          progressWidth: 0,
          milestoneCx: 0,
          milestoneSize,
          labelText: row.item.name,
          labelPlacement: 'none',
          labelX: 0,
        };
      }
      const cx = dayToX(mDay) + dayWidth * 0.5;
      const secondary =
        settings.showAssignees && row.item.assignee ? row.item.assignee : undefined;
      return {
        row,
        index,
        y,
        height: rowHeight,
        centerY,
        kind: 'milestone',
        barX: cx - milestoneSize / 2,
        barY: centerY - milestoneSize / 2,
        barWidth: milestoneSize,
        barHeight: milestoneSize,
        progressWidth: 0,
        milestoneCx: cx,
        milestoneSize,
        labelText: row.item.name,
        labelPlacement: 'right',
        labelX: cx + milestoneSize * 0.85 + 6,
        secondaryLabel: secondary,
      };
    }

    if (!row.computedStart || !row.computedEnd) {
      return {
        row,
        index,
        y,
        height: rowHeight,
        centerY,
        kind: 'empty',
        barX: 0,
        barY: centerY,
        barWidth: 0,
        barHeight: 0,
        progressWidth: 0,
        milestoneCx: 0,
        milestoneSize: 0,
        labelText: row.item.name,
        labelPlacement: 'none',
        labelX: 0,
      };
    }

    const sDay = parseIsoToEpochDay(row.computedStart);
    const eDay = parseIsoToEpochDay(row.computedEnd);
    if (sDay === null || eDay === null) {
      return {
        row,
        index,
        y,
        height: rowHeight,
        centerY,
        kind: 'empty',
        barX: 0,
        barY: centerY,
        barWidth: 0,
        barHeight: 0,
        progressWidth: 0,
        milestoneCx: 0,
        milestoneSize: 0,
        labelText: row.item.name,
        labelPlacement: 'none',
        labelX: 0,
      };
    }

    const barX = dayToX(sDay);
    const spanDays = Math.max(1, eDay - sDay + 1);
    const barWidth = Math.max(8, spanDays * dayWidth);

    if (row.isSummary) {
      const summaryHeight = 8;
      const barY = centerY - summaryHeight / 2;
      const progressPct = row.computedProgress ?? 0;
      const progressWidth = settings.showProgress ? (barWidth * progressPct) / 100 : 0;
      const pctLabel =
        settings.showProgress && progressPct > 0 ? `${progressPct}%` : undefined;

      return {
        row,
        index,
        y,
        height: rowHeight,
        centerY,
        kind: 'summary',
        barX,
        barY,
        barWidth,
        barHeight: summaryHeight,
        progressWidth,
        milestoneCx: 0,
        milestoneSize: 0,
        labelText: pctLabel ?? '',
        labelPlacement: pctLabel ? 'right' : 'none',
        labelX: barX + barWidth + 8,
      };
    }

    // Standard task or subtask bar
    const isSubtask = row.depth >= 2;
    const h = isSubtask ? subtaskBarHeight : barHeight;
    const barY = centerY - h / 2;
    const progressPct = Math.max(0, Math.min(100, row.computedProgress ?? 0));
    const progressWidth = settings.showProgress ? (barWidth * progressPct) / 100 : 0;

    const assignee =
      row.item.type === 'task' && settings.showAssignees && row.item.assignee
        ? row.item.assignee
        : undefined;
    const labelText = row.item.name;
    const estimatedLabelW = estimateTextWidth(labelText, 11.5);
    const fitsInside = barWidth >= estimatedLabelW + 20;

    return {
      row,
      index,
      y,
      height: rowHeight,
      centerY,
      kind: 'task',
      barX,
      barY,
      barWidth,
      barHeight: h,
      progressWidth,
      milestoneCx: 0,
      milestoneSize: 0,
      labelText,
      labelPlacement: fitsInside ? 'inside' : 'right',
      labelX: fitsInside ? barX + 10 : barX + barWidth + 9,
      secondaryLabel: assignee,
    };
  });

  return {
    rows,
    rowGeometries,
    startDay,
    endDay,
    totalDays,
    dayWidth,
    headerHeight,
    topHeaderHeight,
    rowHeight,
    timelineWidth,
    bodyHeight,
    topTicks,
    bottomTicks,
    weekendBands,
    gridLines,
    todayX,
    todayIso: resolvedTodayIso,
  };
}
