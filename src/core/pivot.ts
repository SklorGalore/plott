import {
  epochDayToIso,
  epochDayToParts,
  formatMediumDate,
  formatShortDate,
  startOfMonth,
  startOfNextMonth,
  startOfQuarter,
  startOfWeekMonday,
  startOfYear,
  type AxisTick,
} from './dates';
import {
  buildFieldColorMapping,
  collectMetadataFields,
  getItemFieldValue,
  type MetadataFieldInfo,
} from './metadata';
import {
  computeOverlapAnalysis,
  type OverlapEvent,
} from './overlap';
import type {
  FilterState,
  GanttProject,
  ItemColor,
  ZoomLevel,
} from './types';

export type PivotGranularity =
  | 'day'
  | 'week'
  | 'month'
  | 'quarter'
  | 'year'
  | '5-year'
  | 'decade';

export interface PeriodPivotTarget {
  startDay: number;
  endDay: number; // exclusive
  granularity: PivotGranularity;
  title: string;
  dateRangeLabel: string;
}

export const PIVOT_BY_GROUP = '__group__';
export const PIVOT_BY_TYPE = '__type__';
export const PIVOT_BY_NONE = '__none__';

export interface PivotItemEntry {
  event: OverlapEvent;
  overlapDays: number;
  relation: 'contained' | 'starts' | 'ends' | 'spans';
}

export interface PivotGroup {
  key: string;
  label: string;
  color: ItemColor;
  items: PivotItemEntry[];
  count: number;
  sharePct: number;
}

export interface PeriodPivotResult {
  target: PeriodPivotTarget;
  groupBy: string;
  totalItems: number;
  taskCount: number;
  milestoneCount: number;
  peakConcurrent: number;
  peakDateIso: string | null;
  startingCount: number;
  endingCount: number;
  spanningCount: number;
  groups: PivotGroup[];
}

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

export function formatPivotTarget(
  startDay: number,
  endDay: number,
  granularity: PivotGranularity,
): PeriodPivotTarget {
  const safeEnd = Math.max(startDay + 1, endDay);
  const lastDay = safeEnd - 1;
  const sIso = epochDayToIso(startDay);
  const eIso = epochDayToIso(lastDay);
  const dur = safeEnd - startDay;
  const sp = epochDayToParts(startDay);
  const ep = epochDayToParts(lastDay);

  let title: string;
  if (granularity === 'day') {
    title = formatMediumDate(sIso);
  } else if (granularity === 'week') {
    title =
      sp.year === ep.year
        ? `Week of ${formatShortDate(sIso)} – ${formatMediumDate(eIso)}`
        : `${formatMediumDate(sIso)} – ${formatMediumDate(eIso)}`;
  } else if (granularity === 'month') {
    title = `${MONTH_LONG[sp.month]} ${sp.year}`;
  } else if (granularity === 'quarter') {
    const q = Math.floor(sp.month / 3) + 1;
    title = `Q${q} ${sp.year}`;
  } else if (granularity === 'year') {
    title = String(sp.year);
  } else if (granularity === '5-year') {
    title = `${sp.year} – ${ep.year}`;
  } else {
    const dec = Math.floor(sp.year / 10) * 10;
    title = `${dec}s`;
  }

  const dateRangeLabel =
    dur === 1 ? `${sIso} · 1d` : `${sIso} → ${eIso} · ${dur}d`;

  return {
    startDay,
    endDay: safeEnd,
    granularity,
    title,
    dateRangeLabel,
  };
}

export function resolveTickGranularity(
  tier: 'top' | 'bottom',
  zoom: ZoomLevel,
): PivotGranularity {
  if (tier === 'top') {
    if (zoom === 'day' || zoom === 'week') return 'month';
    if (zoom === 'month' || zoom === 'quarter') return 'year';
    return 'decade';
  }
  switch (zoom) {
    case 'day':
      return 'day';
    case 'week':
      return 'week';
    case 'month':
      return 'month';
    case 'quarter':
      return 'quarter';
    case 'year':
      return 'year';
    case 'decade':
      return '5-year';
  }
}

export function buildPivotTargetFromTick(
  tick: AxisTick,
  tier: 'top' | 'bottom',
  zoom: ZoomLevel,
): PeriodPivotTarget {
  const granularity = resolveTickGranularity(tier, zoom);
  return formatPivotTarget(tick.startDay, tick.endDay, granularity);
}

/**
 * Step a PeriodPivotTarget forward (+1) or backward (-1) by one full calendar period.
 */
export function stepPivotTarget(
  target: PeriodPivotTarget,
  delta: -1 | 1,
): PeriodPivotTarget {
  const { startDay, granularity } = target;
  const parts = epochDayToParts(startDay);

  if (granularity === 'day') {
    const nextStart = startDay + delta;
    return formatPivotTarget(nextStart, nextStart + 1, 'day');
  }

  if (granularity === 'week') {
    const mon = startOfWeekMonday(startDay) + delta * 7;
    return formatPivotTarget(mon, mon + 7, 'week');
  }

  if (granularity === 'month') {
    const totalMonths = parts.year * 12 + parts.month + delta;
    const ny = Math.floor(totalMonths / 12);
    const nm = ((totalMonths % 12) + 12) % 12;
    return formatPivotTarget(startOfMonth(ny, nm), startOfNextMonth(ny, nm), 'month');
  }

  if (granularity === 'quarter') {
    const totalQ = parts.year * 4 + Math.floor(parts.month / 3) + delta;
    const ny = Math.floor(totalQ / 4);
    const nq = ((totalQ % 4) + 4) % 4;
    return formatPivotTarget(
      startOfQuarter(ny, nq),
      startOfQuarter(ny, nq + 1),
      'quarter',
    );
  }

  if (granularity === 'year') {
    const ny = parts.year + delta;
    return formatPivotTarget(startOfYear(ny), startOfYear(ny + 1), 'year');
  }

  if (granularity === '5-year') {
    const base = Math.floor(parts.year / 5) * 5 + delta * 5;
    return formatPivotTarget(startOfYear(base), startOfYear(base + 5), '5-year');
  }

  // decade
  const decBase = Math.floor(parts.year / 10) * 10 + delta * 10;
  return formatPivotTarget(startOfYear(decBase), startOfYear(decBase + 10), 'decade');
}

