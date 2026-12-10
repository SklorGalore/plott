import {
  epochDayToIso,
  epochDayToParts,
  formatMediumDate,
  formatShortDate,
  formatShortDateWithYear,
  parseIsoToEpochDay,
  startOfNextMonth,
  startOfQuarter,
  startOfWeekMonday,
  startOfYear,
} from './dates';
import {
  buildFieldColorMapping,
  collectMetadataFields,
  createColorResolver,
  createIconResolver,
  filterProjectItems,
  getItemFieldValue,
  type MetadataFieldInfo,
} from './metadata';
import type {
  FilterState,
  GanttItem,
  GanttProject,
  ItemColor,
  ZoomLevel,
} from './types';

export type OverlapGranularity = 'auto' | 'day' | 'week' | 'month' | 'quarter' | 'year';
export type ResolvedOverlapGranularity = Exclude<OverlapGranularity, 'auto'>;
export type OverlapMetric = 'peak' | 'total';
export type OverlapChartStyle = 'bars' | 'area';

export interface OverlapEvent {
  id: string;
  item: GanttItem;
  name: string;
  type: 'task' | 'milestone';
  /** Inclusive start ISO date */
  startIso: string;
  /** Inclusive end ISO date */
  endIso: string;
  /** Inclusive start epoch day */
  startDay: number;
  /** Exclusive end epoch day (always > startDay) */
  endDay: number;
  durationDays: number;
  category: string;
  color: ItemColor;
  icon?: string;
  groupName: string;
  assignee?: string;
}

export interface OverlapCategory {
  key: string;
  label: string;
  color: ItemColor;
  eventCount: number;
}

export interface OverlapSegment {
  startDay: number;
  endDay: number; // exclusive
  count: number;
}

export interface CategorySlice {
  category: string;
  color: ItemColor;
  count: number;
}

export interface OverlapBucket {
  index: number;
  startDay: number;
  endDay: number; // exclusive
  label: string;
  shortLabel: string;
  /** Max simultaneous overlapping events on any single day in this bucket */
  peakConcurrent: number;
  /** First epoch day within [startDay, endDay) that achieves peakConcurrent */
  peakDay: number;
  /** Average daily overlapping events across the bucket */
  avgConcurrent: number;
  /** Distinct events that overlap [startDay, endDay) at any point */
  activeCount: number;
  /** Exact category breakdown on peakDay (sums to peakConcurrent) */
  peakBreakdown: CategorySlice[];
  /** Exact category breakdown of distinct events overlapping bucket (sums to activeCount) */
  activeBreakdown: CategorySlice[];
}

export interface OverlapSummary {
  /** Highest simultaneous overlapping count on any single day in the window */
  peakConcurrent: number;
  /** First day achieving peakConcurrent (null when 0 events) */
  peakDay: number | null;
  peakDateIso: string | null;
  /** Index into buckets[] of the bucket with highest value for the active metric (-1 if empty) */
  peakBucketIndex: number;
  /** Max bucket value for peak metric */
  maxPeakBucket: number;
  /** Max bucket value for total-in-period metric */
  maxTotalBucket: number;
  /** Average daily overlapping count across the active event span (or window if empty) */
  avgDailyConcurrent: number;
  /** Total distinct events overlapping [startDay, endDay) */
  totalEvents: number;
  /** Number of days in the window with at least 2 overlapping events */
  overlapDays: number;
  /** Number of days in the window with at least 1 active event */
  activeDays: number;
}

export interface OverlapAnalysis {
  granularity: ResolvedOverlapGranularity;
  startDay: number;
  endDay: number;
  events: OverlapEvent[];
  categories: OverlapCategory[];
  segments: OverlapSegment[];
  buckets: OverlapBucket[];
  summary: OverlapSummary;
  /** Label explaining what categories represent (active colorByField or "Phase / Group") */
  categoryFieldLabel: string;
}

export interface ComputeOverlapOptions {
  startDay: number;
  endDay: number;
  zoom: ZoomLevel;
  granularity?: OverlapGranularity;
  includeMilestones?: boolean;
  filter?: FilterState;
  metadataFields?: MetadataFieldInfo[];
  maxCategories?: number;
}

const DEFAULT_MAX_CATEGORIES = 8;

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

export function resolveOverlapGranularity(
  granularity: OverlapGranularity,
  zoom: ZoomLevel,
): ResolvedOverlapGranularity {
  if (granularity !== 'auto') return granularity;
  switch (zoom) {
    case 'day':
    case 'week':
      return 'day';
    case 'month':
      return 'week';
    case 'quarter':
      return 'month';
    case 'year':
      return 'quarter';
    case 'decade':
      return 'year';
  }
}

