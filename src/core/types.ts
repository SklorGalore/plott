export type ZoomLevel = 'day' | 'week' | 'month' | 'quarter';
export type ThemeMode = 'light' | 'dark';
export type PaletteId = 'editorial' | 'nordic' | 'monochrome' | 'studio';
export type Density = 'comfortable' | 'compact';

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

export interface ProjectSettings {
  theme: ThemeMode;
  palette: PaletteId;
  zoom: ZoomLevel;
  density: Density;
  showWeekends: boolean;
  showToday: boolean;
  showProgress: boolean;
  showAssignees: boolean;
  showLegend: boolean;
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
  showLegend: true,
};

export interface GroupItem {
  id: string;
  type: 'group';
  name: string;
  color?: ColorToken;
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
  color?: ColorToken;
  assignee?: string;
  notes?: string;
  collapsed?: boolean;
  children?: GanttItem[];
}

export interface MilestoneItem {
  id: string;
  type: 'milestone';
  name: string;
  date: string; // YYYY-MM-DD
  color?: ColorToken;
  assignee?: string;
  notes?: string;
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
  resolvedColor: ColorToken;
  /** Effective date span for rendering (rolled up for groups/parents with children) */
  computedStart: string | null;
  computedEnd: string | null;
  computedProgress: number | null;
  /** True if item is a group OR a task whose children roll up into a summary span */
  isSummary: boolean;
}

export interface ExportOptions {
  format: 'svg' | 'png';
  scale: 1 | 2 | 3;
  background: 'card' | 'transparent';
  includeHeader: boolean;
  includeLegend: boolean;
  sidebarWidth: number;
  padding: number;
}

export const DEFAULT_EXPORT_OPTIONS: ExportOptions = {
  format: 'svg',
  scale: 2,
  background: 'card',
  includeHeader: true,
  includeLegend: true,
  sidebarWidth: 330,
  padding: 28,
};
