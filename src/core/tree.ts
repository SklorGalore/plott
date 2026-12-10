import {
  addDays,
  epochDayToIso,
  maxIso,
  minIso,
  parseIsoToEpochDay,
  todayIso,
} from './dates';
import type {
  ColorToken,
  FlatRow,
  GanttItem,
  GroupItem,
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

interface RollupStats {
  start: string | null;
  end: string | null;
  weightedProgressSum: number;
  progressCount: number;
}

function computeRollup(items: GanttItem[]): RollupStats {
  let start: string | null = null;
  let end: string | null = null;
  let weightedProgressSum = 0;
  let progressCount = 0;

  for (const item of items) {
    if (item.type === 'milestone') {
      start = start ? minIso(start, item.date) : item.date;
      end = end ? maxIso(end, item.date) : item.date;
    } else if (item.type === 'task') {
      const childRollup =
        item.children && item.children.length > 0 ? computeRollup(item.children) : null;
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
      const childRollup = computeRollup(item.children);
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
  defaultColor: ColorToken = 'indigo',
): FlatRow[] {
  const rows: FlatRow[] = [];

  function walk(
    list: GanttItem[],
    depth: number,
    parentId: string | null,
    inheritedColor: ColorToken,
  ) {
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      const resolvedColor: ColorToken = item.color ?? inheritedColor;
      const children = getChildren(item);
      const hasChildren = children.length > 0;
      const isCollapsed = Boolean(item.type !== 'milestone' && item.collapsed);

      let computedStart: string | null = null;
      let computedEnd: string | null = null;
      let computedProgress: number | null = null;
      let isSummary = false;

      if (item.type === 'group') {
        isSummary = true;
        const rollup = computeRollup(item.children);
        computedStart = rollup.start;
        computedEnd = rollup.end;
        computedProgress =
          rollup.progressCount > 0
            ? Math.round(rollup.weightedProgressSum / rollup.progressCount)
            : null;
      } else if (item.type === 'task') {
        if (hasChildren) {
          const rollup = computeRollup(children);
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
        computedStart,
        computedEnd,
        computedProgress,
        isSummary,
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

export function deleteItemById(items: GanttItem[], id: string): GanttItem[] {
  let changed = false;
  const next: GanttItem[] = [];
  for (const item of items) {
    if (item.id === id) {
      changed = true;
      continue;
    }
    if (item.type === 'group') {
      const updatedChildren = deleteItemById(item.children, id);
      if (updatedChildren !== item.children) {
        changed = true;
        next.push({ ...item, children: updatedChildren });
        continue;
      }
    } else if (item.type === 'task' && item.children && item.children.length > 0) {
      const updatedChildren = deleteItemById(item.children, id);
      if (updatedChildren !== item.children) {
        changed = true;
        next.push({ ...item, children: updatedChildren });
        continue;
      }
    }
    next.push(item);
  }
  return changed ? next : items;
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

/**
 * Indent an item so it becomes the last child of its immediately preceding sibling
 * (if that sibling is a group or task).
 */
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

/**
 * Outdent an item so it moves up one level, placed immediately after its current parent.
 */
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
        children: node.children?.map((c) => cloneWithFreshIds(c, false)),
      };
    }
    return {
      ...node,
      id: nextId,
      name: `${node.name}${suffix}`,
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
): { startDay: number; endDay: number } {
  const rollup = computeRollup(items);
  const today = parseIsoToEpochDay(todayIso())!;

  const rawStart = rollup.start ? (parseIsoToEpochDay(rollup.start) ?? today - 7) : today - 7;
  const rawEnd = rollup.end ? (parseIsoToEpochDay(rollup.end) ?? today + 28) : today + 28;

  const padBefore = zoom === 'day' ? 4 : zoom === 'week' ? 7 : zoom === 'month' ? 14 : 28;
  const padAfter = zoom === 'day' ? 10 : zoom === 'week' ? 21 : zoom === 'month' ? 35 : 60;

  // Ensure a pleasant minimum span so empty or single-milestone charts look spacious
  const minSpan = zoom === 'day' ? 24 : zoom === 'week' ? 56 : zoom === 'month' ? 150 : 270;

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

export function createDefaultGroup(color: ColorToken = 'indigo'): GroupItem {
  return {
    id: createItemId('grp'),
    type: 'group',
    name: 'New Phase',
    color,
    collapsed: false,
    children: [],
  };
}

export function collectUsedColors(rows: FlatRow[]): ColorToken[] {
  const seen = new Set<ColorToken>();
  const result: ColorToken[] = [];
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