function formatBucketLabels(
  bStart: number,
  bEnd: number,
  granularity: ResolvedOverlapGranularity,
  spansMultipleYears: boolean,
): { label: string; shortLabel: string } {
  const sIso = epochDayToIso(bStart);
  const lastDay = Math.max(bStart, bEnd - 1);
  const eIso = epochDayToIso(lastDay);
  const parts = epochDayToParts(bStart);

  if (granularity === 'day') {
    return {
      label: formatMediumDate(sIso),
      shortLabel: spansMultipleYears ? `${MONTH_SHORT[parts.month]} ${parts.day} '${String(parts.year).slice(-2)}` : formatShortDate(sIso),
    };
  }

  if (granularity === 'week') {
    const startFmt = spansMultipleYears ? formatMediumDate(sIso) : formatShortDate(sIso);
    const endFmt = spansMultipleYears ? formatMediumDate(eIso) : formatShortDate(eIso);
    return {
      label: bEnd - bStart === 1 ? formatMediumDate(sIso) : `${startFmt} – ${endFmt}`,
      shortLabel: formatShortDate(sIso),
    };
  }

  if (granularity === 'month') {
    return {
      label: `${MONTH_SHORT[parts.month]} ${parts.year}`,
      shortLabel: spansMultipleYears ? formatShortDateWithYear(sIso) : MONTH_SHORT[parts.month],
    };
  }

  if (granularity === 'quarter') {
    const q = Math.floor(parts.month / 3) + 1;
    return {
      label: `Q${q} ${parts.year}`,
      shortLabel: `Q${q} '${String(parts.year).slice(-2)}`,
    };
  }

  return {
    label: String(parts.year),
    shortLabel: String(parts.year),
  };
}

export function generateBucketRanges(
  startDay: number,
  endDay: number,
  granularity: ResolvedOverlapGranularity,
): Array<{ startDay: number; endDay: number }> {
  const ranges: Array<{ startDay: number; endDay: number }> = [];
  if (endDay <= startDay) return ranges;

  if (granularity === 'day') {
    for (let d = startDay; d < endDay; d++) {
      ranges.push({ startDay: d, endDay: d + 1 });
    }
    return ranges;
  }

  if (granularity === 'week') {
    let cursor = startOfWeekMonday(startDay);
    while (cursor < endDay) {
      const next = cursor + 7;
      const clampedStart = Math.max(startDay, cursor);
      const clampedEnd = Math.min(endDay, next);
      if (clampedEnd > clampedStart) {
        ranges.push({ startDay: clampedStart, endDay: clampedEnd });
      }
      cursor = next;
    }
    return ranges;
  }

  if (granularity === 'month') {
    let cursor = startDay;
    while (cursor < endDay) {
      const { year, month } = epochDayToParts(cursor);
      const next = Math.min(endDay, startOfNextMonth(year, month));
      const clampedNext = next > cursor ? next : cursor + 1;
      ranges.push({ startDay: cursor, endDay: clampedNext });
      cursor = clampedNext;
    }
    return ranges;
  }

  if (granularity === 'quarter') {
    let cursor = startDay;
    while (cursor < endDay) {
      const { year, month } = epochDayToParts(cursor);
      const qIdx = Math.floor(month / 3);
      const next = Math.min(endDay, startOfQuarter(year, qIdx + 1));
      const clampedNext = next > cursor ? next : cursor + 1;
      ranges.push({ startDay: cursor, endDay: clampedNext });
      cursor = clampedNext;
    }
    return ranges;
  }

  // year
  let cursor = startDay;
  while (cursor < endDay) {
    const { year } = epochDayToParts(cursor);
    const next = Math.min(endDay, startOfYear(year + 1));
    const clampedNext = next > cursor ? next : cursor + 1;
    ranges.push({ startDay: cursor, endDay: clampedNext });
    cursor = clampedNext;
  }
  return ranges;
}

/**
 * Collect leaf events (tasks without children, plus optional milestones) from
 * the filtered item tree, including inside collapsed groups so concurrency
 * counts always reflect the true schedule.
 */
