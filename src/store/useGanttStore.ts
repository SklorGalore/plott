import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  type ReactNode,
} from 'react';
import { validateProjectData } from '@/core/schema';
import { createDefaultProject } from '@/core/templates';
import {
  addChildItem,
  addDependencyLink,
  collectAllIds,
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
import type { GanttItem, GanttProject, ProjectSettings } from '@/core/types';

const STORAGE_KEY = 'p-gantt:v1:project';
const MAX_HISTORY = 50;

export type DrawerMode = 'none' | 'code' | 'export' | 'csv';

interface StoreState {
  project: GanttProject;
  past: GanttProject[];
  future: GanttProject[];
  selectedId: string | null;
  drawer: DrawerMode;
}

type Action =
  | { type: 'SET_PROJECT'; project: GanttProject; pushHistory?: boolean }
  | { type: 'APPEND_ITEMS'; items: GanttItem[] }
  | { type: 'UPDATE_META'; title?: string; subtitle?: string }
  | { type: 'UPDATE_SETTINGS'; patch: Partial<ProjectSettings> }
  | { type: 'UPDATE_ITEM'; id: string; updater: (item: GanttItem) => GanttItem }
  | { type: 'ADD_ITEM'; parentId: string | null; item: GanttItem; select?: boolean }
  | { type: 'DELETE_ITEM'; id: string }
  | { type: 'DUPLICATE_ITEM'; id: string }
  | { type: 'MOVE_ITEM'; id: string; direction: 'up' | 'down' }
  | { type: 'INDENT_ITEM'; id: string }
  | { type: 'OUTDENT_ITEM'; id: string }
  | { type: 'ADD_DEPENDENCY'; fromId: string; toId: string }
  | { type: 'REMOVE_DEPENDENCY'; fromId: string; toId: string }
  | { type: 'TOGGLE_COLLAPSE'; id: string }
  | { type: 'SELECT'; id: string | null }
  | { type: 'SET_DRAWER'; drawer: DrawerMode }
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
  const past = [...state.past, state.project].slice(-MAX_HISTORY);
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
      };
    }

    case 'APPEND_ITEMS': {
      if (action.items.length === 0) return state;
      const existingIds = collectAllIds(state.project.items);
      const safeIncoming = remapCollidingIds(action.items, existingIds);
      return commitProject(state, {
        ...state.project,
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

    case 'UNDO': {
      if (state.past.length === 0) return state;
      const previous = state.past[state.past.length - 1];
      const nextPast = state.past.slice(0, -1);
      const stillExists =
        state.selectedId && findItemById(previous.items, state.selectedId) !== null;
      return {
        ...state,
        project: previous,
        past: nextPast,
        future: [state.project, ...state.future].slice(0, MAX_HISTORY),
        selectedId: stillExists ? state.selectedId : null,
      };
    }

    case 'REDO': {
      if (state.future.length === 0) return state;
      const [nextProject, ...restFuture] = state.future;
      const stillExists =
        state.selectedId && findItemById(nextProject.items, state.selectedId) !== null;
      return {
        ...state,
        project: nextProject,
        past: [...state.past, state.project].slice(-MAX_HISTORY),
        future: restFuture,
        selectedId: stillExists ? state.selectedId : null,
      };
    }

    default:
      return state;
  }
}

function loadInitialProject(): GanttProject {
  try {
    if (typeof window !== 'undefined' && typeof window.localStorage?.getItem === 'function') {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const validated = validateProjectData(parsed);
        if (validated.ok) return validated.project;
      }
    }
  } catch {
    // Fallback to default template
  }
  return createDefaultProject();
}

interface GanttContextValue {
  project: GanttProject;
  selectedId: string | null;
  selectedItem: GanttItem | null;
  drawer: DrawerMode;
  canUndo: boolean;
  canRedo: boolean;
  setProject: (project: GanttProject, pushHistory?: boolean) => void;
  appendItems: (items: GanttItem[]) => void;
  updateMeta: (meta: { title?: string; subtitle?: string }) => void;
  updateSettings: (patch: Partial<ProjectSettings>) => void;
  updateItem: (id: string, updater: (item: GanttItem) => GanttItem) => void;
  addItem: (parentId: string | null, item: GanttItem, select?: boolean) => void;
  deleteItem: (id: string) => void;
  duplicateItem: (id: string) => void;
  moveItem: (id: string, direction: 'up' | 'down') => void;
  indent: (id: string) => void;
  outdent: (id: string) => void;
  addDependency: (fromId: string, toId: string) => void;
  removeDependency: (fromId: string, toId: string) => void;
  toggleCollapse: (id: string) => void;
  selectItem: (id: string | null) => void;
  setDrawer: (drawer: DrawerMode) => void;
  undo: () => void;
  redo: () => void;
}

const GanttContext = createContext<GanttContextValue | null>(null);

export function GanttProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, () => ({
    project: loadInitialProject(),
    past: [],
    future: [],
    selectedId: null,
    drawer: 'none' as DrawerMode,
  }));

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        if (typeof window.localStorage?.setItem === 'function') {
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state.project));
        }
      } catch {
        // Ignore storage quota errors
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [state.project]);

  const setProject = useCallback(
    (project: GanttProject, pushHistory = true) =>
      dispatch({ type: 'SET_PROJECT', project, pushHistory }),
    [],
  );
  const appendItems = useCallback(
    (items: GanttItem[]) => dispatch({ type: 'APPEND_ITEMS', items }),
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
  const toggleCollapse = useCallback(
    (id: string) => dispatch({ type: 'TOGGLE_COLLAPSE', id }),
    [],
  );
  const selectItem = useCallback((id: string | null) => dispatch({ type: 'SELECT', id }), []);
  const setDrawer = useCallback(
    (drawer: DrawerMode) => dispatch({ type: 'SET_DRAWER', drawer }),
    [],
  );
  const undo = useCallback(() => dispatch({ type: 'UNDO' }), []);
  const redo = useCallback(() => dispatch({ type: 'REDO' }), []);

  const selectedItem = useMemo(
    () => (state.selectedId ? findItemById(state.project.items, state.selectedId) : null),
    [state.project.items, state.selectedId],
  );

  const value = useMemo<GanttContextValue>(
    () => ({
      project: state.project,
      selectedId: state.selectedId,
      selectedItem,
      drawer: state.drawer,
      canUndo: state.past.length > 0,
      canRedo: state.future.length > 0,
      setProject,
      appendItems,
      updateMeta,
      updateSettings,
      updateItem,
      addItem,
      deleteItem,
      duplicateItem,
      moveItem,
      indent,
      outdent,
      addDependency,
      removeDependency,
      toggleCollapse,
      selectItem,
      setDrawer,
      undo,
      redo,
    }),
    [
      state.project,
      state.selectedId,
      selectedItem,
      state.drawer,
      state.past.length,
      state.future.length,
      setProject,
      appendItems,
      updateMeta,
      updateSettings,
      updateItem,
      addItem,
      deleteItem,
      duplicateItem,
      moveItem,
      indent,
      outdent,
      addDependency,
      removeDependency,
      toggleCollapse,
      selectItem,
      setDrawer,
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
