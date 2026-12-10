import {
  epochDayToParts,
  generateTimelineTicks,
  isWeekendEpochDay,
  parseIsoToEpochDay,
  todayIso,
  type AxisTick,
} from './dates';
import {
  createColorResolver,
  createIconResolver,
  filterProjectItems,
  normalizeDateRange,
  sortProjectItems,
  type MetadataFieldInfo,
} from './metadata';
import { flattenVisibleRows, getProjectDateBounds } from './tree';
import type {
  BarLabelMode,
  DateRangeFilter,
  Density,
  FilterState,
  FlatRow,
  GanttProject,
  SortState,
  ZoomLevel,
} from './types';

export const DAY_WIDTH_BY_ZOOM: Record<ZoomLevel, number> = {
  day: 36,
  week: 19,
  month: 7.5,
  quarter: 3.2,
  year: 0.6,
  decade: 0.16,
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

export interface DependencyEdge {
  id: string;
  fromId: string;
  toId: string;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  path: string;
  arrowPath: string;
}

export interface ChartLayout {
  rows: FlatRow[];
  rowGeometries: RowGeometry[];
  dependencyEdges: DependencyEdge[];
  totalLeafCount: number;
  matchedLeafCount: number;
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
  /** True when the timeline spans more than one calendar year */
  spansMultipleYears: boolean;
}

export interface LayoutOptions {
  /** Override dayWidth (e.g. fit-to-width for PowerPoint / Report exports) */
  dayWidthOverride?: number;
  /** Minimum pixel width for the timeline (extends endDay & ticks edge-to-edge) */
  minTimelineWidth?: number;
  /** Trim excess leading/trailing date padding for tight exports */
  tightBounds?: boolean;
  /** Override axis tick granularity (e.g. auto-picked for fitted exports) */
  axisZoomOverride?: ZoomLevel;
  /** Override row density (e.g. compact rows for slides/reports) */
  densityOverride?: Density;
  /** Override exact row height in px (e.g. for fitting into exact 16:9 slide height) */
  rowHeightOverride?: number;
  /** Control bar text labels on timeline */
  barLabelMode?: BarLabelMode;
  /** Override date bounds (used by multi-slide pagination to lock the calendar axis across pages) */
  boundsOverride?: { startDay: number; endDay: number };
  /** Override visible rows directly (used by paginated slide rendering) */
  rowsOverride?: FlatRow[];
  /** Override "today" for deterministic tests */
  todayOverride?: string;
  /** Optional active filter state */
  filter?: FilterState;
  /** Optional custom date range override (takes precedence over filter.dateRange) */
  dateRangeOverride?: DateRangeFilter;
  /** Optional active column sort state */
  sort?: SortState | null;
  /** Optional precomputed metadata fields to avoid redundant full-tree scans */
  metadataFields?: MetadataFieldInfo[];
  /** Skip filtering/sorting/flattening when `rowsOverride` & `boundsOverride` are provided */
  skipFilterAndSort?: boolean;
}

/**
 * Pick the most legible, non-overlapping axis tick granularity for a given dayWidth.
 */
export function pickBestTickZoom(dayWidth: number): ZoomLevel {
  if (dayWidth >= 24) return 'day';
  if (dayWidth >= 9.5) return 'week';
  if (dayWidth >= 3.4) return 'month';
  if (dayWidth >= 0.9) return 'quarter';
  if (dayWidth >= 0.22) return 'year';
  return 'decade';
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

function fmtCoord(n: number): string {
  return Number(n.toFixed(1)).toString();
}

/**
 * Converts a sequence of orthogonal waypoints into a crisp SVG path
 * with smooth quadratic rounded corners.
 */
export function buildRoundedPolylinePath(
  rawPoints: [number, number][],
  maxRadius = 6,
): string {
  // Remove consecutive duplicate points
  const deduped: [number, number][] = [];
  for (const pt of rawPoints) {
    const prev = deduped[deduped.length - 1];
    if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > 0.25) {
      deduped.push(pt);
    }
  }

  // Collapse collinear intermediate points
  const pts: [number, number][] = [];
  for (let i = 0; i < deduped.length; i++) {
    const prev = pts[pts.length - 1];
    const curr = deduped[i];
    const next = deduped[i + 1];
    if (prev && next) {
      const sameX = Math.abs(prev[0] - curr[0]) < 0.25 && Math.abs(curr[0] - next[0]) < 0.25;
      const sameY = Math.abs(prev[1] - curr[1]) < 0.25 && Math.abs(curr[1] - next[1]) < 0.25;
      if (sameX || sameY) continue;
    }
    pts.push(curr);
  }

  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${fmtCoord(pts[0][0])} ${fmtCoord(pts[0][1])}`;

  const segments: string[] = [`M ${fmtCoord(pts[0][0])} ${fmtCoord(pts[0][1])}`];

  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const next = pts[i + 1];

    const v1x = curr[0] - prev[0];
    const v1y = curr[1] - prev[1];
    const d1 = Math.hypot(v1x, v1y);

    const v2x = next[0] - curr[0];
    const v2y = next[1] - curr[1];
    const d2 = Math.hypot(v2x, v2y);

    const r = Math.min(maxRadius, d1 / 2, d2 / 2);
    if (r < 0.5) {
      segments.push(`L ${fmtCoord(curr[0])} ${fmtCoord(curr[1])}`);
      continue;
    }

    const beforeX = curr[0] - (v1x / d1) * r;
    const beforeY = curr[1] - (v1y / d1) * r;
    const afterX = curr[0] + (v2x / d2) * r;
    const afterY = curr[1] + (v2y / d2) * r;

    segments.push(`L ${fmtCoord(beforeX)} ${fmtCoord(beforeY)}`);
    segments.push(
      `Q ${fmtCoord(curr[0])} ${fmtCoord(curr[1])} ${fmtCoord(afterX)} ${fmtCoord(afterY)}`,
    );
  }

  const last = pts[pts.length - 1];
  segments.push(`L ${fmtCoord(last[0])} ${fmtCoord(last[1])}`);
  return segments.join(' ');
}

export function getEdgeAnchors(
  geom: RowGeometry,
  offsetX = 0,
  widthDelta = 0,
): { leftX: number; rightX: number; y: number } | null {
  if (geom.kind === 'empty') return null;
  if (geom.kind === 'milestone') {
    const halfDiag = geom.milestoneSize * 0.72;
    const cx = geom.milestoneCx + offsetX;
    return {
      leftX: cx - halfDiag - 1,
      rightX: cx + halfDiag + 1,
      y: geom.centerY,
    };
  }
  const bx = geom.barX + offsetX;
  const bw = Math.max(8, geom.barWidth + widthDelta);
  return {
    leftX: bx,
    rightX: bx + bw,
    y: geom.centerY,
  };
}

export function computeDependencyEdge(
  fromGeom: RowGeometry,
  toGeom: RowGeometry,
  fromOffsetX = 0,
  fromWidthDelta = 0,
  toOffsetX = 0,
  toWidthDelta = 0,
): DependencyEdge | null {
  const fromAnchor = getEdgeAnchors(fromGeom, fromOffsetX, fromWidthDelta);
  const toAnchor = getEdgeAnchors(toGeom, toOffsetX, toWidthDelta);
  if (!fromAnchor || !toAnchor) return null;

  const startX = fromAnchor.rightX + 1;
  const startY = fromAnchor.y;
  const endX = toAnchor.leftX - 1;
  const endY = toAnchor.y;
  const lineEndX = endX - 4.5;

  let waypoints: [number, number][];

  if (lineEndX >= startX + 12) {
    const turnX = Math.min(startX + 16, (startX + lineEndX) / 2);
    waypoints = [
      [startX, startY],
      [turnX, startY],
      [turnX, endY],
      [lineEndX, endY],
    ];
  } else {
    const exitX = startX + 11;
    const entryX = lineEndX - 11;
    const corridorY =
      endY >= startY ? fromGeom.y + fromGeom.height : fromGeom.y;
    waypoints = [
      [startX, startY],
      [exitX, startY],
      [exitX, corridorY],
      [entryX, corridorY],
      [entryX, endY],
      [lineEndX, endY],
    ];
  }

  const path = buildRoundedPolylinePath(waypoints, 6);
  const arrowPath = `M ${fmtCoord(endX - 5.5)} ${fmtCoord(endY - 3.2)} L ${fmtCoord(endX)} ${fmtCoord(endY)} L ${fmtCoord(endX - 5.5)} ${fmtCoord(endY + 3.2)} Z`;

  return {
    id: `${fromGeom.row.id}->${toGeom.row.id}`,
    fromId: fromGeom.row.id,
    toId: toGeom.row.id,
    startX,
    startY,
    endX,
    endY,
    path,
    arrowPath,
  };
}

export function computeChartLayout(
  project: GanttProject,
  options: LayoutOptions = {},
): ChartLayout {
  const { settings, items } = project;
  const effectiveDateRange = normalizeDateRange(
    options.dateRangeOverride ?? options.filter?.dateRange,
  );
  const effectiveFilter: FilterState | undefined = options.dateRangeOverride
    ? {
        query: options.filter?.query ?? '',
        fields: options.filter?.fields ?? {},
        dateRange: options.dateRangeOverride,
      }
    : options.filter;

  let rows: FlatRow[];
  let totalLeafCount = 0;
  let matchedLeafCount = 0;
  let rawBounds: { startDay: number; endDay: number };

  if (options.rowsOverride && options.skipFilterAndSort) {
    rows = options.rowsOverride;
    totalLeafCount = rows.length;
    matchedLeafCount = rows.length;
    rawBounds =
      options.boundsOverride ??
      getProjectDateBounds(items, settings.zoom, Boolean(options.tightBounds));
  } else {
    const filtered = filterProjectItems(items, effectiveFilter);
    totalLeafCount = filtered.totalLeafCount;
    matchedLeafCount = filtered.matchedLeafCount;
    if (options.rowsOverride) {
      rows = options.rowsOverride;
    } else {
      const sortedItems = sortProjectItems(filtered.items, options.sort);
      const colorResolver = createColorResolver(project, options.metadataFields);
      const iconResolver = createIconResolver(project);
      rows = flattenVisibleRows(sortedItems, 'indigo', colorResolver, iconResolver);
    }
    rawBounds =
      options.boundsOverride ??
      getProjectDateBounds(
        filtered.items.length > 0 ? filtered.items : items,
        settings.zoom,
        Boolean(options.tightBounds),
      );
  }
  const dayWidth = options.dayWidthOverride ?? DAY_WIDTH_BY_ZOOM[settings.zoom];
  const axisZoom = options.axisZoomOverride ?? settings.zoom;
  const effectiveDensity = options.densityOverride ?? settings.density;
  const barLabelMode: BarLabelMode = options.barLabelMode ?? 'auto';

  let startDay = rawBounds.startDay;
  let endDay = rawBounds.endDay;

  // Apply custom date range window when bounds are not already locked by pagination
  const hasExplicitEnd = Boolean(!options.boundsOverride && effectiveDateRange.end);
  if (!options.boundsOverride) {
    const customStartDay = effectiveDateRange.start
      ? parseIsoToEpochDay(effectiveDateRange.start)
      : null;
    const customEndDay = effectiveDateRange.end
      ? parseIsoToEpochDay(effectiveDateRange.end)
      : null;

    if (customStartDay !== null) {
      startDay = customStartDay;
    }
    if (customEndDay !== null) {
      endDay = customEndDay + 1; // inclusive end date
    }
    if (endDay <= startDay) {
      if (customStartDay !== null && customEndDay === null) {
        endDay = startDay + 30;
      } else if (customEndDay !== null && customStartDay === null) {
        startDay = endDay - 30;
      } else {
        endDay = startDay + 1;
      }
    }
  }

  if (!options.tightBounds && !options.boundsOverride && !hasExplicitEnd) {
    const minPx = Math.max(640, options.minTimelineWidth ?? 640);
    const minDaysForWidth = Math.ceil(minPx / dayWidth);
    endDay = Math.max(endDay, startDay + minDaysForWidth);
  }
  const totalDays = Math.max(1, endDay - startDay);

  const topHeaderHeight = 24;
  const bottomHeaderHeight = 28;
  const headerHeight =
    options.rowHeightOverride && options.rowHeightOverride < 26
      ? 46
      : topHeaderHeight + bottomHeaderHeight;
  const rowHeight =
    options.rowHeightOverride ??
    (effectiveDensity === 'dense' ? 22 : effectiveDensity === 'compact' ? 34 : 42);
  const barHeight = options.rowHeightOverride
    ? Math.max(8, Math.min(24, Math.round(rowHeight * 0.6)))
    : effectiveDensity === 'dense'
      ? 14
      : effectiveDensity === 'compact'
        ? 19
        : 24;
  const subtaskBarHeight = options.rowHeightOverride
    ? Math.max(7, Math.min(19, Math.round(rowHeight * 0.48)))
    : effectiveDensity === 'dense'
      ? 11
      : effectiveDensity === 'compact'
        ? 15
        : 19;
  const milestoneSize = options.rowHeightOverride
    ? Math.max(8, Math.min(14, Math.round(rowHeight * 0.38)))
    : effectiveDensity === 'dense'
      ? 9
      : effectiveDensity === 'compact'
        ? 12
        : 14;

  const timelineWidth = Math.max(240, Math.ceil(totalDays * dayWidth));
  const bodyHeight = Math.max(
    options.tightBounds ? rowHeight : rowHeight * 4,
    rows.length * rowHeight,
  );

  const { topTicks, bottomTicks } = generateTimelineTicks(startDay, endDay, axisZoom);

  const dayToX = (epochDay: number) => (epochDay - startDay) * dayWidth;

  // Weekend shading bands (coalesce Saturday+Sunday into single clean rectangles)
  const weekendBands: WeekendBand[] = [];
  if (settings.showWeekends && (axisZoom === 'day' || axisZoom === 'week')) {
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
        labelPlacement: barLabelMode === 'none' ? 'none' : 'right',
        labelX: cx + milestoneSize * 0.85 + 6,
        secondaryLabel: barLabelMode === 'auto' ? secondary : undefined,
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
    const iconAllowance = row.resolvedIcon ? 16 : 0;
    const visibleBarLeft = Math.max(0, barX);
    const visibleBarRight = Math.min(timelineWidth, barX + barWidth);
    const effectiveBarWidth = barX < 0 ? Math.max(0, visibleBarRight - visibleBarLeft) : barWidth;
    const fitsInside = h >= 15 && effectiveBarWidth >= estimatedLabelW + iconAllowance + 20;

    let labelPlacement: 'inside' | 'right' | 'none' = 'none';
    if (barLabelMode === 'auto') {
      labelPlacement = fitsInside ? 'inside' : 'right';
    } else if (barLabelMode === 'inside') {
      labelPlacement = fitsInside ? 'inside' : 'none';
    }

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
      labelPlacement,
      labelX:
        labelPlacement === 'inside'
          ? visibleBarLeft + 10 + iconAllowance
          : barX + barWidth + 9,
      secondaryLabel: barLabelMode === 'auto' ? assignee : undefined,
    };
  });

  // Compute Finish-to-Start dependency connector edges between visible rows
  const dependencyEdges: DependencyEdge[] = [];
  if (settings.showDependencies) {
    const geomById = new Map<string, RowGeometry>();
    for (const g of rowGeometries) {
      geomById.set(g.row.id, g);
    }

    for (const toGeom of rowGeometries) {
      const item = toGeom.row.item;
      if (item.type === 'group' || !item.dependsOn || item.dependsOn.length === 0) {
        continue;
      }
      for (const fromId of item.dependsOn) {
        const fromGeom = geomById.get(fromId);
        if (!fromGeom || fromGeom.row.id === toGeom.row.id) continue;
        const edge = computeDependencyEdge(fromGeom, toGeom);
        if (edge) dependencyEdges.push(edge);
      }
    }
  }

  const spansMultipleYears =
    epochDayToParts(startDay).year !== epochDayToParts(Math.max(startDay, endDay - 1)).year;

  return {
    rows,
    rowGeometries,
    dependencyEdges,
    totalLeafCount,
    matchedLeafCount,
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
    spansMultipleYears,
  };
}