function collectOverlapEvents(
  project: GanttProject,
  startDay: number,
  endDay: number,
  includeMilestones: boolean,
  filter?: FilterState,
  metadataFields?: MetadataFieldInfo[],
): { events: OverlapEvent[]; categoryFieldLabel: string } {
  const filtered = filterProjectItems(project.items, filter);
  const colorByField = project.settings.colorByField;
  const fields =
    metadataFields ??
    collectMetadataFields(project.items, project.settings.visibleColumns);

  const colorResolver = createColorResolver(project, fields);
  const iconResolver = createIconResolver(project);

  // Build explicit field color lookup when colorByField is active
  const fieldColorMap = colorByField
    ? buildFieldColorMapping(
        colorByField,
        fields.find((f) => f.name === colorByField)?.values ?? [],
        project.settings.colorFieldMap,
      )
    : null;

  const events: OverlapEvent[] = [];

  function walk(
    list: GanttItem[],
    inheritedColor: ItemColor,
    topGroupName: string | null,
    inheritedMeta?: Record<string, string>,
  ) {
    for (const item of list) {
      const resolvedColor: ItemColor = colorResolver
        ? colorResolver(item, inheritedColor)
        : (item.color ?? inheritedColor);
      const mergedMeta =
        inheritedMeta || item.meta
          ? { ...(inheritedMeta ?? {}), ...(item.meta ?? {}) }
          : undefined;

      if (item.type === 'group') {
        const nextGroup = topGroupName ?? item.name;
        walk(item.children, resolvedColor, nextGroup, mergedMeta);
        continue;
      }

      if (item.type === 'task' && item.children && item.children.length > 0) {
        const nextGroup = topGroupName ?? item.name;
        walk(item.children, resolvedColor, nextGroup, mergedMeta);
        continue;
      }

      if (item.type === 'milestone' && !includeMilestones) {
        continue;
      }

      let evStartIso: string;
      let evEndIso: string;
      if (item.type === 'milestone') {
        evStartIso = item.date;
        evEndIso = item.date;
      } else {
        evStartIso = item.start;
        evEndIso = item.end;
      }

      const sDay = parseIsoToEpochDay(evStartIso);
      const eDayInclusive = parseIsoToEpochDay(evEndIso);
      if (sDay === null || eDayInclusive === null) continue;
      const eDay = Math.max(sDay, eDayInclusive) + 1; // half-open [startDay, endDay)

      // Only include events that intersect the requested window [startDay, endDay)
      if (eDay <= startDay || sDay >= endDay) continue;

      const itemWithMeta: GanttItem = mergedMeta ? { ...item, meta: mergedMeta } : item;
      const groupName = topGroupName ?? 'Ungrouped';

      let category: string;
      let eventColor: ItemColor = resolvedColor;
      if (colorByField) {
        const val = getItemFieldValue(itemWithMeta, colorByField);
        category = val ?? 'Unassigned';
        if (val && fieldColorMap && fieldColorMap[val]) {
          eventColor = fieldColorMap[val];
        } else {
          eventColor = 'slate';
        }
      } else {
        category = groupName;
      }

      events.push({
        id: item.id,
        item,
        name: item.name,
        type: item.type,
        startIso: evStartIso,
        endIso: evEndIso,
        startDay: sDay,
        endDay: eDay,
        durationDays: eDay - sDay,
        category,
        color: eventColor,
        icon: iconResolver(itemWithMeta),
        groupName,
        assignee: item.assignee,
      });
    }
  }

  walk(filtered.items, 'indigo', null, undefined);

  return {
    events,
    categoryFieldLabel: colorByField ?? 'Group / Phase',
  };
}

/**
 * O(N log N) sweep-line algorithm producing contiguous constant-count
 * segments clamped to [windowStart, windowEnd).
 */
export function buildOverlapSegments(
  events: OverlapEvent[],
  windowStart: number,
  windowEnd: number,
): OverlapSegment[] {
  if (windowEnd <= windowStart) return [];
  if (events.length === 0) {
    return [{ startDay: windowStart, endDay: windowEnd, count: 0 }];
  }

  // Packed delta array: [day, delta] sorted by day
  const deltas: Array<[number, number]> = [];
  for (const ev of events) {
    const s = Math.max(windowStart, ev.startDay);
    const e = Math.min(windowEnd, ev.endDay);
    if (e <= s) continue;
    deltas.push([s, 1]);
    deltas.push([e, -1]);
  }

  if (deltas.length === 0) {
    return [{ startDay: windowStart, endDay: windowEnd, count: 0 }];
  }

  deltas.sort((a, b) => a[0] - b[0]);

  const segments: OverlapSegment[] = [];
  let cursor = windowStart;
  let running = 0;
  let i = 0;

  while (i < deltas.length) {
    const day = deltas[i][0];
    if (day > cursor) {
      segments.push({ startDay: cursor, endDay: day, count: running });
      cursor = day;
    }
    while (i < deltas.length && deltas[i][0] === day) {
      running += deltas[i][1];
      i++;
    }
  }

  if (cursor < windowEnd) {
    segments.push({ startDay: cursor, endDay: windowEnd, count: running });
  }

  return segments;
}

