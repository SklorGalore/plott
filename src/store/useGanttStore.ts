import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  collectMetadataFields,
  type MetadataFieldInfo,
} from '@/core/metadata';
import {
  loadInitialProjectSync,
  loadProjectFromIndexedDb,
  saveProjectToStorage,
} from '@/core/storage';
import {
  addChildItem,
  addDependencyLink,
  collectAllIds,
  collectItemMap,
  countAllItems,
  createItemId,
  deleteItemById,
  duplicateItemById,
  findItemById,
  indentItem,
  moveItemVertical,
  outdentItem,
  removeDependencyLink,
  updateItemById,
} from '@/core/tree';
import {
  EMPTY_FILTER,
  type DateRangeFilter,
  type FilterState,
  type GanttItem,
  type GanttProject,
  type ItemColor,
  type ProjectSettings,
  type SortState,
} from '@/core/types';
import type {
  OverlapChartStyle,
  OverlapGranularity,
  OverlapMetric,
} from '@/core/overlap';

function getHistoryLimit(project: GanttProject): number {
  const count = countAllItems(project.items);
  if (count > 2000) return 8;
  if (count > 500) return 15;
  return 50;
}

export type DrawerMode = 'none' | 'code' | 'export' | 'csv';
export type ViewMode = 'gantt' | 'split' | 'overlap';

export interface OverlapViewOptions {
  granularity: OverlapGranularity;
  metric: OverlapMetric;
  chartStyle: OverlapChartStyle;
  stacked: boolean;
  includeMilestones: boolean;
  threshold: number | null;
}

export const DEFAULT_OVERLAP_OPTIONS: OverlapViewOptions = {
  granularity: 'auto',
  metric: 'peak',
  chartStyle: 'bars',
  stacked: true,
  includeMilestones: true,
  threshold: null,
};

interface StoreState {
  project: GanttProject;
  past: GanttProject[];
  future: GanttProject[];
  selectedId: string | null;
  drawer: DrawerMode;
  viewMode: ViewMode;
  overlapOptions: OverlapViewOptions;
  filter: FilterState;
  sort: SortState | null;
}

type Action =
  | { type: 'SET_PROJECT'; project: GanttProject; pushHistory?: boolean; resetFilter?: boolean }
  | { type: 'APPEND_ITEMS'; items: GanttItem[]; extraColumns?: string[] }
  | { type: 'UPDATE_META'; title?: string; subtitle?: string }
  | { type: 'UPDATE_SETTINGS'; patch: Partial<ProjectSettings> }
  | { type: 'UPDATE_ITEM'; id: string; updater: (item: GanttItem) => GanttItem }
  | { type: 'SET_ITEM_META'; id: string; key: string; value: string | null }
  | { type: 'ADD_ITEM'; parentId: string | null; item: GanttItem; select?: boolean }
  | { type: 'DELETE_ITEM'; id: string }
  | { type: 'DUPLICATE_ITEM'; id: string }
  | { type: 'MOVE_ITEM'; id: string; direction: 'up' | 'down' }
  | { type: 'INDENT_ITEM'; id: string }
  | { type: 'OUTDENT_ITEM'; id: string }
  | { type: 'ADD_DEPENDENCY'; fromId: string; toId: string }
  | { type: 'REMOVE_DEPENDENCY'; fromId: string; toId: string }
  | { type: 'TOGGLE_VISIBLE_COLUMN'; field: string }
  | { type: 'ADD_VISIBLE_COLUMN'; field: string }
  | { type: 'SET_COLOR_BY_FIELD'; field: string | null }
  | { type: 'SET_FIELD_VALUE_COLOR'; field: string; value: string; color: ItemColor | null }
  | { type: 'SET_FIELD_VALUE_ICON'; field: string; value: string; icon: string | null }
  | { type: 'CLEAR_FIELD_STYLE_OVERRIDES'; field: string }
  | { type: 'SET_FILTER_QUERY'; query: string }
  | { type: 'SET_DATE_RANGE'; dateRange: DateRangeFilter | undefined }
  | { type: 'CLEAR_DATE_RANGE' }
  | { type: 'TOGGLE_FILTER_VALUE'; field: string; value: string }
  | { type: 'CLEAR_FILTER_FIELD'; field: string }
  | { type: 'CLEAR_FILTERS' }
  | { type: 'CYCLE_SORT'; column: string }
  | { type: 'CLEAR_SORT' }
  | { type: 'TOGGLE_COLLAPSE'; id: string }
  | { type: 'SELECT'; id: string | null }
  | { type: 'SET_DRAWER'; drawer: DrawerMode }
  | { type: 'SET_VIEW_MODE'; viewMode: ViewMode }
  | { type: 'UPDATE_OVERLAP_OPTIONS'; patch: Partial<OverlapViewOptions> }
  | { type: 'UNDO' }
  | { type: 'REDO' };

