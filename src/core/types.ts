export type ZoomLevel = 'day' | 'week' | 'month' | 'quarter' | 'year' | 'decade';
export type ThemeMode = 'light' | 'dark';
export type PaletteId = 'editorial' | 'nordic' | 'monochrome' | 'studio';
export type Density = 'comfortable' | 'compact' | 'dense';

export type ColorToken =
  | 'indigo'
  | 'teal'
  | 'amber'
  | 'rose'
  | 'violet'
  | 'slate'
  | 'emerald'
  | 'coral';

export const COLOR_TOKENS: readonly ColorToken[] = [
  'indigo',
  'teal',
  'amber',
  'rose',
  'violet',
  'emerald',
  'coral',
  'slate',
] as const;

/** Either a curated palette token or a custom hex color (#RGB or #RRGGBB) */
export type ItemColor = ColorToken | `#${string}`;

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function isColorToken(val: string): val is ColorToken {
  return (COLOR_TOKENS as readonly string[]).includes(val);
}

export function isHexColor(val: string): val is `#${string}` {
  return HEX_COLOR_RE.test(val.trim());
}

export function normalizeHexColor(val: string): `#${string}` | null {
  const trimmed = val.trim();
  if (!HEX_COLOR_RE.test(trimmed)) return null;
  if (trimmed.length === 4) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase() as `#${string}`;
  }
  return trimmed.toUpperCase() as `#${string}`;
}

export function isValidItemColor(val: string): val is ItemColor {
  return isColorToken(val) || isHexColor(val);
}

export interface ProjectSettings {
  theme: ThemeMode;
  palette: PaletteId;
  zoom: ZoomLevel;
  density: Density;
  showWeekends: boolean;
  showToday: boolean;
  showProgress: boolean;
  showAssignees: boolean;
  showDependencies: boolean;
  showLegend: boolean;
  /** Metadata field names shown as aligned columns in the sidebar & exports */
  visibleColumns: string[];
  /** Metadata field name (or "Assignee") driving dynamic bar/milestone coloring */
  colorByField: string | null;
  /** User-customized value -> color overrides per field: colorFieldMap[field][value] = color */
  colorFieldMap: Record<string, Record<string, ItemColor>>;
  /** User-configured value -> charm/icon overrides per metadata field */
  iconFieldMap: Record<string, Record<string, string>>;
}

export const DEFAULT_SETTINGS: ProjectSettings = {
  theme: 'light',
  palette: 'editorial',
  zoom: 'week',
  density: 'comfortable',
  showWeekends: true,
  showToday: true,
  showProgress: true,
  showAssignees: true,
  showDependencies: true,
  showLegend: true,
  visibleColumns: [],
  colorByField: null,
  colorFieldMap: {},
  iconFieldMap: {},
};

export interface DateRangeFilter {
  /** Inclusive start date (YYYY-MM-DD) or null for unbounded */
  start: string | null;
  /** Inclusive end date (YYYY-MM-DD) or null for unbounded */
  end: string | null;
  /** When true (default), hide items that do not overlap [start, end] */
  hideOutside?: boolean;
}

export interface FilterState {
  query: string;
  /** Selected allowed values per field name (OR within a field, AND across fields) */
  fields: Record<string, string[]>;
  /** Optional custom date range window for viewing */
  dateRange?: DateRangeFilter;
}

export const EMPTY_FILTER: FilterState = {
  query: '',
  fields: {},
  dateRange: undefined,
};

export type SortDirection = 'asc' | 'desc';

/**
 * Column sort specification:
 * - '__name__': Workstream / Task title
 * - '__start__': Start / Milestone date
 * - any other string: metadata field name (or 'Assignee')
 */
export interface SortState {
  column: string;
  direction: SortDirection;
}

export type ItemMetadata = Record<string, string>;

export interface GroupItem {
  id: string;
  type: 'group';
  name: string;
  color?: ItemColor;
  icon?: string; // Built-in charm ID (e.g. "zap", "factory") or custom emoji
  meta?: ItemMetadata;
  collapsed?: boolean;
  children: GanttItem[];
}

export interface TaskItem {
  id: string;
  type: 'task';
  name: string;
  start: string; // YYYY-MM-DD
  end: string; // Inclusive YYYY-MM-DD (>= start)
  progress?: number; // 0..100
  color?: ItemColor;
  icon?: string;
  assignee?: string;
  notes?: string;
  meta?: ItemMetadata;
  dependsOn?: string[]; // Predecessor item IDs (Finish-to-Start)
  collapsed?: boolean;
  children?: GanttItem[];
}

export interface MilestoneItem {
  id: string;
  type: 'milestone';
  name: string;
  date: string; // YYYY-MM-DD
  color?: ItemColor;
  icon?: string;
  assignee?: string;
  notes?: string;
  meta?: ItemMetadata;
  dependsOn?: string[]; // Predecessor item IDs (Finish-to-Start)
}

export type GanttItem = GroupItem | TaskItem | MilestoneItem;

export interface GanttProject {
  title: string;
  subtitle?: string;
  settings: ProjectSettings;
  items: GanttItem[];
}

export interface FlatRow {
  id: string;
  item: GanttItem;
  depth: number;
  parentId: string | null;
  indexInParent: number;
  siblingCount: number;
  hasChildren: boolean;
  isCollapsed: boolean;
  resolvedColor: ItemColor;
  resolvedIcon?: string;
  /** Effective date span for rendering (rolled up for groups/parents with children) */
  computedStart: string | null;
  computedEnd: string | null;
  computedProgress: number | null;
  /** True if item is a group OR a task whose children roll up into a summary span */
  isSummary: boolean;
  /** Precomputed O(1) indent eligibility (previous sibling exists and is not a milestone) */
  canIndent: boolean;
}

export type ExportPreset = 'auto' | 'slide-16-9' | 'report' | 'compact';
export type SlideFitMode = 'paginate' | 'single';
export type BarLabelMode = 'auto' | 'inside' | 'none';
export type ExportDateRangeMode = 'auto' | 'custom';

export interface ExportOptions {
  preset: ExportPreset;
  slideFit: SlideFitMode;
  barLabels: BarLabelMode;
  includeColumns: boolean;
  format: 'svg' | 'png' | 'html';
  scale: 1 | 2 | 3;
  background: 'card' | 'transparent';
  includeHeader: boolean;
  includeLegend: boolean;
  includeOverlap: boolean;
  useActiveFilter: boolean;
  tightBounds: boolean;
  compactRows: boolean;
  sharpCorners: boolean;
  sidebarWidth: number;
  padding: number;
  dateRangeMode: ExportDateRangeMode;
  customStartDate: string;
  customEndDate: string;
  hideOutsideDateRange: boolean;
}

export const DEFAULT_EXPORT_OPTIONS: ExportOptions = {
  preset: 'auto',
  slideFit: 'paginate',
  barLabels: 'auto',
  includeColumns: true,
  format: 'svg',
  scale: 2,
  background: 'card',
  includeHeader: true,
  includeLegend: true,
  includeOverlap: true,
  useActiveFilter: true,
  tightBounds: false,
  compactRows: false,
  sharpCorners: false,
  sidebarWidth: 320,
  padding: 28,
  dateRangeMode: 'auto',
  customStartDate: '',
  customEndDate: '',
  hideOutsideDateRange: true,
};
