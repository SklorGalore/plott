import { isValidIsoDate, parseIsoToEpochDay } from './dates';
import { getSwatch } from './themes';
import {
  COLOR_TOKENS,
  type ColorToken,
  type DateRangeFilter,
  type FilterState,
  type FlatRow,
  type GanttItem,
  type GanttProject,
  type ItemColor,
  type SortDirection,
  type SortState,
} from './types';

export const ASSIGNEE_FIELD = 'Assignee';
export const SORT_COL_NAME = '__name__';
export const SORT_COL_START = '__start__';

const NATURAL_COLLATOR = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

export interface MetadataFieldInfo {
  name: string;
  values: string[];
  isBuiltIn?: boolean;
}

/**
 * Retrieve the string value of any metadata field (or the built-in "Assignee" field)
 * for a given Gantt item.
 */
export function getItemFieldValue(item: GanttItem, field: string): string | undefined {
  const metaVal = item.meta?.[field];
  if (metaVal !== undefined && metaVal.trim() !== '') {
    return metaVal.trim();
  }
  if (field === ASSIGNEE_FIELD && item.type !== 'group' && item.assignee?.trim()) {
    return item.assignee.trim();
  }
  return undefined;
}

/**
 * Discover all metadata fields present across the project (plus visibleColumns
 * and built-in Assignee when assignees exist), along with their distinct values.
 */
export function collectMetadataFields(
  items: GanttItem[],
  extraKnownColumns: string[] = [],
): MetadataFieldInfo[] {
  const valueSets = new Map<string, Set<string>>();
  const orderedKeys: string[] = [];

  const ensureKey = (key: string) => {
    if (!valueSets.has(key)) {
      valueSets.set(key, new Set());
      orderedKeys.push(key);
    }
    return valueSets.get(key)!;
  };

  for (const col of extraKnownColumns) {
    if (col.trim()) ensureKey(col.trim());
  }

  let hasAnyAssignee = false;
  const assigneeValues = new Set<string>();

  function walk(list: GanttItem[]) {
    for (const item of list) {
      if (item.meta) {
        for (const [k, v] of Object.entries(item.meta)) {
          const cleanKey = k.trim();
          if (!cleanKey) continue;
          const set = ensureKey(cleanKey);
          if (v && v.trim()) set.add(v.trim());
        }
      }
      if (item.type !== 'group' && item.assignee && item.assignee.trim()) {
        hasAnyAssignee = true;
        assigneeValues.add(item.assignee.trim());
      }
      if (item.type === 'group') walk(item.children);
      else if (item.type === 'task' && item.children) walk(item.children);
    }
  }

  walk(items);

  const result: MetadataFieldInfo[] = orderedKeys.map((name) => ({
    name,
    values: Array.from(valueSets.get(name)!).sort(NATURAL_COLLATOR.compare),
  }));

  // Expose built-in Assignee field if not already defined as a custom meta column
  if (hasAnyAssignee && !valueSets.has(ASSIGNEE_FIELD)) {
    result.push({
      name: ASSIGNEE_FIELD,
      values: Array.from(assigneeValues).sort(NATURAL_COLLATOR.compare),
      isBuiltIn: true,
    });
  }

  return result;
}

/**
 * Semantic default color hints for common outage / engineering / status labels,
 * falling back to deterministic cycling across COLOR_TOKENS.
 */
function inferSemanticColorToken(value: string, index: number): ColorToken {
  const lower = value.toLowerCase();
  if (
    /\b(forced|emergency|outage|critical|blocked|overdue|high risk|fail|red)\b/.test(lower)
  ) {
    return 'rose';
  }
  if (
    /\b(pending|requested|review|at risk|hold|derate|partial|medium|warn|amber)\b/.test(lower)
  ) {
    return 'amber';
  }
  if (
    /\b(approved|scheduled|confirmed|complete|completed|done|active|ok|green)\b/.test(lower)
  ) {
    return 'emerald';
  }
  if (/\b(planned|draft|proposed|normal|standard)\b/.test(lower)) {
    return 'indigo';
  }
  if (/\b(500\s*kv|765\s*kv)\b/.test(lower)) return 'rose';
  if (/\b(345\s*kv)\b/.test(lower)) return 'indigo';
  if (/\b(230\s*kv)\b/.test(lower)) return 'teal';
  if (/\b(138\s*kv|115\s*kv)\b/.test(lower)) return 'amber';

  return COLOR_TOKENS[index % COLOR_TOKENS.length];
}

