import {
  addDays,
  epochDayToIso,
  isValidIsoDate,
  maxIso,
  parseIsoToEpochDay,
  pickZoomForDateSpan,
  todayIso,
} from './dates';
import { createItemId, wouldCreateCycleWithMap } from './tree';
import {
  COLOR_TOKENS,
  DEFAULT_SETTINGS,
  isColorToken,
  normalizeHexColor,
  type GanttItem,
  type GanttProject,
  type GroupItem,
  type ItemColor,
  type MilestoneItem,
  type TaskItem,
} from './types';

/**
 * RFC-4180 compliant CSV parser supporting quoted values, escaped double-quotes (""),
 * embedded commas/newlines, BOM removal, and CRLF/LF endings.
 */
export function parseCsvMatrix(source: string): string[][] {
  const text = source.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(field.trim());
      field = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') {
        i += 1;
      }
      currentRow.push(field.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      field = '';
    } else {
      field += ch;
    }
  }

  currentRow.push(field.trim());
  if (currentRow.some((cell) => cell.length > 0)) {
    rows.push(currentRow);
  }

  return rows;
}

type CanonicalColumn =
  | 'id'
  | 'name'
  | 'type'
  | 'group'
  | 'start'
  | 'end'
  | 'date'
  | 'progress'
  | 'color'
  | 'icon'
  | 'assignee'
  | 'dependsOn'
  | 'notes';

const HEADER_ALIASES: Record<string, CanonicalColumn> = {
  id: 'id',
  key: 'id',
  task_id: 'id',
  taskid: 'id',
  slug: 'id',

  name: 'name',
  title: 'name',
  task: 'name',
  task_name: 'name',
  taskname: 'name',
  summary: 'name',
  item: 'name',

  type: 'type',
  kind: 'type',
  item_type: 'type',
  itemtype: 'type',

  group: 'group',
  phase: 'group',
  section: 'group',
  category: 'group',
  workstream: 'group',
  parent: 'group',
  epic: 'group',

  start: 'start',
  start_date: 'start',
  startdate: 'start',
  begin: 'start',
  from: 'start',

  end: 'end',
  end_date: 'end',
  enddate: 'end',
  due: 'end',
  due_date: 'end',
  duedate: 'end',
  finish: 'end',
  to: 'end',

  date: 'date',
  target_date: 'date',
  targetdate: 'date',
  milestone_date: 'date',

  progress: 'progress',
  percent: 'progress',
  percentage: 'progress',
  pct: 'progress',
  completion: 'progress',
  complete: 'progress',
  '%': 'progress',

  color: 'color',
  colour: 'color',
  hex: 'color',

  icon: 'icon',
  charm: 'icon',
  emoji: 'icon',

  assignee: 'assignee',
  owner: 'assignee',
  lead: 'assignee',
  team: 'assignee',
  person: 'assignee',

  depends_on: 'dependsOn',
  dependson: 'dependsOn',
  dependencies: 'dependsOn',
  dependency: 'dependsOn',
  predecessors: 'dependsOn',
  predecessor: 'dependsOn',
  after: 'dependsOn',
  blocked_by: 'dependsOn',
  blockedby: 'dependsOn',

  notes: 'notes',
  note: 'notes',
  description: 'notes',
  details: 'notes',
};

function normalizeHeader(raw: string): CanonicalColumn | null {
  const key = raw
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  return HEADER_ALIASES[key] ?? null;
}

/**
 * Normalize common spreadsheet date formats into canonical YYYY-MM-DD:
 * - YYYY-MM-DD
 * - YYYY/MM/DD
 * - MM/DD/YYYY or M/D/YYYY
 */