/**
 * Compute full overlap/concurrency analysis over [startDay, endDay) in O(N log N + B * C).
 */
export function computeOverlapAnalysis(
  project: GanttProject,
  options: ComputeOverlapOptions,
): OverlapAnalysis {
  const {
    startDay,
    endDay,
    zoom,
    granularity = 'auto',
    includeMilestones = true,
    filter,
    metadataFields,
    maxCategories = DEFAULT_MAX_CATEGORIES,
  } = options;

  const resolvedGranularity = resolveOverlapGranularity(granularity, zoom);
  const { events, categoryFieldLabel } = collectOverlapEvents(
    project,
    startDay,
    endDay,
    includeMilestones,
    filter,
    metadataFields,
  );

  // Group categories, capping to top maxCategories (+ "Other" if needed)
  const rawCatMap = new Map<string, { color: ItemColor; count: number }>();
  for (const ev of events) {
    const existing = rawCatMap.get(ev.category);
    if (existing) {
      existing.count += 1;
    } else {
      rawCatMap.set(ev.category, { color: ev.color, count: 1 });
    }
  }

  const sortedRawCats = Array.from(rawCatMap.entries()).sort(
    (a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]),
  );

  const categories: OverlapCategory[] = [];
  const catKeyToIndex = new Map<string, number>();

  if (sortedRawCats.length <= maxCategories) {
    for (let i = 0; i < sortedRawCats.length; i++) {
      const [key, info] = sortedRawCats[i];
      categories.push({ key, label: key, color: info.color, eventCount: info.count });
      catKeyToIndex.set(key, i);
    }
  } else {
    const keepCount = Math.max(1, maxCategories - 1);
    for (let i = 0; i < keepCount; i++) {
      const [key, info] = sortedRawCats[i];
      categories.push({ key, label: key, color: info.color, eventCount: info.count });
      catKeyToIndex.set(key, i);
    }
    let otherCount = 0;
    const otherIndex = keepCount;
    for (let i = keepCount; i < sortedRawCats.length; i++) {
      const [key, info] = sortedRawCats[i];
      otherCount += info.count;
      catKeyToIndex.set(key, otherIndex);
    }
    categories.push({
      key: '__other__',
      label: 'Other',
      color: 'slate',
      eventCount: otherCount,
    });
  }

  const numCats = categories.length;

  // Build exact sweep-line segments
  const segments = buildOverlapSegments(events, startDay, endDay);

  // Per-category sorted start/end day arrays for O(1)-amortized bucket breakdowns
  const catStarts: number[][] = Array.from({ length: numCats }, () => []);
  const catEnds: number[][] = Array.from({ length: numCats }, () => []);
  for (const ev of events) {
    const ci = catKeyToIndex.get(ev.category);
    if (ci === undefined) continue;
    catStarts[ci].push(ev.startDay);
    catEnds[ci].push(ev.endDay);
  }
  for (let c = 0; c < numCats; c++) {
    catStarts[c].sort((a, b) => a - b);
    catEnds[c].sort((a, b) => a - b);
  }

  // Generate buckets
  const rawRanges = generateBucketRanges(startDay, endDay, resolvedGranularity);
  const spansMultipleYears =
    epochDayToParts(startDay).year !==
    epochDayToParts(Math.max(startDay, endDay - 1)).year;

  // Two-pointer pointers for segments and per-category starts/ends
  let segPtr = 0;
  // For activeCount in [bStart, bEnd): count(startDay < bEnd) - count(endDay <= bStart)
  const activeStartPtr = new Int32Array(numCats);
  const activeEndPtr = new Int32Array(numCats);
  // For peakDay breakdown: count(startDay <= peakDay) - count(endDay <= peakDay)
  const peakStartPtr = new Int32Array(numCats);
  const peakEndPtr = new Int32Array(numCats);

  const buckets: OverlapBucket[] = new Array(rawRanges.length);
  let maxPeakBucket = 0;
  let maxTotalBucket = 0;

  for (let bi = 0; bi < rawRanges.length; bi++) {
    const { startDay: bStart, endDay: bEnd } = rawRanges[bi];
    const bLen = Math.max(1, bEnd - bStart);

    // Advance segPtr past segments ending <= bStart
    while (segPtr < segments.length && segments[segPtr].endDay <= bStart) {
      segPtr++;
    }

    let peakConcurrent = 0;
    let peakDay = bStart;
    let areaSum = 0;

    let k = segPtr;
    while (k < segments.length && segments[k].startDay < bEnd) {
      const seg = segments[k];
      const ovStart = seg.startDay > bStart ? seg.startDay : bStart;
      const ovEnd = seg.endDay < bEnd ? seg.endDay : bEnd;
      if (ovEnd > ovStart) {
        areaSum += seg.count * (ovEnd - ovStart);
        if (seg.count > peakConcurrent) {
          peakConcurrent = seg.count;
          peakDay = ovStart;
        }
      }
      if (seg.endDay <= bEnd) {
        k++;
      } else {
        break;
      }
    }
    // Keep segPtr pointing at the last segment that might overlap the next bucket
    if (k > segPtr) {
      segPtr = k - 1;
      while (segPtr + 1 < segments.length && segments[segPtr].endDay <= bEnd) {
        segPtr++;
      }
    }

    let activeCount = 0;
    const activeBreakdown: CategorySlice[] = [];
    const peakBreakdown: CategorySlice[] = [];

    for (let c = 0; c < numCats; c++) {
      const starts = catStarts[c];
      const ends = catEnds[c];
      const n = starts.length;

      // Active in [bStart, bEnd): starts < bEnd minus ends <= bStart
      let si = activeStartPtr[c];
      while (si < n && starts[si] < bEnd) si++;
      activeStartPtr[c] = si;

      let ei = activeEndPtr[c];
      while (ei < n && ends[ei] <= bStart) ei++;
      activeEndPtr[c] = ei;

      const catActive = si - ei;
      if (catActive > 0) {
        activeCount += catActive;
        activeBreakdown.push({
          category: categories[c].label,
          color: categories[c].color,
          count: catActive,
        });
      }

      // Peak on peakDay: starts <= peakDay minus ends <= peakDay
      let psi = peakStartPtr[c];
      while (psi < n && starts[psi] <= peakDay) psi++;
      peakStartPtr[c] = psi;

      let pei = peakEndPtr[c];
      while (pei < n && ends[pei] <= peakDay) pei++;
      peakEndPtr[c] = pei;

      const catPeak = psi - pei;
      if (catPeak > 0) {
        peakBreakdown.push({
          category: categories[c].label,
          color: categories[c].color,
          count: catPeak,
        });
      }
    }

    if (peakConcurrent > maxPeakBucket) maxPeakBucket = peakConcurrent;
    if (activeCount > maxTotalBucket) maxTotalBucket = activeCount;

    const { label, shortLabel } = formatBucketLabels(
      bStart,
      bEnd,
      resolvedGranularity,
      spansMultipleYears,
    );

    buckets[bi] = {
      index: bi,
      startDay: bStart,
      endDay: bEnd,
      label,
      shortLabel,
      peakConcurrent,
      peakDay,
      avgConcurrent: areaSum / bLen,
      activeCount,
      peakBreakdown,
      activeBreakdown,
    };
  }

  // Compute global summary KPIs directly from exact sweep-line segments
  let globalPeak = 0;
  let globalPeakDay: number | null = null;
  let totalArea = 0;
  let activeDays = 0;
  let overlapDays = 0;
  let firstActiveDay: number | null = null;
  let lastActiveDay: number | null = null;

  for (const seg of segments) {
    const len = seg.endDay - seg.startDay;
    if (len <= 0) continue;
    totalArea += seg.count * len;
    if (seg.count > 0) {
      activeDays += len;
      if (firstActiveDay === null) firstActiveDay = seg.startDay;
      lastActiveDay = seg.endDay;
    }
    if (seg.count >= 2) {
      overlapDays += len;
    }
    if (seg.count > globalPeak) {
      globalPeak = seg.count;
      globalPeakDay = seg.startDay;
    }
  }

  const activeSpanDays =
    firstActiveDay !== null && lastActiveDay !== null
      ? Math.max(1, lastActiveDay - firstActiveDay)
      : Math.max(1, endDay - startDay);

  let peakBucketIndex = -1;
  if (globalPeak > 0) {
    for (let i = 0; i < buckets.length; i++) {
      if (buckets[i].peakConcurrent === globalPeak) {
        peakBucketIndex = i;
        break;
      }
    }
  }

  const summary: OverlapSummary = {
    peakConcurrent: globalPeak,
    peakDay: globalPeakDay,
    peakDateIso: globalPeakDay !== null ? epochDayToIso(globalPeakDay) : null,
    peakBucketIndex,
    maxPeakBucket,
    maxTotalBucket,
    avgDailyConcurrent: events.length > 0 ? totalArea / activeSpanDays : 0,
    totalEvents: events.length,
    overlapDays,
    activeDays,
  };

  return {
    granularity: resolvedGranularity,
    startDay,
    endDay,
    events,
    categories,
    segments,
    buckets,
    summary,
    categoryFieldLabel,
  };
}

