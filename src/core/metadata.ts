import { getSwatch } from './themes';
import {
  COLOR_TOKENS,
  type ColorToken,
  type FilterState,
  type FlatRow,
  type GanttItem,
  type GanttProject,
  type ItemColor,
} from './types';

export const ASSIGNEE_FIELD = 'Assignee';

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
    values: Array.from(valueSets.get(name)!).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }),
    ),
  }));

  // Expose built-in Assignee field if not already defined as a custom meta column
  if (hasAnyAssignee && !valueSets.has(ASSIGNEE_FIELD)) {
    result.push({
      name: ASSIGNEE_FIELD,
      values: Array.from(assigneeValues).sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }),
      ),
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
): ((item: GanttItem, inherited: ItemColor) => ItemColor) | undefined {
  const field = project.settings.colorByField;
  if (!field) return undefined;

  const fields = collectMetadataFields(project.items, project.settings.visibleColumns);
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

export function hasActiveFilter(filter?: FilterState): boolean {
  if (!filter) return false;
  if (filter.query.trim().length > 0) return true;
  return Object.values(filter.fields).some((vals) => vals.length > 0);
}

function itemMatchesFilter(item: GanttItem, filter: FilterState): boolean {
  const q = filter.query.trim().toLowerCase();
  if (q) {
    const haystacks: string[] = [item.name];
    if (item.type !== 'group') {
      if (item.assignee) haystacks.push(item.assignee);
      if (item.notes) haystacks.push(item.notes);
    }
    if (item.meta) {
      for (const [k, v] of Object.entries(item.meta)) {
        haystacks.push(k, v);
      }
    }
    const matchedQuery = haystacks.some((h) => h.toLowerCase().includes(q));
    if (!matchedQuery) return false;
  }

  for (const [field, allowed] of Object.entries(filter.fields)) {
    if (!allowed || allowed.length === 0) continue;
    const val = getItemFieldValue(item, field);
    if (!val || !allowed.includes(val)) {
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
  const activeFilter: FilterState = filter;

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
        } else if (itemMatchesFilter(itemWithInheritedMeta, activeFilter)) {
          matchedLeafCount += 1;
          kept.push({ ...item, children: [] });
        }
        continue;
      }

      if (itemMatchesFilter(itemWithInheritedMeta, activeFilter)) {
        matchedLeafCount += 1;
        kept.push(item);
      }
    }
    return kept;
  }

  const pruned = prune(items);
  return { items: pruned, totalLeafCount, matchedLeafCount };
}

export interface LegendEntry {
  label: string;
  color: string;
  icon?: string;
}

export function buildLegendEntries(
  rows: FlatRow[],
  project: GanttProject,
): { title?: string; entries: LegendEntry[] } {
  const { settings } = project;
  const colorByField = settings.colorByField;

  if (colorByField) {
    const fields = collectMetadataFields(project.items, settings.visibleColumns);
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