export interface ComputePivotOptions {
  groupBy: string;
  includeMilestones?: boolean;
  query?: string;
  filter?: FilterState;
  metadataFields?: MetadataFieldInfo[];
}

export function computePeriodPivot(
  project: GanttProject,
  target: PeriodPivotTarget,
  options: ComputePivotOptions,
): PeriodPivotResult {
  const {
    groupBy,
    includeMilestones = true,
    query = '',
    filter,
    metadataFields,
  } = options;

  // Reuse overlap engine over the exact target period for consistent leaf semantics & exact peak concurrency
  const analysis = computeOverlapAnalysis(project, {
    startDay: target.startDay,
    endDay: target.endDay,
    zoom: 'day',
    granularity: 'day',
    includeMilestones,
    filter,
    metadataFields,
  });

  const q = query.trim().toLowerCase();
  const matchedEvents = q
    ? analysis.events.filter((ev) => {
        if (ev.name.toLowerCase().includes(q)) return true;
        if (ev.groupName.toLowerCase().includes(q)) return true;
        if (ev.assignee && ev.assignee.toLowerCase().includes(q)) return true;
        if (ev.item.meta) {
          for (const [k, v] of Object.entries(ev.item.meta)) {
            if (k.toLowerCase().includes(q) || v.toLowerCase().includes(q)) return true;
          }
        }
        return false;
      })
    : analysis.events;

  matchedEvents.sort(
    (a, b) => a.startDay - b.startDay || a.endDay - b.endDay || a.name.localeCompare(b.name),
  );

  let taskCount = 0;
  let milestoneCount = 0;
  let startingCount = 0;
  let endingCount = 0;
  let spanningCount = 0;

  // Build color mapping if pivoting by a metadata field
  const fields =
    metadataFields ??
    collectMetadataFields(project.items, project.settings.visibleColumns);
  const isMetaPivot =
    groupBy !== PIVOT_BY_GROUP && groupBy !== PIVOT_BY_TYPE && groupBy !== PIVOT_BY_NONE;
  const fieldColorMap = isMetaPivot
    ? buildFieldColorMapping(
        groupBy,
        fields.find((f) => f.name === groupBy)?.values ?? [],
        project.settings.colorFieldMap,
      )
    : null;

  const bucketMap = new Map<
    string,
    { label: string; color: ItemColor; items: PivotItemEntry[] }
  >();

  for (const ev of matchedEvents) {
    if (ev.type === 'milestone') milestoneCount++;
    else taskCount++;

    const ovStart = Math.max(target.startDay, ev.startDay);
    const ovEnd = Math.min(target.endDay, ev.endDay);
    const overlapDays = Math.max(1, ovEnd - ovStart);

    const startsInside = ev.startDay >= target.startDay && ev.startDay < target.endDay;
    const endsInside = ev.endDay > target.startDay && ev.endDay <= target.endDay;
    let relation: PivotItemEntry['relation'];
    if (startsInside && endsInside) {
      relation = 'contained';
      startingCount++;
      endingCount++;
    } else if (startsInside) {
      relation = 'starts';
      startingCount++;
    } else if (endsInside) {
      relation = 'ends';
      endingCount++;
    } else {
      relation = 'spans';
      spanningCount++;
    }

    let key: string;
    let label: string;
    let color: ItemColor = ev.color;

    if (groupBy === PIVOT_BY_NONE) {
      key = '__all__';
      label = 'All Items';
      color = 'indigo';
    } else if (groupBy === PIVOT_BY_TYPE) {
      key = ev.type;
      label = ev.type === 'milestone' ? 'Milestones' : 'Tasks';
      color = ev.type === 'milestone' ? 'rose' : 'indigo';
    } else if (groupBy === PIVOT_BY_GROUP) {
      key = ev.groupName;
      label = ev.groupName;
      color = ev.color;
    } else {
      const val = getItemFieldValue(ev.item, groupBy);
      key = val ?? '__unassigned__';
      label = val ?? 'Unassigned';
      color = val && fieldColorMap && fieldColorMap[val] ? fieldColorMap[val] : 'slate';
    }

    const existing = bucketMap.get(key);
    const entry: PivotItemEntry = { event: ev, overlapDays, relation };
    if (existing) {
      existing.items.push(entry);
    } else {
      bucketMap.set(key, { label, color, items: [entry] });
    }
  }

  const totalItems = matchedEvents.length;
  const groups: PivotGroup[] = Array.from(bucketMap.entries())
    .map(([key, g]) => ({
      key,
      label: g.label,
      color: g.color,
      items: g.items,
      count: g.items.length,
      sharePct: totalItems > 0 ? Math.round((g.items.length / totalItems) * 100) : 0,
    }))
    .sort((a, b) => {
      if (a.key === '__unassigned__') return 1;
      if (b.key === '__unassigned__') return -1;
      return b.count - a.count || a.label.localeCompare(b.label);
    });

  return {
    target,
    groupBy,
    totalItems,
    taskCount,
    milestoneCount,
    peakConcurrent: analysis.summary.peakConcurrent,
    peakDateIso: analysis.summary.peakDateIso,
    startingCount,
    endingCount,
    spanningCount,
    groups,
  };
}