/**
 * Return all events overlapping half-open period [periodStartDay, periodEndDay),
 * sorted chronologically by startDay then name.
 */
export function getEventsInPeriod(
  events: OverlapEvent[],
  periodStartDay: number,
  periodEndDay: number,
): OverlapEvent[] {
  const matched: OverlapEvent[] = [];
  for (const ev of events) {
    if (ev.startDay < periodEndDay && ev.endDay > periodStartDay) {
      matched.push(ev);
    }
  }
  matched.sort(
    (a, b) => a.startDay - b.startDay || a.endDay - b.endDay || a.name.localeCompare(b.name),
  );
  return matched;
}

/**
 * Return the top K busiest buckets sorted by the chosen metric descending.
 */
export function getTopOverlapBuckets(
  buckets: OverlapBucket[],
  metric: OverlapMetric,
  limit = 5,
): OverlapBucket[] {
  const nonEmpty = buckets.filter((b) =>
    metric === 'peak' ? b.peakConcurrent > 0 : b.activeCount > 0,
  );
  nonEmpty.sort((a, b) => {
    const va = metric === 'peak' ? a.peakConcurrent : a.activeCount;
    const vb = metric === 'peak' ? b.peakConcurrent : b.activeCount;
    if (vb !== va) return vb - va;
    return b.avgConcurrent - a.avgConcurrent || a.startDay - b.startDay;
  });
  return nonEmpty.slice(0, limit);
}

