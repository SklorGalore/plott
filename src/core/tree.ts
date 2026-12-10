import {
  addDays,
  epochDayToIso,
  maxIso,
  minIso,
  parseIsoToEpochDay,
  todayIso,
} from './dates';
import type {
  FlatRow,
  GanttItem,
  GroupItem,
  ItemColor,
  MilestoneItem,
  TaskItem,
  ZoomLevel,
} from './types';

let idCounter = 1;

export function createItemId(prefix = 'item'): string {
  const rand = Math.random().toString(36).slice(2, 6);
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter}-${rand}`;
}

export function getChildren(item: GanttItem): GanttItem[] {
  if (item.type === 'group') return item.children;
  if (item.type === 'task') return item.children ?? [];
  return [];
}

export function collectAllIds(items: GanttItem[]): Set<string> {
  const ids = new Set<string>();
  function walk(list: GanttItem[]) {
    for (const item of list) {
      ids.add(item.id);
      const children = getChildren(item);
      if (children.length > 0) walk(children);
    }
  }
  walk(items);
  return ids;
}

export function countAllItems(items: GanttItem[]): number {
  let count = 0;
  function walk(list: GanttItem[]) {
    for (const item of list) {
      count += 1;
      const children = getChildren(item);
      if (children.length > 0) walk(children);
    }
  }
  walk(items);
  return count;
}

export function collectItemMap(items: GanttItem[]): Map<string, GanttItem> {
  const map = new Map<string, GanttItem>();
  function walk(list: GanttItem[]) {
    for (const item of list) {
      map.set(item.id, item);
      const children = getChildren(item);
      if (children.length > 0) walk(children);
    }
  }
  walk(items);
  return map;
}

interface RollupStats {
  start: string | null;
  end: string | null;
  weightedProgressSum: number;
  progressCount: number;
}

function computeRollup(
  items: GanttItem[],
  cache?: Map<string, RollupStats>,
): RollupStats {
  let start: string | null = null;
  let end: string | null = null;
  let weightedProgressSum = 0;
  let progressCount = 0;

  for (const item of items) {
    if (item.type === 'milestone') {
      start = start ? minIso(start, item.date) : item.date;
      end = end ? maxIso(end, item.date) : item.date;
    } else if (item.type === 'task') {
      let childRollup: RollupStats | null = null;
      if (item.children && item.children.length > 0) {
        const cached = cache?.get(item.id);
        if (cached) {
          childRollup = cached;
        } else {
          childRollup = computeRollup(item.children, cache);
          cache?.set(item.id, childRollup);
        }
      }
      const effStart = childRollup?.start ? minIso(item.start, childRollup.start) : item.start;
      const effEnd = childRollup?.end ? maxIso(item.end, childRollup.end) : item.end;
      start = start ? minIso(start, effStart) : effStart;
      end = end ? maxIso(end, effEnd) : effEnd;

      if (childRollup && childRollup.progressCount > 0) {
        weightedProgressSum += childRollup.weightedProgressSum;
        progressCount += childRollup.progressCount;
      } else {
        weightedProgressSum += item.progress ?? 0;
        progressCount += 1;
      }
    } else if (item.type === 'group') {
      let childRollup = cache?.get(item.id);
      if (!childRollup) {
        childRollup = computeRollup(item.children, cache);
        cache?.set(item.id, childRollup);
      }
      if (childRollup.start) {
        start = start ? minIso(start, childRollup.start) : childRollup.start;
      }
      if (childRollup.end) {
        end = end ? maxIso(end, childRollup.end) : childRollup.end;
      }
      weightedProgressSum += childRollup.weightedProgressSum;
      progressCount += childRollup.progressCount;
    }
  }

  return { start, end, weightedProgressSum, progressCount };
}

export function flattenVisibleRows(
  items: GanttItem[],
  defaultColor: ItemColor = 'indigo',
  colorResolver?: (item: GanttItem, inherited: ItemColor) => ItemColor,
  iconResolver?: (item: GanttItem) => string | undefined,
  maxRows?: number,
): FlatRow[] {
  const rows: FlatRow[] = [];
  const rollupCache = new Map<string, RollupStats>();

  function getRollupForChildren(ownerId: string, children: GanttItem[]): RollupStats {
    const cached = rollupCache.get(ownerId);
    if (cached) return cached;
    const computed = computeRollup(children, rollupCache);
    rollupCache.set(ownerId, computed);
    return computed;
  }

  function walk(
    list: GanttItem[],
    depth: number,
    parentId: string | null,
    inheritedColor: ItemColor,
  ) {
    for (let i = 0; i < list.length; i++) {
      if (maxRows !== undefined && rows.length >= maxRows) return;
      const item = list[i];
      const resolvedColor: ItemColor = colorResolver
        ? colorResolver(item, inheritedColor)
        : (item.color ?? inheritedColor);
      const resolvedIcon = iconResolver ? iconResolver(item) : item.icon;
      const children = getChildren(item);
      const hasChildren = children.length > 0;
      const isCollapsed = Boolean(item.type !== 'milestone' && item.collapsed);
      const canIndent = i > 0 && list[i - 1].type !== 'milestone';

      let computedStart: string | null = null;
      let computedEnd: string | null = null;
      let computedProgress: number | null = null;
      let isSummary = false;

      if (item.type === 'group') {
        isSummary = true;
        const rollup = getRollupForChildren(item.id, item.children);
        computedStart = rollup.start;
        computedEnd = rollup.end;
        computedProgress =
          rollup.progressCount > 0
            ? Math.round(rollup.weightedProgressSum / rollup.progressCount)
            : null;
      } else if (item.type === 'task') {
        if (hasChildren) {
          const rollup = getRollupForChildren(item.id, children);
          computedStart = rollup.start ? minIso(item.start, rollup.start) : item.start;
          computedEnd = rollup.end ? maxIso(item.end, rollup.end) : item.end;
          computedProgress =
            rollup.progressCount > 0
              ? Math.round(rollup.weightedProgressSum / rollup.progressCount)
              : (item.progress ?? 0);
          isSummary = true;
        } else {
          computedStart = item.start;
          computedEnd = item.end;
          computedProgress = item.progress ?? 0;
        }
      } else {
        computedStart = item.date;
        computedEnd = item.date;
        computedProgress = null;
      }

      rows.push({
        id: item.id,
        item,
        depth,
        parentId,
        indexInParent: i,
        siblingCount: list.length,
        hasChildren,
        isCollapsed,
        resolvedColor,
        resolvedIcon,
        computedStart,
        computedEnd,
        computedProgress,
        isSummary,
        canIndent,
      });

      if (hasChildren && !isCollapsed) {
        walk(children, depth + 1, item.id, resolvedColor);
      }
    }
  }

  walk(items, 0, null, defaultColor);
  return rows;
}

export function findItemById(items: GanttItem[], id: string): GanttItem | null {
  for (const item of items) {
    if (item.id === id) return item;
    const children = getChildren(item);
    if (children.length > 0) {
      const found = findItemById(children, id);
      if (found) return found;
    }
  }
  return null;
}

export function updateItemById(
  items: GanttItem[],
  id: string,
  updater: (item: GanttItem) => GanttItem,
): GanttItem[] {
  let changed = false;
  const next = items.map((item) => {
    if (item.id === id) {
      changed = true;
      return updater(item);
    }
    if (item.type === 'group') {
      const updatedChildren = updateItemById(item.children, id, updater);
      if (updatedChildren !== item.children) {
        changed = true;
        return { ...item, children: updatedChildren };
      }
    } else if (item.type === 'task' && item.children && item.children.length > 0) {
      const updatedChildren = updateItemById(item.children, id, updater);
      if (updatedChildren !== item.children) {
        changed = true;
        return { ...item, children: updatedChildren };
      }
    }
    return item;
  });
  return changed ? next : items;
}

function stripDeletedDependencies(items: GanttItem[], removedIds: Set<string>): GanttItem[] {
  if (removedIds.size === 0) return items;
  let changed = false;

  const next = items.map((item): GanttItem => {
    if (item.type === 'group') {
      const children = stripDeletedDependencies(item.children, removedIds);
      if (children !== item.children) {
        changed = true;
        return { ...item, children };
      }
      return item;
    }

    const origDeps = item.dependsOn;
    const filteredDeps =
      origDeps && origDeps.some((d) => removedIds.has(d))
        ? origDeps.filter((d) => !removedIds.has(d))
        : origDeps;
    const depsChanged = filteredDeps !== origDeps;

    if (item.type === 'task') {
      const children =
        item.children && item.children.length > 0
          ? stripDeletedDependencies(item.children, removedIds)
          : item.children;
      if (depsChanged || children !== item.children) {
        changed = true;
        return {
          ...item,
          dependsOn: filteredDeps && filteredDeps.length > 0 ? filteredDeps : undefined,
          children,
        };
      }
      return item;
    }

    if (depsChanged) {
      changed = true;
      return {
        ...item,
        dependsOn: filteredDeps && filteredDeps.length > 0 ? filteredDeps : undefined,
      };
    }
    return item;
  });

  return changed ? next : items;
}

export function deleteItemById(items: GanttItem[], id: string): GanttItem[] {
  const target = findItemById(items, id);
  if (!target) return items;
  const removedIds = collectAllIds([target]);

  function removeNode(list: GanttItem[]): GanttItem[] {
    let changed = false;
    const out: GanttItem[] = [];
    for (const item of list) {
      if (item.id === id) {
        changed = true;
        continue;
      }
      if (item.type === 'group') {
        const updatedChildren = removeNode(item.children);
        if (updatedChildren !== item.children) {
          changed = true;
          out.push({ ...item, children: updatedChildren });
          continue;
        }
      } else if (item.type === 'task' && item.children && item.children.length > 0) {
        const updatedChildren = removeNode(item.children);
        if (updatedChildren !== item.children) {
          changed = true;
          out.push({ ...item, children: updatedChildren });
          continue;
        }
      }
      out.push(item);
    }
    return changed ? out : list;
  }

  const withoutNode = removeNode(items);
  return stripDeletedDependencies(withoutNode, removedIds);
}

/**
 * Returns true if adding `fromId -> toId` (i.e. `toId` depends on `fromId`)
 * would introduce a dependency cycle or self-dependency, using a pre-built item map.
 */
export function wouldCreateCycleWithMap(
  map: Map<string, GanttItem>,
  fromId: string,
  toId: string,
): boolean {
  if (fromId === toId) return true;
  // Check if `toId` is already an ancestor (transitive dependency) of `fromId`
  const visited = new Set<string>();
  const stack: string[] = [fromId];
  while (stack.length > 0) {
    const currId = stack.pop()!;
    if (visited.has(currId)) continue;
    visited.add(currId);
    const node = map.get(currId);
    if (!node || node.type === 'group' || !node.dependsOn) continue;
    for (const depId of node.dependsOn) {
      if (depId === toId) return true;
      if (!visited.has(depId)) stack.push(depId);
    }
  }
  return false;
}

/**
 * Returns true if adding `fromId -> toId` (i.e. `toId` depends on `fromId`)
 * would introduce a dependency cycle or self-dependency.
 */
export function wouldCreateCycle(
  items: GanttItem[],
  fromId: string,
  toId: string,
): boolean {
  if (fromId === toId) return true;
  return wouldCreateCycleWithMap(collectItemMap(items), fromId, toId);
}

export function addDependencyLink(
  items: GanttItem[],
  fromId: string,
  toId: string,
): GanttItem[] {
  const fromItem = findItemById(items, fromId);
  const toItem = findItemById(items, toId);
  if (!fromItem || !toItem || fromItem.type === 'group' || toItem.type === 'group') {
    return items;
  }
  if (wouldCreateCycle(items, fromId, toId)) {
    return items;
  }
  if (toItem.dependsOn?.includes(fromId)) {
    return items;
  }
  return updateItemById(items, toId, (item) => {
    if (item.type === 'group') return item;
    return {
      ...item,
      dependsOn: [...(item.dependsOn ?? []), fromId],
    };
  });
}

export function removeDependencyLink(
  items: GanttItem[],
  fromId: string,
  toId: string,
): GanttItem[] {
  return updateItemById(items, toId, (item) => {
    if (item.type === 'group' || !item.dependsOn) return item;
    const filtered = item.dependsOn.filter((id) => id !== fromId);
    return {
      ...item,
      dependsOn: filtered.length > 0 ? filtered : undefined,
    };
  });
}

export function getDependencyCandidates(
  items: GanttItem[],
  targetId: string,
  prebuiltMap?: Map<string, GanttItem>,
): { id: string; name: string; type: 'task' | 'milestone' }[] {
  const map = prebuiltMap ?? collectItemMap(items);
  const target = map.get(targetId);
  const existing = new Set(
    target && target.type !== 'group' ? (target.dependsOn ?? []) : [],
  );

  // Build reverse adjacency map (predecessor -> dependents) in O(N + E),
  // then run a single DFS from `targetId` to find all nodes that transitively
  // depend on `targetId` (adding them as predecessors would form a cycle).
  const dependentsOf = new Map<string, string[]>();
  for (const item of map.values()) {
    if (item.type === 'group' || !item.dependsOn || item.dependsOn.length === 0) {
      continue;
    }
    for (const depId of item.dependsOn) {
      let list = dependentsOf.get(depId);
      if (!list) {
        list = [];
        dependentsOf.set(depId, list);
      }
      list.push(item.id);
    }
  }

  const forbidden = new Set<string>([targetId]);
  const stack: string[] = [targetId];
  while (stack.length > 0) {
    const curr = stack.pop()!;
    const deps = dependentsOf.get(curr);
    if (!deps) continue;
    for (const nextId of deps) {
      if (!forbidden.has(nextId)) {
        forbidden.add(nextId);
        stack.push(nextId);
      }
    }
  }

  const candidates: { id: string; name: string; type: 'task' | 'milestone' }[] = [];

  function walk(list: GanttItem[]) {
    for (const item of list) {
      if (item.type !== 'group') {
        if (!forbidden.has(item.id) && !existing.has(item.id)) {
          candidates.push({ id: item.id, name: item.name, type: item.type });
        }
      }
      const children = getChildren(item);
      if (children.length > 0) walk(children);
    }
  }

  walk(items);
  return candidates;
}

export function addChildItem(
  items: GanttItem[],
  parentId: string | null,
  newItem: GanttItem,
): GanttItem[] {
  if (parentId === null) {
    return [...items, newItem];
  }
  return updateItemById(items, parentId, (parent) => {
    if (parent.type === 'group') {
      return { ...parent, collapsed: false, children: [...parent.children, newItem] };
    }
    if (parent.type === 'task') {
      return {
        ...parent,
        collapsed: false,
        children: [...(parent.children ?? []), newItem],
      };
    }
    return parent;
  });
}

export function moveItemVertical(
  items: GanttItem[],
  id: string,
  direction: 'up' | 'down',
): GanttItem[] {
  const idx = items.findIndex((it) => it.id === id);
  if (idx !== -1) {
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= items.length) return items;
    const copy = [...items];
    const [removed] = copy.splice(idx, 1);
    copy.splice(targetIdx, 0, removed);
    return copy;
  }

  let changed = false;
  const next = items.map((item) => {
    if (item.type === 'group') {
      const moved = moveItemVertical(item.children, id, direction);
      if (moved !== item.children) {
        changed = true;
        return { ...item, children: moved };
      }
    } else if (item.type === 'task' && item.children && item.children.length > 0) {
      const moved = moveItemVertical(item.children, id, direction);
      if (moved !== item.children) {
        changed = true;
        return { ...item, children: moved };
      }
    }
    return item;
  });
  return changed ? next : items;
}

export function indentItem(items: GanttItem[], id: string): GanttItem[] {
  const idx = items.findIndex((it) => it.id === id);
  if (idx > 0) {
    const prev = items[idx - 1];
    if (prev.type === 'group' || prev.type === 'task') {
      const item = items[idx];
      const next = [...items];
      next.splice(idx, 1);
      next[idx - 1] =
        prev.type === 'group'
          ? { ...prev, collapsed: false, children: [...prev.children, item] }
          : { ...prev, collapsed: false, children: [...(prev.children ?? []), item] };
      return next;
    }
    return items;
  }

  let changed = false;
  const next = items.map((item) => {
    if (item.type === 'group') {
      const updated = indentItem(item.children, id);
      if (updated !== item.children) {
        changed = true;
        return { ...item, children: updated };
      }
    } else if (item.type === 'task' && item.children && item.children.length > 0) {
      const updated = indentItem(item.children, id);
      if (updated !== item.children) {
        changed = true;
        return { ...item, children: updated };
      }
    }
    return item;
  });
  return changed ? next : items;
}

export function outdentItem(items: GanttItem[], id: string): GanttItem[] {
  for (let i = 0; i < items.length; i++) {
    const parent = items[i];
    const children = getChildren(parent);
    const childIdx = children.findIndex((c) => c.id === id);
    if (childIdx !== -1) {
      const child = children[childIdx];
      const remaining = [...children];
      remaining.splice(childIdx, 1);
      const updatedParent: GanttItem =
        parent.type === 'group'
          ? { ...parent, children: remaining }
          : { ...(parent as TaskItem), children: remaining };
      const next = [...items];
      next.splice(i, 1, updatedParent, child);
      return next;
    }
    if (children.length > 0) {
      const recursed = outdentItem(children, id);
      if (recursed !== children) {
        const next = [...items];
        next[i] =
          parent.type === 'group'
            ? { ...parent, children: recursed }
            : { ...(parent as TaskItem), children: recursed };
        return next;
      }
    }
  }
  return items;
}

export function duplicateItemById(items: GanttItem[], id: string): {
  items: GanttItem[];
  newId: string | null;
} {
  let createdId: string | null = null;

  function cloneWithFreshIds(node: GanttItem, isRoot: boolean): GanttItem {
    const nextId = createItemId(node.type);
    if (isRoot) createdId = nextId;
    const suffix = isRoot ? ' (Copy)' : '';
    if (node.type === 'group') {
      return {
        ...node,
        id: nextId,
        name: `${node.name}${suffix}`,
        children: node.children.map((c) => cloneWithFreshIds(c, false)),
      };
    }
    if (node.type === 'task') {
      return {
        ...node,
        id: nextId,
        name: `${node.name}${suffix}`,
        dependsOn: undefined,
        children: node.children?.map((c) => cloneWithFreshIds(c, false)),
      };
    }
    return {
      ...node,
      id: nextId,
      name: `${node.name}${suffix}`,
      dependsOn: undefined,
    };
  }

  function insertAfter(list: GanttItem[]): GanttItem[] {
    const idx = list.findIndex((it) => it.id === id);
    if (idx !== -1) {
      const copy = [...list];
      copy.splice(idx + 1, 0, cloneWithFreshIds(list[idx], true));
      return copy;
    }
    let changed = false;
    const next = list.map((item) => {
      if (item.type === 'group') {
        const res = insertAfter(item.children);
        if (res !== item.children) {
          changed = true;
          return { ...item, children: res };
        }
      } else if (item.type === 'task' && item.children && item.children.length > 0) {
        const res = insertAfter(item.children);
        if (res !== item.children) {
          changed = true;
          return { ...item, children: res };
        }
      }
      return item;
    });
    return changed ? next : list;
  }

  return { items: insertAfter(items), newId: createdId };
}

export function getProjectDateBounds(
  items: GanttItem[],
  zoom: ZoomLevel,
  tight = false,
): { startDay: number; endDay: number } {
  const rollup = computeRollup(items);
  const today = parseIsoToEpochDay(todayIso())!;

  const rawStart = rollup.start ? (parseIsoToEpochDay(rollup.start) ?? today - 7) : today - 7;
  const rawEnd = rollup.end ? (parseIsoToEpochDay(rollup.end) ?? today + 28) : today + 28;

  if (tight) {
    const span = Math.max(1, rawEnd - rawStart + 1);
    const padBefore = span > 1800 ? 30 : span > 120 ? 3 : 1;
    const padAfter = span > 1800 ? 45 : span > 120 ? 5 : 2;
    return {
      startDay: rawStart - padBefore,
      endDay: rawEnd + 1 + padAfter,
    };
  }

  const padBefore =
    zoom === 'day'
      ? 4
      : zoom === 'week'
        ? 7
        : zoom === 'month'
          ? 14
          : zoom === 'quarter'
            ? 28
            : zoom === 'year'
              ? 60
              : 180;
  const padAfter =
    zoom === 'day'
      ? 10
      : zoom === 'week'
        ? 21
        : zoom === 'month'
          ? 35
          : zoom === 'quarter'
            ? 60
            : zoom === 'year'
              ? 120
              : 365;

  const minSpan =
    zoom === 'day'
      ? 24
      : zoom === 'week'
        ? 56
        : zoom === 'month'
          ? 150
          : zoom === 'quarter'
            ? 270
            : zoom === 'year'
              ? 730
              : 3650;

  const startDay = rawStart - padBefore;
  const endDay = Math.max(rawEnd + 1 + padAfter, startDay + minSpan);

  return { startDay, endDay };
}

export function createDefaultTask(referenceIso?: string): TaskItem {
  const start = referenceIso ?? todayIso();
  return {
    id: createItemId('task'),
    type: 'task',
    name: 'New Task',
    start,
    end: addDays(start, 6),
    progress: 0,
  };
}

export function createDefaultMilestone(referenceIso?: string): MilestoneItem {
  return {
    id: createItemId('ms'),
    type: 'milestone',
    name: 'New Milestone',
    date: referenceIso ?? todayIso(),
    color: 'rose',
  };
}

export function createDefaultGroup(color: ItemColor = 'indigo'): GroupItem {
  return {
    id: createItemId('grp'),
    type: 'group',
    name: 'New Phase',
    color,
    collapsed: false,
    children: [],
  };
}

export function collectUsedColors(rows: FlatRow[]): ItemColor[] {
  const seen = new Set<string>();
  const result: ItemColor[] = [];
  for (const row of rows) {
    if (!seen.has(row.resolvedColor)) {
      seen.add(row.resolvedColor);
      result.push(row.resolvedColor);
    }
  }
  return result;
}

export function shiftItemDates(item: GanttItem, deltaDays: number): GanttItem {
  if (deltaDays === 0) return item;
  if (item.type === 'milestone') {
    return { ...item, date: addDays(item.date, deltaDays) };
  }
  if (item.type === 'task') {
    return {
      ...item,
      start: addDays(item.start, deltaDays),
      end: addDays(item.end, deltaDays),
      children: item.children?.map((c) => shiftItemDates(c, deltaDays)),
    };
  }
  return {
    ...item,
    children: item.children.map((c) => shiftItemDates(c, deltaDays)),
  };
}

export function formatBoundsLabel(startDay: number, endDay: number): string {
  return `${epochDayToIso(startDay)} → ${epochDayToIso(endDay - 1)}`;
}