function remapCollidingIds(incoming: GanttItem[], existingIds: Set<string>): GanttItem[] {
  const idMap = new Map<string, string>();
  const used = new Set(existingIds);

  function planRemap(list: GanttItem[]) {
    for (const item of list) {
      if (used.has(item.id)) {
        let next = createItemId(item.type);
        while (used.has(next)) next = createItemId(item.type);
        idMap.set(item.id, next);
        used.add(next);
      } else {
        used.add(item.id);
      }
      if (item.type === 'group') planRemap(item.children);
      else if (item.type === 'task' && item.children) planRemap(item.children);
    }
  }

  planRemap(incoming);
  if (idMap.size === 0) return incoming;

  function applyRemap(list: GanttItem[]): GanttItem[] {
    return list.map((item) => {
      const nextId = idMap.get(item.id) ?? item.id;
      if (item.type === 'group') {
        return { ...item, id: nextId, children: applyRemap(item.children) };
      }
      const nextDeps = item.dependsOn?.map((d) => idMap.get(d) ?? d);
      if (item.type === 'task') {
        return {
          ...item,
          id: nextId,
          dependsOn: nextDeps,
          children: item.children ? applyRemap(item.children) : undefined,
        };
      }
      return { ...item, id: nextId, dependsOn: nextDeps };
    });
  }

  return applyRemap(incoming);
}

function commitProject(
  state: StoreState,
  nextProject: GanttProject,
  pushHistory = true,
): StoreState {
  if (nextProject === state.project) return state;
  if (!pushHistory) {
    return { ...state, project: nextProject };
  }
  const limit = getHistoryLimit(nextProject);
  const past = [...state.past, state.project].slice(-limit);
  return {
    ...state,
    project: nextProject,
    past,
    future: [],
  };
}