export function normalizeCsvDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (isValidIsoDate(trimmed)) return trimmed;

  // YYYY/M/D or YYYY-M-D
  const ymd = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(trimmed);
  if (ymd) {
    const iso = `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
    return isValidIsoDate(iso) ? iso : null;
  }

  // M/D/YYYY
  const mdy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(trimmed);
  if (mdy) {
    const iso = `${mdy[3]}-${mdy[1].padStart(2, '0')}-${mdy[2].padStart(2, '0')}`;
    return isValidIsoDate(iso) ? iso : null;
  }

  // Fallback to native Date parse for strings like "Apr 6, 2026"
  const parsed = Date.parse(trimmed);
  if (!Number.isNaN(parsed)) {
    const d = new Date(parsed);
    const epochDay = Math.floor(
      Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 86_400_000,
    );
    return epochDayToIso(epochDay);
  }

  return null;
}

function normalizeCsvProgress(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const hasPercent = trimmed.endsWith('%');
  const numeric = Number(trimmed.replace(/%$/, '').trim());
  if (Number.isNaN(numeric)) return undefined;
  // Convert decimal spreadsheet percentages like 0.75 -> 75
  const pct = !hasPercent && numeric > 0 && numeric < 1 ? numeric * 100 : numeric;
  return Math.max(0, Math.min(100, Math.round(pct)));
}

function normalizeCsvColor(raw: string): ItemColor | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  if (isColorToken(lower)) return lower;
  const hex = normalizeHexColor(trimmed);
  if (hex) return hex;
  return undefined;
}

function parseDependencyRefs(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  return trimmed
    .split(/[;|,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export interface CsvImportSummary {
  groupCount: number;
  taskCount: number;
  milestoneCount: number;
  dependencyCount: number;
  customColumns: string[];
  warnings: string[];
}

export type CsvImportResult =
  | {
      ok: true;
      project: GanttProject;
      items: GanttItem[];
      summary: CsvImportSummary;
    }
  | { ok: false; error: string };

export function importProjectFromCsv(
  source: string,
  options: { title?: string } = {},
): CsvImportResult {
  const matrix = parseCsvMatrix(source);
  if (matrix.length < 2) {
    return {
      ok: false,
      error: 'CSV must contain a header row and at least one data row.',
    };
  }

  const headerRow = matrix[0];
  const colIndex = new Map<CanonicalColumn, number>();
  const customColEntries: { name: string; index: number }[] = [];

  headerRow.forEach((rawCol, idx) => {
    const trimmedCol = rawCol.trim();
    if (!trimmedCol) return;
    const canonical = normalizeHeader(trimmedCol);
    if (canonical && !colIndex.has(canonical)) {
      colIndex.set(canonical, idx);
    } else if (!canonical) {
      customColEntries.push({ name: trimmedCol, index: idx });
    }
  });

  if (!colIndex.has('name')) {
    return {
      ok: false,
      error: 'Missing required task name column (expected "name", "title", or "task").',
    };
  }

  const getCell = (row: string[], col: CanonicalColumn): string => {
    const idx = colIndex.get(col);
    return idx !== undefined ? (row[idx] ?? '').trim() : '';
  };

  const getCustomMeta = (row: string[]): Record<string, string> | undefined => {
    if (customColEntries.length === 0) return undefined;
    const meta: Record<string, string> = {};
    for (const entry of customColEntries) {
      const val = (row[entry.index] ?? '').trim();
      if (val) meta[entry.name] = val;
    }
    return Object.keys(meta).length > 0 ? meta : undefined;
  };

  const warnings: string[] = [];
  const seenIds = new Set<string>();
  const idLookup = new Map<string, string>(); // raw id or lowercased name -> final item.id
  const pendingDeps: { itemId: string; refs: string[]; rowNum: number }[] = [];

  const rootItems: GanttItem[] = [];
  const groupsByName = new Map<string, GroupItem>();
  const tasksByKey = new Map<string, TaskItem>();

  const makeUniqueId = (preferred: string, prefix: string): string => {
    let candidate = preferred.trim() || createItemId(prefix);
    while (seenIds.has(candidate)) {
      candidate = createItemId(prefix);
    }
    seenIds.add(candidate);
    return candidate;
  };

  let groupCount = 0;
  let taskCount = 0;
  let milestoneCount = 0;
  let minEpochDay = Infinity;
  let maxEpochDay = -Infinity;

  const ensureGroup = (groupName: string, explicitColor?: ItemColor): GroupItem => {
    const key = groupName.toLowerCase();
    const existing = groupsByName.get(key);
    if (existing) {
      if (explicitColor && !existing.color) existing.color = explicitColor;
      return existing;
    }
    const color = explicitColor ?? COLOR_TOKENS[groupCount % COLOR_TOKENS.length];
    const grp: GroupItem = {
      id: makeUniqueId('', 'grp'),
      type: 'group',
      name: groupName,
      color,
      children: [],
    };
    groupCount += 1;
    groupsByName.set(key, grp);
    rootItems.push(grp);
    return grp;
  };

  const fallbackDate = todayIso();

  for (let r = 1; r < matrix.length; r++) {
    const row = matrix[r];
    const rowNum = r + 1;
    const name = getCell(row, 'name');
    if (!name) {
      warnings.push(`Row ${rowNum}: skipped empty name.`);
      continue;
    }

    const rawId = getCell(row, 'id');
    const rawType = getCell(row, 'type').toLowerCase();
    const rawGroup = getCell(row, 'group');
    const rawStart = getCell(row, 'start');
    const rawEnd = getCell(row, 'end');
    const rawDate = getCell(row, 'date');
    const rawProgress = getCell(row, 'progress');
    const rawColor = getCell(row, 'color');
    const icon = getCell(row, 'icon') || undefined;
    const assignee = getCell(row, 'assignee') || undefined;
    const notes = getCell(row, 'notes') || undefined;
    const depRefs = parseDependencyRefs(getCell(row, 'dependsOn'));
    const meta = getCustomMeta(row);

    const color = normalizeCsvColor(rawColor);
    if (rawColor && !color) {
      warnings.push(`Row ${rowNum}: ignored unrecognized color "${rawColor}".`);
    }

    // Explicit Group/Phase row
    if (rawType === 'group' || rawType === 'phase' || rawType === 'section') {
      const grp = ensureGroup(name, color);
      if (icon) grp.icon = icon;
      if (meta) grp.meta = { ...(grp.meta ?? {}), ...meta };
      if (rawId) idLookup.set(rawId.toLowerCase(), grp.id);
      idLookup.set(name.toLowerCase(), grp.id);
      continue;
    }

    const isMilestone =
      rawType === 'milestone' ||
      rawType === 'ms' ||
      (!rawStart && !rawEnd && Boolean(rawDate));

    let createdItem: TaskItem | MilestoneItem;

    if (isMilestone) {
      const dateStr = rawDate || rawEnd || rawStart;
      const parsedDate = normalizeCsvDate(dateStr);
      if (!parsedDate) {
        warnings.push(`Row ${rowNum} ("${name}"): invalid or missing date, defaulted to today.`);
      }
      const id = makeUniqueId(rawId, 'ms');
      const finalDate = parsedDate ?? fallbackDate;
      const dEpoch = parseIsoToEpochDay(finalDate);
      if (dEpoch !== null) {
        if (dEpoch < minEpochDay) minEpochDay = dEpoch;
        if (dEpoch > maxEpochDay) maxEpochDay = dEpoch;
      }
      createdItem = {
        id,
        type: 'milestone',
        name,
        date: finalDate,
        color: color ?? 'rose',
        icon,
        assignee,
        notes,
        meta,
      };
      milestoneCount += 1;
    } else {
      const parsedStart = normalizeCsvDate(rawStart || rawDate);
      const parsedEnd = normalizeCsvDate(rawEnd || rawDate || rawStart);

      if (!parsedStart) {
        warnings.push(`Row ${rowNum} ("${name}"): invalid or missing start date, defaulted to today.`);
      }

      const start = parsedStart ?? fallbackDate;
      let end = parsedEnd ?? addDays(start, 4);
      const sEpoch = parseIsoToEpochDay(start)!;
      const eEpoch = parseIsoToEpochDay(end)!;
      if (eEpoch < sEpoch) {
        warnings.push(
          `Row ${rowNum} ("${name}"): end date preceded start date, clamped to ${start}.`,
        );
        end = maxIso(start, end);
      }
      const effEndEpoch = Math.max(sEpoch, eEpoch);
      if (sEpoch < minEpochDay) minEpochDay = sEpoch;
      if (effEndEpoch > maxEpochDay) maxEpochDay = effEndEpoch;

      const id = makeUniqueId(rawId, 'task');
      createdItem = {
        id,
        type: 'task',
        name,
        start,
        end,
        progress: normalizeCsvProgress(rawProgress) ?? 0,
        color,
        icon,
        assignee,
        notes,
        meta,
      };
      taskCount += 1;
      tasksByKey.set(id.toLowerCase(), createdItem);
      tasksByKey.set(name.toLowerCase(), createdItem);
    }

    if (rawId) idLookup.set(rawId.toLowerCase(), createdItem.id);
    idLookup.set(name.toLowerCase(), createdItem.id);

    if (depRefs.length > 0) {
      pendingDeps.push({ itemId: createdItem.id, refs: depRefs, rowNum });
    }

    // Nest under matching parent task or group/phase
    if (rawGroup) {
      const parentTask = tasksByKey.get(rawGroup.toLowerCase());
      if (parentTask && parentTask.id !== createdItem.id) {
        if (!parentTask.children) parentTask.children = [createdItem];
        else parentTask.children.push(createdItem);
      } else {
        const grp = ensureGroup(rawGroup);
        grp.children.push(createdItem);
      }
    } else {
      rootItems.push(createdItem);
    }
  }

  if (taskCount === 0 && milestoneCount === 0 && groupCount === 0) {
    return {
      ok: false,
      error: 'No valid phases, tasks, or milestones were found in the CSV.',
    };
  }

  // Second pass: resolve dependency references (by ID or exact task/milestone name)
  let dependencyCount = 0;
  const itemById = new Map<string, GanttItem>();
  const indexItems = (list: GanttItem[]) => {
    for (const it of list) {
      if (it.type === 'group') indexItems(it.children);
      else {
        itemById.set(it.id, it);
        if (it.type === 'task' && it.children) indexItems(it.children);
      }
    }
  };
  indexItems(rootItems);

  // Track which nodes already have at least one dependent. If `target.id` has no
  // dependents yet, adding `matchedId -> target.id` (for matchedId !== target.id)
  // cannot form a cycle — avoiding O(E^2) traversals on long forward chains.
  const hasDependents = new Set<string>();

  for (const entry of pendingDeps) {
    const target = itemById.get(entry.itemId);
    if (!target || target.type === 'group') continue;
    const resolvedIds: string[] = [];
    for (const ref of entry.refs) {
      const matchedId = idLookup.get(ref.toLowerCase());
      if (!matchedId) {
        warnings.push(`Row ${entry.rowNum}: dependency "${ref}" not found.`);
        continue;
      }
      if (!itemById.has(matchedId)) {
        warnings.push(`Row ${entry.rowNum}: cannot depend on group "${ref}".`);
        continue;
      }
      if (resolvedIds.includes(matchedId)) continue;
      const isCyclic =
        matchedId === target.id ||
        (hasDependents.has(target.id) &&
          wouldCreateCycleWithMap(itemById, matchedId, target.id));
      if (isCyclic) {
        warnings.push(`Row ${entry.rowNum}: skipped circular dependency on "${ref}".`);
        continue;
      }
      resolvedIds.push(matchedId);
      target.dependsOn = resolvedIds;
      hasDependents.add(matchedId);
      dependencyCount += 1;
    }
  }

  const customColumns = customColEntries.map((c) => c.name);
  const spanDays =
    Number.isFinite(minEpochDay) && Number.isFinite(maxEpochDay)
      ? Math.max(1, maxEpochDay - minEpochDay + 1)
      : 30;
  const autoZoom = pickZoomForDateSpan(spanDays);
  const project: GanttProject = {
    title: options.title?.trim() || 'Imported CSV Roadmap',
    subtitle: 'Imported from CSV spreadsheet',
    settings: {
      ...DEFAULT_SETTINGS,
      zoom: autoZoom,
      visibleColumns: customColumns.slice(0, 3),
    },
    items: rootItems,
  };

  return {
    ok: true,
    project,
    items: rootItems,
    summary: {
      groupCount,
      taskCount,
      milestoneCount,
      dependencyCount,
      customColumns,
      warnings,
    },
  };
}

export function generateSampleCsv(): string {
  const t0 = todayIso();
  const rows = [
    'id,group,type,name,start,end,Status,Voltage,MW,Recall,depends_on',
    `out-1,North 345kV Corridor,task,"Line 3401 Breaker & Relay Maintenance",${addDays(t0, -4)},${addDays(t0, 2)},Approved,345 kV,0,4h,`,
    `out-2,North 345kV Corridor,task,"Substation Alpha Bus 2 Inspection",${addDays(t0, 3)},${addDays(t0, 7)},Pending ISO,345 kV,0,8h,out-1`,
    `ms-1,North 345kV Corridor,milestone,"Corridor Return to Service",${addDays(t0, 8)},${addDays(t0, 8)},Approved,345 kV,0,No recall,out-2`,
    `gen-1,Generation Fleet,task,"Unit 2 Steam Turbine Planned Overhaul",${addDays(t0, 1)},${addDays(t0, 14)},Approved,230 kV,420 MW,No recall,`,
    `gen-2,Generation Fleet,task,"Peaker CT-4 Hot Gas Path Inspection",${addDays(t0, 9)},${addDays(t0, 16)},Pending ISO,138 kV,185 MW,24h,`,
    `gen-3,Generation Fleet,task,"Unit 1 Boiler Tube Forced Outage",${addDays(t0, -1)},${addDays(t0, 4)},Forced,500 kV,610 MW,No recall,`,
  ];
  return rows.join('\n');
}