/**
 * Compute clean integer Y-axis tick values (e.g. [0, 2, 4, 6, 8] or [0, 5, 10, 15])
 * and the rounded chart ceiling maxY >= maxValue.
 */
export function computeYAxisTicks(
  maxValue: number,
  desiredTicks = 4,
): { maxY: number; ticks: number[] } {
  if (maxValue <= 0) {
    return { maxY: 4, ticks: [0, 1, 2, 3, 4] };
  }
  if (maxValue <= 5) {
    const maxY = Math.max(2, Math.ceil(maxValue));
    const ticks: number[] = [];
    for (let i = 0; i <= maxY; i++) ticks.push(i);
    return { maxY, ticks };
  }

  const rawStep = maxValue / Math.max(1, desiredTicks);
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const normalized = rawStep / magnitude;
  let step: number;
  if (normalized <= 1) step = 1 * magnitude;
  else if (normalized <= 2) step = 2 * magnitude;
  else if (normalized <= 2.5) step = 2.5 * magnitude;
  else if (normalized <= 5) step = 5 * magnitude;
  else step = 10 * magnitude;

  step = Math.max(1, Math.ceil(step));
  const maxY = Math.ceil(maxValue / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= maxY; v += step) {
    ticks.push(v);
  }
  if (ticks[ticks.length - 1] < maxY) {
    ticks.push(maxY);
  }
  return { maxY, ticks };
}

/**
 * Render a standalone publication-grade SVG of the Overlap Timeline view
 * for quick vector export directly from the Overlap workspace.
 */
