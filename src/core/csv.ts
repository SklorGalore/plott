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

export type CanonicalColumn =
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

export type CsvColumnRole = CanonicalColumn | 'meta' | 'ignore';

export type CsvMatchConfidence = 'exact' | 'inferred' | 'meta';

export interface CsvColumnInference {
  index: number;
  header: string;
  role: CsvColumnRole;
  confidence: CsvMatchConfidence;
  samples: string[];
}

export interface CsvFieldOption {
  role: CanonicalColumn;
  label: string;
  required?: boolean;
  group: 'core' | 'optional';
}

export const CSV_FIELD_OPTIONS: readonly CsvFieldOption[] = [
  { role: 'name', label: 'Task / Item Name', required: true, group: 'core' },
  { role: 'start', label: 'Start Date', group: 'core' },
  { role: 'end', label: 'End Date', group: 'core' },
  { role: 'date', label: 'Milestone / Single Date', group: 'core' },
  { role: 'group', label: 'Phase / Group', group: 'core' },
  { role: 'type', label: 'Item Type (task / milestone / group)', group: 'core' },
  { role: 'id', label: 'Unique ID', group: 'core' },
  { role: 'progress', label: 'Progress (%)', group: 'optional' },
  { role: 'assignee', label: 'Assignee / Owner', group: 'optional' },
  { role: 'dependsOn', label: 'Depends On (Predecessors)', group: 'optional' },
  { role: 'color', label: 'Bar Color', group: 'optional' },
  { role: 'icon', label: 'Charm / Icon', group: 'optional' },
  { role: 'notes', label: 'Notes / Description', group: 'optional' },
] as const;

const HEADER_ALIASES: Record<string, CanonicalColumn> = {
  id: 'id',
  key: 'id',
  task_id: 'id',
  taskid: 'id',
  item_id: 'id',
  itemid: 'id',
  record_id: 'id',
  slug: 'id',
  code: 'id',

  name: 'name',
  title: 'name',
  task: 'name',
  task_name: 'name',
  taskname: 'name',
  activity: 'name',
  activity_name: 'name',
  deliverable: 'name',
  work_item: 'name',
  work_package: 'name',
  subject: 'name',
  summary: 'name',
  item: 'name',
  item_name: 'name',

  type: 'type',
  kind: 'type',
  item_type: 'type',
  itemtype: 'type',
  row_type: 'type',

  group: 'group',
  phase: 'group',
  section: 'group',
  category: 'group',
  workstream: 'group',
  parent: 'group',
  parent_task: 'group',
  epic: 'group',
  program: 'group',
  project: 'group',
  corridor: 'group',
  wbs: 'group',

  start: 'start',
  start_date: 'start',
  startdate: 'start',
  start_dt: 'start',
  planned_start: 'start',
  scheduled_start: 'start',
  actual_start: 'start',
  begin: 'start',
  begin_date: 'start',
  from: 'start',
  from_date: 'start',

  end: 'end',
  end_date: 'end',
  enddate: 'end',
  end_dt: 'end',
  planned_end: 'end',
  scheduled_end: 'end',
  actual_end: 'end',
  due: 'end',
  due_date: 'end',
  duedate: 'end',
  finish: 'end',
  finish_date: 'end',
  completion_date: 'end',
  to: 'end',
  to_date: 'end',

  date: 'date',
  target_date: 'date',
  targetdate: 'date',
  milestone_date: 'date',
  event_date: 'date',

  progress: 'progress',
  percent: 'progress',
  percentage: 'progress',
  pct: 'progress',
  pct_complete: 'progress',
  percent_complete: 'progress',
  completion: 'progress',
  complete: 'progress',
  '%': 'progress',
  '%_complete': 'progress',

  color: 'color',
  colour: 'color',
  hex: 'color',

  icon: 'icon',
  charm: 'icon',
  emoji: 'icon',

  assignee: 'assignee',
  assigned_to: 'assignee',
  owner: 'assignee',
  lead: 'assignee',
  team: 'assignee',
  crew: 'assignee',
  person: 'assignee',
  resource: 'assignee',
  responsible: 'assignee',

  depends_on: 'dependsOn',
  dependson: 'dependsOn',
  dependencies: 'dependsOn',
  dependency: 'dependsOn',
  predecessors: 'dependsOn',
  predecessor: 'dependsOn',
  predecessor_ids: 'dependsOn',
  after: 'dependsOn',
  blocked_by: 'dependsOn',
  blockedby: 'dependsOn',

  notes: 'notes',
  note: 'notes',
  description: 'notes',
  details: 'notes',
  comments: 'notes',
  comment: 'notes',
  remarks: 'notes',
};

function normalizeHeaderKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9%]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function normalizeHeader(raw: string): CanonicalColumn | null {
  const simple = raw
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (HEADER_ALIASES[simple]) return HEADER_ALIASES[simple];
  const cleaned = normalizeHeaderKey(raw);
  return HEADER_ALIASES[cleaned] ?? null;
}

const FUZZY_HEADER_RULES: { role: CanonicalColumn; pattern: RegExp }[] = [
  { role: 'start', pattern: /(^|_)(start|begin|commence|from|kickoff|open)(_|$)/ },
  { role: 'end', pattern: /(^|_)(end|finish|due|stop|close|return|complete_date|to)(_|$)/ },
  { role: 'date', pattern: /(^|_)(target_date|milestone_date|event_date|date)(_|$)/ },
  { role: 'name', pattern: /(^|_)(name|title|task|activity|deliverable|subject|work_item|work_package|label|event)(_|$)/ },
  { role: 'group', pattern: /(^|_)(group|phase|workstream|section|corridor|program|epic|category|parent|wbs)(_|$)/ },
  { role: 'dependsOn', pattern: /(^|_)(depend|depends|dependency|dependencies|predecessor|predecessors|blocked)(_|$)/ },
  { role: 'progress', pattern: /(^|_)(progress|percent|pct|completion)(_|$)/ },
  { role: 'assignee', pattern: /(^|_)(assign|assignee|owner|lead|crew|team|resource|responsible)(_|$)/ },
  { role: 'notes', pattern: /(^|_)(note|notes|desc|description|detail|details|comment|comments|remark|remarks)(_|$)/ },
  { role: 'color', pattern: /(^|_)(color|colour|hex)(_|$)/ },
  { role: 'icon', pattern: /(^|_)(icon|charm|emoji)(_|$)/ },
  { role: 'type', pattern: /(^|_)(item_type|row_type|kind)(_|$)/ },
];

const STRICT_TEXT_DATE_RE =
  /^(?:\d{4}[/-]\d{1,2}[/-]\d{1,2}|\d{1,2}[/-]\d{1,2}[/-]\d{4}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s.-]+\d{1,2},?[\s.-]+\d{4}|\d{1,2}[\s.-]+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s.-]+\d{4})$/i;

function isStrictDateSample(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || !STRICT_TEXT_DATE_RE.test(trimmed)) return false;
  return normalizeCsvDate(trimmed) !== null;
}

/**
 * Inspect CSV headers and sample data rows to automatically infer column roles:
 * 1. Exact header alias match (confidence: 'exact')
 * 2. Fuzzy token match for remaining unclaimed canonical fields (confidence: 'inferred')
 * 3. Value-based date sniffing when no date columns matched by header (confidence: 'inferred')
 * All remaining columns default to 'meta' (preserved as custom metadata columns).
 */