/**
 * Build a complete value -> ItemColor lookup map for a given metadata field,
 * honoring explicit user overrides in settings.colorFieldMap.
 */
export function buildFieldColorMapping(
  field: string,
  values: string[],
  colorFieldMap: Record<string, Record<string, ItemColor>> = {},
): Record<string, ItemColor> {
  const overrides = colorFieldMap[field] ?? {};
  const usedDefaultTokens = new Set<ColorToken>();
  const mapping: Record<string, ItemColor> = {};

  // First honor explicit overrides
  for (const val of values) {
    if (overrides[val]) {
      mapping[val] = overrides[val];
    }
  }

  // Assign deterministic, collision-avoiding tokens to remaining values
  let fallbackIdx = 0;
  for (let i = 0; i < values.length; i++) {
    const val = values[i];
    if (mapping[val]) continue;
    let candidate = inferSemanticColorToken(val, i);
    if (usedDefaultTokens.has(candidate) && usedDefaultTokens.size < COLOR_TOKENS.length) {
      while (usedDefaultTokens.has(COLOR_TOKENS[fallbackIdx % COLOR_TOKENS.length])) {
        fallbackIdx += 1;
      }
      candidate = COLOR_TOKENS[fallbackIdx % COLOR_TOKENS.length];
    }
    usedDefaultTokens.add(candidate);
    mapping[val] = candidate;
  }

  return mapping;
}

export function createColorResolver(
  project: GanttProject,
  precomputedFields?: MetadataFieldInfo[],
): ((item: GanttItem, inherited: ItemColor) => ItemColor) | undefined {
  const field = project.settings.colorByField;
  if (!field) return undefined;

  const fields =
    precomputedFields ??
    collectMetadataFields(project.items, project.settings.visibleColumns);
  const info = fields.find((f) => f.name === field);
  const mapping = buildFieldColorMapping(
    field,
    info?.values ?? [],
    project.settings.colorFieldMap,
  );

  return (item: GanttItem, inherited: ItemColor): ItemColor => {
    const val = getItemFieldValue(item, field);
    if (val && mapping[val]) return mapping[val];
    if (item.type === 'group') return item.color ?? inherited;
    return 'slate';
  };
}

export function getFieldValueIcon(
  project: GanttProject,
  field: string,
  value: string | undefined,
): string | undefined {
  if (!value) return undefined;
  return project.settings.iconFieldMap?.[field]?.[value];
}

export function createIconResolver(
  project: GanttProject,
): (item: GanttItem) => string | undefined {
  const activeField = project.settings.colorByField;
  const iconFieldMap = project.settings.iconFieldMap ?? {};

  return (item: GanttItem): string | undefined => {
    if (item.icon && item.icon.trim()) return item.icon.trim();
    if (activeField && iconFieldMap[activeField]) {
      const val = getItemFieldValue(item, activeField);
      if (val && iconFieldMap[activeField][val]) {
        return iconFieldMap[activeField][val];
      }
    }
    // Check any visible column that has an explicit value icon mapped
    for (const col of project.settings.visibleColumns ?? []) {
      const colMap = iconFieldMap[col];
      if (!colMap) continue;
      const val = getItemFieldValue(item, col);
      if (val && colMap[val]) return colMap[val];
    }
    return undefined;
  };
}

export interface NormalizedDateRange {
  start: string | null;
  end: string | null;
  hideOutside: boolean;
}

export function normalizeDateRange(dateRange?: DateRangeFilter): NormalizedDateRange {
  const rawStart = dateRange?.start?.trim() || null;
  const rawEnd = dateRange?.end?.trim() || null;
  const start = rawStart && isValidIsoDate(rawStart) ? rawStart : null;
  let end = rawEnd && isValidIsoDate(rawEnd) ? rawEnd : null;
  if (start && end && end < start) {
    end = start;
  }
  return {
    start,
    end,
    hideOutside: dateRange?.hideOutside !== false,
  };
}

export function hasActiveDateRange(dateRange?: DateRangeFilter): boolean {
  const norm = normalizeDateRange(dateRange);
  return norm.start !== null || norm.end !== null;
}