export function renderOverlapSvg(
  project: GanttProject,
  analysis: OverlapAnalysis,
  options: {
    metric: OverlapMetric;
    chartStyle: OverlapChartStyle;
    stacked: boolean;
    threshold: number | null;
    themeTokens: {
      cardBg: string;
      cardBorder: string;
      headerBg: string;
      gridLine: string;
      divider: string;
      textPrimary: string;
      textSecondary: string;
      textMuted: string;
      todayLine: string;
    };
    getBarColor: (color: ItemColor) => string;
    primaryBarColor: string;
    alertBarColor: string;
    todayXRatio: number | null;
  },
): string {
  const {
    metric,
    chartStyle,
    stacked,
    threshold,
    themeTokens: theme,
    getBarColor,
    primaryBarColor,
    alertBarColor,
    todayXRatio,
  } = options;

  const esc = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');

  const width = 1280;
  const height = 520;
  const padL = 68;
  const padR = 32;
  const padT = 84;
  const padB = 64;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const rawMax = Math.max(
    metric === 'peak' ? analysis.summary.maxPeakBucket : analysis.summary.maxTotalBucket,
    threshold ?? 0,
  );
  const { maxY, ticks } = computeYAxisTicks(rawMax, 5);
  const totalDays = Math.max(1, analysis.endDay - analysis.startDay);
  const dayToX = (d: number) => padL + ((d - analysis.startDay) / totalDays) * plotW;
  const valToY = (v: number) => padT + plotH - (v / maxY) * plotH;

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Inter, -apple-system, BlinkMacSystemFont, sans-serif">`,
  );
  parts.push(`<rect x="0" y="0" width="${width}" height="${height}" fill="${theme.cardBg}" />`);
  parts.push(`<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="12" fill="none" stroke="${theme.cardBorder}" />`);

  // Header title & KPIs
  parts.push(
    `<text x="${padL}" y="36" fill="${theme.textPrimary}" font-size="18" font-weight="700">${esc(project.title)} — Overlapping Events</text>`,
  );
  const subtitleBits = [
    `Period: ${analysis.granularity}`,
    metric === 'peak' ? 'Peak concurrent' : 'Total overlapping in period',
    `Peak: ${analysis.summary.peakConcurrent}`,
    `Avg: ${analysis.summary.avgDailyConcurrent.toFixed(1)}/day`,
    `Events: ${analysis.summary.totalEvents}`,
  ];
  parts.push(
    `<text x="${padL}" y="58" fill="${theme.textSecondary}" font-size="12">${esc(subtitleBits.join('  ·  '))}</text>`,
  );

  // Horizontal grid lines & Y ticks
  for (const t of ticks) {
    const y = valToY(t);
    parts.push(
      `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${padL + plotW}" y2="${y.toFixed(1)}" stroke="${theme.gridLine}" stroke-width="1" />`,
    );
    parts.push(
      `<text x="${padL - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="${theme.textMuted}" font-size="11">${t}</text>`,
    );
  }

  // Bars or step area
  if (chartStyle === 'area') {
    if (!stacked || analysis.categories.length === 0) {
      const pts: string[] = [];
      for (const b of analysis.buckets) {
        const v = metric === 'peak' ? b.peakConcurrent : b.activeCount;
        const x1 = dayToX(b.startDay);
        const x2 = dayToX(b.endDay);
        const y = valToY(v);
        pts.push(`${x1.toFixed(1)},${y.toFixed(1)}`);
        pts.push(`${x2.toFixed(1)},${y.toFixed(1)}`);
      }
      if (pts.length > 0) {
        const baseY = valToY(0).toFixed(1);
        const firstX = dayToX(analysis.startDay).toFixed(1);
        const lastX = dayToX(analysis.endDay).toFixed(1);
        parts.push(
          `<polygon points="${firstX},${baseY} ${pts.join(' ')} ${lastX},${baseY}" fill="${primaryBarColor}" fill-opacity="0.18" />`,
        );
        parts.push(
          `<polyline points="${pts.join(' ')}" fill="none" stroke="${primaryBarColor}" stroke-width="2" />`,
        );
      }
    } else {
      const cum = new Float64Array(analysis.buckets.length);
      for (const cat of analysis.categories) {
        const topPts: string[] = [];
        const botPts: string[] = [];
        let hasAny = false;
        for (let i = 0; i < analysis.buckets.length; i++) {
          const b = analysis.buckets[i];
          const slices = metric === 'peak' ? b.peakBreakdown : b.activeBreakdown;
          const sl = slices.find((s) => s.category === cat.label);
          const count = sl ? sl.count : 0;
          if (count > 0) hasAny = true;
          const prev = cum[i];
          const next = prev + count;
          cum[i] = next;
          const x1 = dayToX(b.startDay).toFixed(1);
          const x2 = dayToX(b.endDay).toFixed(1);
          const yTop = valToY(next).toFixed(1);
          const yBot = valToY(prev).toFixed(1);
          topPts.push(`${x1},${yTop}`, `${x2},${yTop}`);
          botPts.push(`${x1},${yBot}`, `${x2},${yBot}`);
        }
        if (hasAny) {
          const col = getBarColor(cat.color);
          parts.push(
            `<polygon points="${topPts.join(' ')} ${botPts.reverse().join(' ')}" fill="${col}" fill-opacity="0.5" />`,
          );
          parts.push(
            `<polyline points="${topPts.join(' ')}" fill="none" stroke="${col}" stroke-width="1.25" />`,
          );
        }
      }
    }
  } else {
    for (const b of analysis.buckets) {
      const v = metric === 'peak' ? b.peakConcurrent : b.activeCount;
      if (v <= 0) continue;
      const rawX = dayToX(b.startDay);
      const rawW = dayToX(b.endDay) - rawX;
      const gap = rawW > 8 ? 2 : rawW > 4 ? 1 : 0;
      const bx = rawX + gap / 2;
      const bw = Math.max(1, rawW - gap);

      if (stacked) {
        const slices = metric === 'peak' ? b.peakBreakdown : b.activeBreakdown;
        let acc = 0;
        for (const sl of slices) {
          const yBottom = valToY(acc);
          acc += sl.count;
          const yTop = valToY(acc);
          parts.push(
            `<rect x="${bx.toFixed(1)}" y="${yTop.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0.5, yBottom - yTop).toFixed(1)}" fill="${getBarColor(sl.color)}" />`,
          );
        }
      } else {
        const yTop = valToY(v);
        const bh = Math.max(1, valToY(0) - yTop);
        const fill =
          threshold !== null && v > threshold ? alertBarColor : primaryBarColor;
        parts.push(
          `<rect x="${bx.toFixed(1)}" y="${yTop.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="${Math.min(3, bw / 3).toFixed(1)}" fill="${fill}" />`,
        );
      }
    }
  }

  // Threshold line
  if (threshold !== null && threshold > 0 && threshold <= maxY) {
    const ty = valToY(threshold);
    parts.push(
      `<line x1="${padL}" y1="${ty.toFixed(1)}" x2="${padL + plotW}" y2="${ty.toFixed(1)}" stroke="${alertBarColor}" stroke-width="1.5" stroke-dasharray="5 4" />`,
    );
    parts.push(
      `<text x="${padL + plotW - 4}" y="${(ty - 5).toFixed(1)}" text-anchor="end" fill="${alertBarColor}" font-size="11" font-weight="600">Limit: ${threshold}</text>`,
    );
  }

  // Today line
  if (todayXRatio !== null && todayXRatio >= 0 && todayXRatio <= 1) {
    const tx = padL + todayXRatio * plotW;
    parts.push(
      `<line x1="${tx.toFixed(1)}" y1="${padT}" x2="${tx.toFixed(1)}" y2="${padT + plotH}" stroke="${theme.todayLine}" stroke-width="1.5" stroke-dasharray="4 3" />`,
    );
  }

  // X-axis baseline & sparse labels
  parts.push(
    `<line x1="${padL}" y1="${(padT + plotH).toFixed(1)}" x2="${padL + plotW}" y2="${(padT + plotH).toFixed(1)}" stroke="${theme.divider}" stroke-width="1" />`,
  );
  const maxLabels = 12;
  const labelStride = Math.max(1, Math.ceil(analysis.buckets.length / maxLabels));
  for (let i = 0; i < analysis.buckets.length; i += labelStride) {
    const b = analysis.buckets[i];
    const cx = (dayToX(b.startDay) + dayToX(b.endDay)) / 2;
    parts.push(
      `<text x="${cx.toFixed(1)}" y="${(padT + plotH + 22).toFixed(1)}" text-anchor="middle" fill="${theme.textMuted}" font-size="11">${esc(b.shortLabel)}</text>`,
    );
  }

  // Category legend footer when stacked
  if (stacked && analysis.categories.length > 0) {
    let lx = padL;
    const ly = height - 16;
    for (const cat of analysis.categories.slice(0, 8)) {
      parts.push(
        `<rect x="${lx}" y="${ly - 9}" width="10" height="10" rx="2" fill="${getBarColor(cat.color)}" />`,
      );
      parts.push(
        `<text x="${lx + 15}" y="${ly}" fill="${theme.textSecondary}" font-size="11">${esc(cat.label)} (${cat.eventCount})</text>`,
      );
      lx += Math.min(180, (cat.label.length + 6) * 6.8 + 26);
      if (lx > width - padR - 80) break;
    }
  }

  parts.push('</svg>');
  return parts.join('\n');
}