export function inferCsvColumnMapping(matrix: string[][]): CsvColumnInference[] {
  if (matrix.length === 0) return [];
  const headerRow = matrix[0];
  const sampleLimit = Math.min(matrix.length, 15);

  const inferences: CsvColumnInference[] = headerRow.map((rawCol, idx) => {
    const samples: string[] = [];
    for (let r = 1; r < sampleLimit && samples.length < 3; r++) {
      const val = (matrix[r]?.[idx] ?? '').trim();
      if (val && !samples.includes(val)) samples.push(val);
    }
    return {
      index: idx,
      header: rawCol.trim() || `Column ${idx + 1}`,
      role: 'meta',
      confidence: 'meta',
      samples,
    };
  });

  const claimed = new Set<CanonicalColumn>();

  // Pass 1: exact alias matches
  for (let i = 0; i < headerRow.length; i++) {
    const trimmed = headerRow[i].trim();
    if (!trimmed) {
      inferences[i].role = 'ignore';
      continue;
    }
    const exact = normalizeHeader(trimmed);
    if (exact && !claimed.has(exact)) {
      inferences[i].role = exact;
      inferences[i].confidence = 'exact';
      claimed.add(exact);
    }
  }

  // Pass 2: fuzzy token matches for still-unclaimed canonical fields
  for (let i = 0; i < headerRow.length; i++) {
    if (inferences[i].role !== 'meta') continue;
    const key = normalizeHeaderKey(headerRow[i]);
    if (!key) continue;
    for (const rule of FUZZY_HEADER_RULES) {
      if (claimed.has(rule.role)) continue;
      if (rule.pattern.test(key)) {
        inferences[i].role = rule.role;
        inferences[i].confidence = 'inferred';
        claimed.add(rule.role);
        break;
      }
    }
  }

  // Pass 3: value-based date sniffing if NO date columns matched at all
  if (!claimed.has('start') && !claimed.has('end') && !claimed.has('date')) {
    const dateColIndices: number[] = [];
    for (let i = 0; i < headerRow.length; i++) {
      if (inferences[i].role !== 'meta') continue;
      let nonEmpty = 0;
      let dateLike = 0;
      for (let r = 1; r < sampleLimit; r++) {
        const val = (matrix[r]?.[i] ?? '').trim();
        if (!val) continue;
        nonEmpty += 1;
        if (isStrictDateSample(val)) dateLike += 1;
      }
      if (nonEmpty > 0 && dateLike / nonEmpty >= 0.6) {
        dateColIndices.push(i);
      }
    }
    if (dateColIndices.length >= 2) {
      inferences[dateColIndices[0]].role = 'start';
      inferences[dateColIndices[0]].confidence = 'inferred';
      claimed.add('start');
      inferences[dateColIndices[1]].role = 'end';
      inferences[dateColIndices[1]].confidence = 'inferred';
      claimed.add('end');
    } else if (dateColIndices.length === 1) {
      inferences[dateColIndices[0]].role = 'start';
      inferences[dateColIndices[0]].confidence = 'inferred';
      claimed.add('start');
    }
  }

  return inferences;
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

export interface CsvImportOptions {
  title?: string;
  /** Optional explicit per-column role mapping indexed by header column position */
  columnMapping?: CsvColumnRole[];
}

export function importProjectFromCsvMatrix(
  matrix: string[][],
  options: CsvImportOptions = {},
): CsvImportResult {
  if (matrix.length < 2) {
    return {
      ok: false,
      error: 'CSV must contain a header row and at least one data row.',
    };
  }

  const headerRow = matrix[0];
  const colIndex = new Map<CanonicalColumn, number>();
  const customColEntries: { name: string; index: number }[] = [];

  if (options.columnMapping) {
    headerRow.forEach((rawCol, idx) => {
      const role = options.columnMapping?.[idx] ?? 'meta';
      const trimmedCol = rawCol.trim() || `Column ${idx + 1}`;
      if (role === 'ignore') return;
      if (role === 'meta') {
        if (rawCol.trim()) {
          customColEntries.push({ name: trimmedCol, index: idx });
        }
        return;
      }
      if (!colIndex.has(role)) {
        colIndex.set(role, idx);
      }
    });
  } else {
    const inferred = inferCsvColumnMapping(matrix);
    for (const col of inferred) {
      if (col.role === 'ignore') continue;
      if (col.role === 'meta') {
        if (headerRow[col.index]?.trim()) {
          customColEntries.push({ name: col.header, index: col.index });
        }
      } else if (!colIndex.has(col.role)) {
        colIndex.set(col.role, col.index);
      }
    }
  }

  if (!colIndex.has('name')) {
    return {
      ok: false,
      error:
        'Missing required task name column. Map one of your CSV columns to "Task / Item Name".',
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

export function importProjectFromCsv(
  source: string,
  options: CsvImportOptions = {},
): CsvImportResult {
  const matrix = parseCsvMatrix(source);
  return importProjectFromCsvMatrix(matrix, options);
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