function reducer(state: StoreState, action: Action): StoreState {
  switch (action.type) {
    case 'SET_PROJECT': {
      const next = commitProject(state, action.project, action.pushHistory ?? true);
      const stillExists =
        next.selectedId && findItemById(next.project.items, next.selectedId) !== null;
      return {
        ...next,
        selectedId: stillExists ? next.selectedId : null,
        filter: action.resetFilter ? EMPTY_FILTER : next.filter,
        sort: action.resetFilter ? null : next.sort,
      };
    }

    case 'APPEND_ITEMS': {
      if (action.items.length === 0) return state;
      const existingIds = collectAllIds(state.project.items);
      const safeIncoming = remapCollidingIds(action.items, existingIds);
      const existingCols = state.project.settings.visibleColumns ?? [];
      const mergedCols = [...existingCols];
      if (action.extraColumns) {
        for (const col of action.extraColumns) {
          if (!mergedCols.includes(col) && mergedCols.length < 4) {
            mergedCols.push(col);
          }
        }
      }
      return commitProject(state, {
        ...state.project,
        settings: {
          ...state.project.settings,
          visibleColumns: mergedCols,
        },
        items: [...state.project.items, ...safeIncoming],
      });
    }

    case 'UPDATE_META':
      return commitProject(state, {
        ...state.project,
        title: action.title !== undefined ? action.title : state.project.title,
        subtitle: action.subtitle !== undefined ? action.subtitle : state.project.subtitle,
      });

    case 'UPDATE_SETTINGS':
      return commitProject(
        state,
        {
          ...state.project,
          settings: { ...state.project.settings, ...action.patch },
        },
        false,
      );

    case 'UPDATE_ITEM': {
      const nextItems = updateItemById(state.project.items, action.id, action.updater);
      if (nextItems === state.project.items) return state;
      return commitProject(state, { ...state.project, items: nextItems });
    }

    case 'SET_ITEM_META': {
      const key = action.key.trim();
      if (!key) return state;
      const nextItems = updateItemById(state.project.items, action.id, (item) => {
        const nextMeta: Record<string, string> = { ...(item.meta ?? {}) };
        if (action.value === null || action.value.trim() === '') {
          delete nextMeta[key];
        } else {
          nextMeta[key] = action.value.trim();
        }
        return {
          ...item,
          meta: Object.keys(nextMeta).length > 0 ? nextMeta : undefined,
        };
      });
      if (nextItems === state.project.items) return state;
      return commitProject(state, { ...state.project, items: nextItems });
    }

    case 'ADD_ITEM': {
      const nextItems = addChildItem(state.project.items, action.parentId, action.item);
      const next = commitProject(state, { ...state.project, items: nextItems });
      return {
        ...next,
        selectedId: action.select ? action.item.id : next.selectedId,
      };
    }

    case 'DELETE_ITEM': {
      const nextItems = deleteItemById(state.project.items, action.id);
      if (nextItems === state.project.items) return state;
      const next = commitProject(state, { ...state.project, items: nextItems });
      return {
        ...next,
        selectedId: state.selectedId === action.id ? null : state.selectedId,
      };
    }

    case 'DUPLICATE_ITEM': {
      const { items: nextItems, newId } = duplicateItemById(state.project.items, action.id);
      if (!newId) return state;
      const next = commitProject(state, { ...state.project, items: nextItems });
      return { ...next, selectedId: newId };
    }

    case 'MOVE_ITEM': {
      const nextItems = moveItemVertical(state.project.items, action.id, action.direction);
      if (nextItems === state.project.items) return state;
      return commitProject(state, { ...state.project, items: nextItems });
    }

    case 'INDENT_ITEM': {
      const nextItems = indentItem(state.project.items, action.id);
      if (nextItems === state.project.items) return state;
      return commitProject(state, { ...state.project, items: nextItems });
    }

    case 'OUTDENT_ITEM': {
      const nextItems = outdentItem(state.project.items, action.id);
      if (nextItems === state.project.items) return state;
      return commitProject(state, { ...state.project, items: nextItems });
    }

    case 'ADD_DEPENDENCY': {
      const nextItems = addDependencyLink(state.project.items, action.fromId, action.toId);
      if (nextItems === state.project.items) return state;
      return commitProject(state, { ...state.project, items: nextItems });
    }

    case 'REMOVE_DEPENDENCY': {
      const nextItems = removeDependencyLink(state.project.items, action.fromId, action.toId);
      if (nextItems === state.project.items) return state;
      return commitProject(state, { ...state.project, items: nextItems });
    }

    case 'TOGGLE_VISIBLE_COLUMN': {
      const current = state.project.settings.visibleColumns ?? [];
      const nextCols = current.includes(action.field)
        ? current.filter((c) => c !== action.field)
        : [...current, action.field];
      return commitProject(
        state,
        {
          ...state.project,
          settings: { ...state.project.settings, visibleColumns: nextCols },
        },
        false,
      );
    }

    case 'ADD_VISIBLE_COLUMN': {
      const col = action.field.trim();
      if (!col) return state;
      const current = state.project.settings.visibleColumns ?? [];
      if (current.includes(col)) return state;
      return commitProject(
        state,
        {
          ...state.project,
          settings: { ...state.project.settings, visibleColumns: [...current, col] },
        },
        false,
      );
    }

    case 'SET_COLOR_BY_FIELD':
      return commitProject(
        state,
        {
          ...state.project,
          settings: { ...state.project.settings, colorByField: action.field },
        },
        false,
      );

    case 'SET_FIELD_VALUE_COLOR': {
      const prevMap = state.project.settings.colorFieldMap ?? {};
      const fieldMap = { ...(prevMap[action.field] ?? {}) };
      if (action.color === null) {
        delete fieldMap[action.value];
      } else {
        fieldMap[action.value] = action.color;
      }
      const nextMap = { ...prevMap, [action.field]: fieldMap };
      if (Object.keys(fieldMap).length === 0) delete nextMap[action.field];
      return commitProject(
        state,
        {
          ...state.project,
          settings: { ...state.project.settings, colorFieldMap: nextMap },
        },
        false,
      );
    }

    case 'SET_FIELD_VALUE_ICON': {
      const prevMap = state.project.settings.iconFieldMap ?? {};
      const fieldMap = { ...(prevMap[action.field] ?? {}) };
      if (!action.icon || !action.icon.trim()) {
        delete fieldMap[action.value];
      } else {
        fieldMap[action.value] = action.icon.trim();
      }
      const nextMap = { ...prevMap, [action.field]: fieldMap };
      if (Object.keys(fieldMap).length === 0) delete nextMap[action.field];
      return commitProject(
        state,
        {
          ...state.project,
          settings: { ...state.project.settings, iconFieldMap: nextMap },
        },
        false,
      );
    }

    case 'CLEAR_FIELD_STYLE_OVERRIDES': {
      const nextColorMap = { ...(state.project.settings.colorFieldMap ?? {}) };
      const nextIconMap = { ...(state.project.settings.iconFieldMap ?? {}) };
      const hadColor = action.field in nextColorMap;
      const hadIcon = action.field in nextIconMap;
      if (!hadColor && !hadIcon) return state;
      delete nextColorMap[action.field];
      delete nextIconMap[action.field];
      return commitProject(
        state,
        {
          ...state.project,
          settings: {
            ...state.project.settings,
            colorFieldMap: nextColorMap,
            iconFieldMap: nextIconMap,
          },
        },
        false,
      );
    }

    case 'SET_FILTER_QUERY':
      return {
        ...state,
        filter: { ...state.filter, query: action.query },
      };

    case 'SET_DATE_RANGE': {
      const dr = action.dateRange;
      const isEmpty = !dr || (!dr.start && !dr.end);
      return {
        ...state,
        filter: {
          ...state.filter,
          dateRange: isEmpty ? undefined : dr,
        },
      };
    }

    case 'CLEAR_DATE_RANGE':
      return {
        ...state,
        filter: {
          ...state.filter,
          dateRange: undefined,
        },
      };

    case 'TOGGLE_FILTER_VALUE': {
      const existing = state.filter.fields[action.field] ?? [];
      const nextVals = existing.includes(action.value)
        ? existing.filter((v) => v !== action.value)
        : [...existing, action.value];
      const nextFields = { ...state.filter.fields };
      if (nextVals.length === 0) delete nextFields[action.field];
      else nextFields[action.field] = nextVals;
      return {
        ...state,
        filter: { ...state.filter, fields: nextFields },
      };
    }

    case 'CLEAR_FILTER_FIELD': {
      const nextFields = { ...state.filter.fields };
      delete nextFields[action.field];
      return {
        ...state,
        filter: { ...state.filter, fields: nextFields },
      };
    }

    case 'CLEAR_FILTERS':
      return {
        ...state,
        filter: EMPTY_FILTER,
      };

    case 'CYCLE_SORT': {
      const current = state.sort;
      if (!current || current.column !== action.column) {
        return { ...state, sort: { column: action.column, direction: 'asc' } };
      }
      if (current.direction === 'asc') {
        return { ...state, sort: { column: action.column, direction: 'desc' } };
      }
      return { ...state, sort: null };
    }

    case 'CLEAR_SORT':
      return { ...state, sort: null };

    case 'TOGGLE_COLLAPSE': {
      const nextItems = updateItemById(state.project.items, action.id, (item) => {
        if (item.type === 'milestone') return item;
        return { ...item, collapsed: !item.collapsed };
      });
      return commitProject(state, { ...state.project, items: nextItems }, false);
    }

    case 'SELECT':
      return { ...state, selectedId: action.id };

    case 'SET_DRAWER':
      return { ...state, drawer: action.drawer };

    case 'SET_VIEW_MODE':
      return { ...state, viewMode: action.viewMode };

    case 'UPDATE_OVERLAP_OPTIONS':
      return {
        ...state,
        overlapOptions: { ...state.overlapOptions, ...action.patch },
      };

    case 'UNDO': {
      if (state.past.length === 0) return state;
      const previous = state.past[state.past.length - 1];
      const nextPast = state.past.slice(0, -1);
      const stillExists =
        state.selectedId && findItemById(previous.items, state.selectedId) !== null;
      const limit = getHistoryLimit(previous);
      return {
        ...state,
        project: previous,
        past: nextPast,
        future: [state.project, ...state.future].slice(0, limit),
        selectedId: stillExists ? state.selectedId : null,
      };
    }

    case 'REDO': {
      if (state.future.length === 0) return state;
      const [nextProject, ...restFuture] = state.future;
      const stillExists =
        state.selectedId && findItemById(nextProject.items, state.selectedId) !== null;
      const limit = getHistoryLimit(nextProject);
      return {
        ...state,
        project: nextProject,
        past: [...state.past, state.project].slice(-limit),
        future: restFuture,
        selectedId: stillExists ? state.selectedId : null,
      };
    }

    default:
      return state;
  }
}