export function hasActiveFilter(filter?: FilterState): boolean {
  if (!filter) return false;
  if (filter.query.trim().length > 0) return true;
  if (hasActiveDateRange(filter.dateRange)) return true;
  return Object.values(filter.fields).some((vals) => vals.length > 0);
}

interface PreparedFilter {
  query: string;
  fieldEntries: [string, Set<string>][];
  dateStart: string | null;
  dateEnd: string | null;
}

function prepareFilter(filter: FilterState): PreparedFilter {
  const query = filter.query.trim().toLowerCase();
  const fieldEntries: [string, Set<string>][] = [];
  for (const [field, allowed] of Object.entries(filter.fields)) {
    if (allowed && allowed.length > 0) {
      fieldEntries.push([field, new Set(allowed)]);
    }
  }
  const range = normalizeDateRange(filter.dateRange);
  const filterByDate = range.hideOutside && (range.start !== null || range.end !== null);
  return {
    query,
    fieldEntries,
    dateStart: filterByDate ? range.start : null,
    dateEnd: filterByDate ? range.end : null,
  };
}

function itemMatchesPreparedFilter(item: GanttItem, prepared: PreparedFilter): boolean {
  const { query: q, fieldEntries, dateStart, dateEnd } = prepared;
  if (dateStart !== null || dateEnd !== null) {
    if (item.type === 'milestone') {
      if (dateStart !== null && item.date < dateStart) return false;
      if (dateEnd !== null && item.date > dateEnd) return false;
    } else if (item.type === 'task') {
      // Overlap check: task [start, end] overlaps [dateStart, dateEnd]
      if (dateStart !== null && item.end < dateStart) return false;
      if (dateEnd !== null && item.start > dateEnd) return false;
    }
  }

  if (q) {
    let matchedQuery = item.name.toLowerCase().includes(q);
    if (!matchedQuery && item.type !== 'group') {
      if (item.assignee && item.assignee.toLowerCase().includes(q)) matchedQuery = true;
      else if (item.notes && item.notes.toLowerCase().includes(q)) matchedQuery = true;
    }
    if (!matchedQuery && item.meta) {
      for (const [k, v] of Object.entries(item.meta)) {
        if (k.toLowerCase().includes(q) || v.toLowerCase().includes(q)) {
          matchedQuery = true;
          break;
        }
      }
    }
    if (!matchedQuery) return false;
  }

  for (let i = 0; i < fieldEntries.length; i++) {
    const [field, allowedSet] = fieldEntries[i];
    const val = getItemFieldValue(item, field);
    if (!val || !allowedSet.has(val)) {
      return false;
    }
  }

  return true;
}

export interface FilteredTreeResult {
  items: GanttItem[];
  totalLeafCount: number;
  matchedLeafCount: number;
}

/**
 * Filters tasks and milestones while preserving their ancestor phases/groups
 * so hierarchy and summary bars stay intact.
 */
export function filterProjectItems(
  items: GanttItem[],
  filter?: FilterState,
): FilteredTreeResult {
  let totalLeafCount = 0;
  let matchedLeafCount = 0;
  const active = hasActiveFilter(filter);

  function countAllLeaves(list: GanttItem[]) {
    for (const item of list) {
      if (item.type === 'group') {
        countAllLeaves(item.children);
      } else if (item.type === 'task' && item.children && item.children.length > 0) {
        countAllLeaves(item.children);
      } else {
        totalLeafCount += 1;
      }
    }
  }

  countAllLeaves(items);

  if (!active || !filter) {
    return { items, totalLeafCount, matchedLeafCount: totalLeafCount };
  }
  const preparedFilter = prepareFilter(filter);
  const needsPrune =
    preparedFilter.query.length > 0 ||
    preparedFilter.fieldEntries.length > 0 ||
    preparedFilter.dateStart !== null ||
    preparedFilter.dateEnd !== null;
  if (!needsPrune) {
    return { items, totalLeafCount, matchedLeafCount: totalLeafCount };
  }

  function prune(list: GanttItem[], inheritedMeta?: Record<string, string>): GanttItem[] {
    const kept: GanttItem[] = [];
    for (const item of list) {
      const mergedMeta =
        inheritedMeta || item.meta
          ? { ...(inheritedMeta ?? {}), ...(item.meta ?? {}) }
          : undefined;
      const itemWithInheritedMeta: GanttItem = mergedMeta
        ? { ...item, meta: mergedMeta }
        : item;

      if (item.type === 'group') {
        const filteredChildren = prune(item.children, mergedMeta);
        if (filteredChildren.length > 0) {
          kept.push({ ...item, children: filteredChildren });
        }
        continue;
      }

      if (item.type === 'task' && item.children && item.children.length > 0) {
        const filteredChildren = prune(item.children, mergedMeta);
        if (filteredChildren.length > 0) {
          kept.push({ ...item, children: filteredChildren });
        } else if (itemMatchesPreparedFilter(itemWithInheritedMeta, preparedFilter)) {
          matchedLeafCount += 1;
          kept.push({ ...item, children: [] });
        }
        continue;
      }

      if (itemMatchesPreparedFilter(itemWithInheritedMeta, preparedFilter)) {
        matchedLeafCount += 1;
        kept.push(item);
      }
    }
    return kept;
  }

  const pruned = prune(items);
  return { items: pruned, totalLeafCount, matchedLeafCount };
}