interface GanttContextValue {
  project: GanttProject;
  itemMap: Map<string, GanttItem>;
  itemCount: number;
  metadataFields: MetadataFieldInfo[];
  storageWarning: string | null;
  selectedId: string | null;
  selectedItem: GanttItem | null;
  drawer: DrawerMode;
  viewMode: ViewMode;
  overlapOptions: OverlapViewOptions;
  filter: FilterState;
  sort: SortState | null;
  canUndo: boolean;
  canRedo: boolean;
  setProject: (project: GanttProject, pushHistory?: boolean, resetFilter?: boolean) => void;
  appendItems: (items: GanttItem[], extraColumns?: string[]) => void;
  updateMeta: (meta: { title?: string; subtitle?: string }) => void;
  updateSettings: (patch: Partial<ProjectSettings>) => void;
  updateItem: (id: string, updater: (item: GanttItem) => GanttItem) => void;
  setItemMeta: (id: string, key: string, value: string | null) => void;
  addItem: (parentId: string | null, item: GanttItem, select?: boolean) => void;
  deleteItem: (id: string) => void;
  duplicateItem: (id: string) => void;
  moveItem: (id: string, direction: 'up' | 'down') => void;
  indent: (id: string) => void;
  outdent: (id: string) => void;
  addDependency: (fromId: string, toId: string) => void;
  removeDependency: (fromId: string, toId: string) => void;
  toggleVisibleColumn: (field: string) => void;
  addVisibleColumn: (field: string) => void;
  setColorByField: (field: string | null) => void;
  setFieldValueColor: (field: string, value: string, color: ItemColor | null) => void;
  setFieldValueIcon: (field: string, value: string, icon: string | null) => void;
  clearFieldStyleOverrides: (field: string) => void;
  setFilterQuery: (query: string) => void;
  setDateRange: (dateRange: DateRangeFilter | undefined) => void;
  clearDateRange: () => void;
  toggleFilterValue: (field: string, value: string) => void;
  clearFilterField: (field: string) => void;
  clearFilters: () => void;
  cycleSortColumn: (column: string) => void;
  clearSort: () => void;
  toggleCollapse: (id: string) => void;
  selectItem: (id: string | null) => void;
  setDrawer: (drawer: DrawerMode) => void;
  setViewMode: (viewMode: ViewMode) => void;
  updateOverlapOptions: (patch: Partial<OverlapViewOptions>) => void;
  undo: () => void;
  redo: () => void;
}

const GanttContext = createContext<GanttContextValue | null>(null);

export function GanttProvider({ children }: { children: ReactNode }) {
  const initialLoadRef = useRef<{ project: GanttProject; shouldHydrateIdb: boolean } | null>(null);
  if (initialLoadRef.current === null) {
    initialLoadRef.current = loadInitialProjectSync();
  }

  const [state, dispatch] = useReducer(reducer, undefined, () => ({
    project: initialLoadRef.current!.project,
    past: [],
    future: [],
    selectedId: null,
    drawer: 'none' as DrawerMode,
    viewMode: 'gantt' as ViewMode,
    overlapOptions: DEFAULT_OVERLAP_OPTIONS,
    filter: EMPTY_FILTER,
    sort: null as SortState | null,
  }));

  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const userMutatedRef = useRef(false);
  const initialProjectRef = useRef(state.project);
  if (state.project !== initialProjectRef.current) {
    userMutatedRef.current = true;
  }

  // Hydrate large projects stored in IndexedDB asynchronously on mount
  useEffect(() => {
    if (!initialLoadRef.current?.shouldHydrateIdb) return;
    let cancelled = false;
    void loadProjectFromIndexedDb().then((loaded) => {
      if (cancelled || !loaded || userMutatedRef.current) return;
      dispatch({ type: 'SET_PROJECT', project: loaded, pushHistory: false, resetFilter: false });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Shared memoized indexes (computed once per project.items change across the entire app)
  const itemMap = useMemo(() => collectItemMap(state.project.items), [state.project.items]);
  const itemCount = itemMap.size;
  const metadataFields = useMemo(
    () => collectMetadataFields(state.project.items, state.project.settings.visibleColumns),
    [state.project.items, state.project.settings.visibleColumns],
  );

  // Debounced async persistence to IndexedDB (with localStorage mirror/fallback)
  const skipFirstSaveRef = useRef(true);
  useEffect(() => {
    if (skipFirstSaveRef.current) {
      skipFirstSaveRef.current = false;
      return;
    }
    const delayMs = itemCount > 1000 ? 600 : 250;
    const timer = window.setTimeout(() => {
      void saveProjectToStorage(state.project, itemCount).then((res) => {
        if (!res.ok && res.error) {
          setStorageWarning(res.error);
        } else {
          setStorageWarning(null);
        }
      });
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [state.project, itemCount]);

  const setProject = useCallback(
    (project: GanttProject, pushHistory = true, resetFilter = true) =>
      dispatch({ type: 'SET_PROJECT', project, pushHistory, resetFilter }),
    [],
  );
  const appendItems = useCallback(
    (items: GanttItem[], extraColumns?: string[]) =>
      dispatch({ type: 'APPEND_ITEMS', items, extraColumns }),
    [],
  );
  const updateMeta = useCallback(
    (meta: { title?: string; subtitle?: string }) =>
      dispatch({ type: 'UPDATE_META', ...meta }),
    [],
  );
  const updateSettings = useCallback(
    (patch: Partial<ProjectSettings>) => dispatch({ type: 'UPDATE_SETTINGS', patch }),
    [],
  );
  const updateItem = useCallback(
    (id: string, updater: (item: GanttItem) => GanttItem) =>
      dispatch({ type: 'UPDATE_ITEM', id, updater }),
    [],
  );
  const setItemMeta = useCallback(
    (id: string, key: string, value: string | null) =>
      dispatch({ type: 'SET_ITEM_META', id, key, value }),
    [],
  );
  const addItem = useCallback(
    (parentId: string | null, item: GanttItem, select = true) =>
      dispatch({ type: 'ADD_ITEM', parentId, item, select }),
    [],
  );
  const deleteItem = useCallback((id: string) => dispatch({ type: 'DELETE_ITEM', id }), []);
  const duplicateItem = useCallback(
    (id: string) => dispatch({ type: 'DUPLICATE_ITEM', id }),
    [],
  );
  const moveItem = useCallback(
    (id: string, direction: 'up' | 'down') => dispatch({ type: 'MOVE_ITEM', id, direction }),
    [],
  );
  const indent = useCallback((id: string) => dispatch({ type: 'INDENT_ITEM', id }), []);
  const outdent = useCallback((id: string) => dispatch({ type: 'OUTDENT_ITEM', id }), []);
  const addDependency = useCallback(
    (fromId: string, toId: string) => dispatch({ type: 'ADD_DEPENDENCY', fromId, toId }),
    [],
  );
  const removeDependency = useCallback(
    (fromId: string, toId: string) => dispatch({ type: 'REMOVE_DEPENDENCY', fromId, toId }),
    [],
  );
  const toggleVisibleColumn = useCallback(
    (field: string) => dispatch({ type: 'TOGGLE_VISIBLE_COLUMN', field }),
    [],
  );
  const addVisibleColumn = useCallback(
    (field: string) => dispatch({ type: 'ADD_VISIBLE_COLUMN', field }),
    [],
  );
  const setColorByField = useCallback(
    (field: string | null) => dispatch({ type: 'SET_COLOR_BY_FIELD', field }),
    [],
  );
  const setFieldValueColor = useCallback(
    (field: string, value: string, color: ItemColor | null) =>
      dispatch({ type: 'SET_FIELD_VALUE_COLOR', field, value, color }),
    [],
  );
  const setFieldValueIcon = useCallback(
    (field: string, value: string, icon: string | null) =>
      dispatch({ type: 'SET_FIELD_VALUE_ICON', field, value, icon }),
    [],
  );
  const clearFieldStyleOverrides = useCallback(
    (field: string) => dispatch({ type: 'CLEAR_FIELD_STYLE_OVERRIDES', field }),
    [],
  );
  const setFilterQuery = useCallback(
    (query: string) => dispatch({ type: 'SET_FILTER_QUERY', query }),
    [],
  );
  const setDateRange = useCallback(
    (dateRange: DateRangeFilter | undefined) => dispatch({ type: 'SET_DATE_RANGE', dateRange }),
    [],
  );
  const clearDateRange = useCallback(() => dispatch({ type: 'CLEAR_DATE_RANGE' }), []);
  const toggleFilterValue = useCallback(
    (field: string, value: string) => dispatch({ type: 'TOGGLE_FILTER_VALUE', field, value }),
    [],
  );
  const clearFilterField = useCallback(
    (field: string) => dispatch({ type: 'CLEAR_FILTER_FIELD', field }),
    [],
  );
  const clearFilters = useCallback(() => dispatch({ type: 'CLEAR_FILTERS' }), []);
  const cycleSortColumn = useCallback(
    (column: string) => dispatch({ type: 'CYCLE_SORT', column }),
    [],
  );
  const clearSort = useCallback(() => dispatch({ type: 'CLEAR_SORT' }), []);
  const toggleCollapse = useCallback(
    (id: string) => dispatch({ type: 'TOGGLE_COLLAPSE', id }),
    [],
  );
  const selectItem = useCallback((id: string | null) => dispatch({ type: 'SELECT', id }), []);
  const setDrawer = useCallback(
    (drawer: DrawerMode) => dispatch({ type: 'SET_DRAWER', drawer }),
    [],
  );
  const setViewMode = useCallback(
    (viewMode: ViewMode) => dispatch({ type: 'SET_VIEW_MODE', viewMode }),
    [],
  );
  const updateOverlapOptions = useCallback(
    (patch: Partial<OverlapViewOptions>) =>
      dispatch({ type: 'UPDATE_OVERLAP_OPTIONS', patch }),
    [],
  );
  const undo = useCallback(() => dispatch({ type: 'UNDO' }), []);
  const redo = useCallback(() => dispatch({ type: 'REDO' }), []);

  const selectedItem = useMemo(
    () => (state.selectedId ? (itemMap.get(state.selectedId) ?? null) : null),
    [itemMap, state.selectedId],
  );

  const value = useMemo<GanttContextValue>(
    () => ({
      project: state.project,
      itemMap,
      itemCount,
      metadataFields,
      storageWarning,
      selectedId: state.selectedId,
      selectedItem,
      drawer: state.drawer,
      viewMode: state.viewMode,
      overlapOptions: state.overlapOptions,
      filter: state.filter,
      sort: state.sort,
      canUndo: state.past.length > 0,
      canRedo: state.future.length > 0,
      setProject,
      appendItems,
      updateMeta,
      updateSettings,
      updateItem,
      setItemMeta,
      addItem,
      deleteItem,
      duplicateItem,
      moveItem,
      indent,
      outdent,
      addDependency,
      removeDependency,
      toggleVisibleColumn,
      addVisibleColumn,
      setColorByField,
      setFieldValueColor,
      setFieldValueIcon,
      clearFieldStyleOverrides,
      setFilterQuery,
      setDateRange,
      clearDateRange,
      toggleFilterValue,
      clearFilterField,
      clearFilters,
      cycleSortColumn,
      clearSort,
      toggleCollapse,
      selectItem,
      setDrawer,
      setViewMode,
      updateOverlapOptions,
      undo,
      redo,
    }),
    [
      state.project,
      itemMap,
      itemCount,
      metadataFields,
      storageWarning,
      state.selectedId,
      selectedItem,
      state.drawer,
      state.viewMode,
      state.overlapOptions,
      state.filter,
      state.sort,
      state.past.length,
      state.future.length,
      setProject,
      appendItems,
      updateMeta,
      updateSettings,
      updateItem,
      setItemMeta,
      addItem,
      deleteItem,
      duplicateItem,
      moveItem,
      indent,
      outdent,
      addDependency,
      removeDependency,
      toggleVisibleColumn,
      addVisibleColumn,
      setColorByField,
      setFieldValueColor,
      setFieldValueIcon,
      clearFieldStyleOverrides,
      setFilterQuery,
      setDateRange,
      clearDateRange,
      toggleFilterValue,
      clearFilterField,
      clearFilters,
      cycleSortColumn,
      clearSort,
      toggleCollapse,
      selectItem,
      setDrawer,
      setViewMode,
      updateOverlapOptions,
      undo,
      redo,
    ],
  );

  return createElement(GanttContext.Provider, { value }, children);
}

export function useGanttStore(): GanttContextValue {
  const ctx = useContext(GanttContext);
  if (!ctx) throw new Error('useGanttStore must be used within GanttProvider');
  return ctx;
}