function isEmptySortValue(val: string | undefined | null): boolean {
  if (!val) return true;
  const trimmed = val.trim();
  return trimmed === '' || trimmed === '—' || trimmed === '-' || trimmed === '–';
}

function parseLeadingNumber(val: string): number | null {
  const match = /^\s*([+-]?\d[\d,]*(?:\.\d+)?)\s*(?:[a-zA-Z%°/]*)\s*$/.exec(val);
  if (!match) return null;
  const n = Number(match[1].replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

/**
 * Smart value comparator:
 * - Empty / "—" values always sink to the bottom regardless of asc/desc direction
 * - Unit-suffixed numbers (e.g. "1150 MW", "500 kV", "24h") sort numerically
 * - Everything else uses natural case-insensitive localeCompare
 */
export function compareSortValues(
  a: string | undefined,
  b: string | undefined,
  direction: SortDirection,
): number {
  const aEmpty = isEmptySortValue(a);
  const bEmpty = isEmptySortValue(b);
  if (aEmpty && bEmpty) return 0;
  if (aEmpty) return 1;
  if (bEmpty) return -1;

  const mult = direction === 'asc' ? 1 : -1;
  const aStr = a!.trim();
  const bStr = b!.trim();

  const aNum = parseLeadingNumber(aStr);
  const bNum = parseLeadingNumber(bStr);
  if (aNum !== null && bNum !== null && aNum !== bNum) {
    return (aNum - bNum) * mult;
  }

  return NATURAL_COLLATOR.compare(aStr, bStr) * mult;
}

function earliestEpochDayMemo(
  item: GanttItem,
  cache: Map<string, number | null>,
): number | null {
  const cached = cache.get(item.id);
  if (cached !== undefined) return cached;
  let result: number | null = null;
  if (item.type === 'milestone') {
    result = parseIsoToEpochDay(item.date);
  } else if (item.type === 'task') {
    let min = parseIsoToEpochDay(item.start);
    if (item.children) {
      for (const c of item.children) {
        const cd = earliestEpochDayMemo(c, cache);
        if (cd !== null && (min === null || cd < min)) min = cd;
      }
    }
    result = min;
  } else {
    let min: number | null = null;
    for (const c of item.children) {
      const cd = earliestEpochDayMemo(c, cache);
      if (cd !== null && (min === null || cd < min)) min = cd;
    }
    result = min;
  }
  cache.set(item.id, result);
  return result;
}

interface SortKeyEntry {
  item: GanttItem;
  empty: boolean;
  str: string;
  num: number | null;
  earliest: number | null;
}

/**
 * Hierarchy-preserving sort:
 * - Sorts children within every group/parent task by the active column.
 * - Sorts groups themselves when sorting by Name, Start, or when groups have values for that column.
 */
export function sortProjectItems(
  items: GanttItem[],
  sort?: SortState | null,
): GanttItem[] {
  if (!sort) return items;
  const { column, direction } = sort;
  const mult = direction === 'asc' ? 1 : -1;
  const earliestCache = new Map<string, number | null>();

  function sortList(list: GanttItem[]): GanttItem[] {
    // First recursively sort children
    const withSortedChildren = list.map((item): GanttItem => {
      if (item.type === 'group') {
        return { ...item, children: sortList(item.children) };
      }
      if (item.type === 'task' && item.children && item.children.length > 0) {
        return { ...item, children: sortList(item.children) };
      }
      return item;
    });

    if (withSortedChildren.length <= 1) return withSortedChildren;

    // If every item in this level is a group and we're sorting by a custom metadata field
    // that no group itself defines, keep groups in their original order so corridors stay stable.
    const allGroups = withSortedChildren.every((it) => it.type === 'group');
    if (
      allGroups &&
      column !== SORT_COL_NAME &&
      column !== SORT_COL_START &&
      !withSortedChildren.some((g) => !isEmptySortValue(getItemFieldValue(g, column)))
    ) {
      return withSortedChildren;
    }

    // Schwartzian transform: precompute sort keys once per item
    const decorated: SortKeyEntry[] = withSortedChildren.map((item) => {
      if (column === SORT_COL_NAME) {
        const str = item.name.trim();
        const empty = isEmptySortValue(str);
        return {
          item,
          empty,
          str,
          num: empty ? null : parseLeadingNumber(str),
          earliest: null,
        };
      }
      if (column === SORT_COL_START) {
        return {
          item,
          empty: false,
          str: item.name,
          num: null,
          earliest: earliestEpochDayMemo(item, earliestCache),
        };
      }
      const raw = getItemFieldValue(item, column);
      const empty = isEmptySortValue(raw);
      const str = empty ? '' : raw!.trim();
      return {
        item,
        empty,
        str,
        num: empty ? null : parseLeadingNumber(str),
        earliest: earliestEpochDayMemo(item, earliestCache),
      };
    });

    decorated.sort((a, b) => {
      if (column === SORT_COL_START) {
        const ad = a.earliest;
        const bd = b.earliest;
        if (ad === null && bd === null) return 0;
        if (ad === null) return 1;
        if (bd === null) return -1;
        if (ad !== bd) return (ad - bd) * mult;
        return NATURAL_COLLATOR.compare(a.item.name, b.item.name);
      }

      if (a.empty !== b.empty) return a.empty ? 1 : -1;
      if (!a.empty) {
        if (a.num !== null && b.num !== null && a.num !== b.num) {
          return (a.num - b.num) * mult;
        }
        const cmp = NATURAL_COLLATOR.compare(a.str, b.str) * mult;
        if (cmp !== 0) return cmp;
      }

      if (column === SORT_COL_NAME) return 0;

      // Stable tie-breaker by start date then name
      const ad = a.earliest;
      const bd = b.earliest;
      if (ad !== null && bd !== null && ad !== bd) return ad - bd;
      return NATURAL_COLLATOR.compare(a.item.name, b.item.name);
    });

    return decorated.map((d) => d.item);
  }

  return sortList(items);
}

export interface LegendEntry {
  label: string;
  color: string;
  icon?: string;
}

export function buildLegendEntries(
  rows: FlatRow[],
  project: GanttProject,
  precomputedFields?: MetadataFieldInfo[],
): { title?: string; entries: LegendEntry[] } {
  const { settings } = project;
  const colorByField = settings.colorByField;

  if (colorByField) {
    const fields =
      precomputedFields ??
      collectMetadataFields(project.items, settings.visibleColumns);
    const info = fields.find((f) => f.name === colorByField);
    const mapping = buildFieldColorMapping(
      colorByField,
      info?.values ?? [],
      settings.colorFieldMap,
    );

    const seenValues = new Set<string>();
    const entries: LegendEntry[] = [];
    for (const row of rows) {
      if (row.item.type === 'group') continue;
      const val = getItemFieldValue(row.item, colorByField);
      if (!val || seenValues.has(val)) continue;
      seenValues.add(val);
      const colorTokenOrHex = mapping[val] ?? 'slate';
      const sw = getSwatch(settings.palette, colorTokenOrHex, settings.theme);
      const icon = settings.iconFieldMap?.[colorByField]?.[val];
      entries.push({ label: val, color: sw.bar, icon });
    }
    return { title: colorByField, entries };
  }

  const seen = new Set<string>();
  const entries: LegendEntry[] = [];
  for (const row of rows) {
    if (seen.has(row.resolvedColor)) continue;
    seen.add(row.resolvedColor);
    const sw = getSwatch(settings.palette, row.resolvedColor, settings.theme);
    entries.push({ label: sw.label, color: sw.bar });
  }
  return { entries };
}
