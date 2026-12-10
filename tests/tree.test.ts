import { describe, expect, it } from 'vitest';
import {
  addChildItem,
  deleteItemById,
  duplicateItemById,
  findItemById,
  flattenVisibleRows,
  indentItem,
  moveItemVertical,
  outdentItem,
  updateItemById,
} from '@/core/tree';
import type { GanttItem } from '@/core/types';

const sampleTree: GanttItem[] = [
  {
    id: 'g1',
    type: 'group',
    name: 'Phase 1',
    color: 'teal',
    children: [
      {
        id: 't1',
        type: 'task',
        name: 'Task A',
        start: '2026-04-06',
        end: '2026-04-12',
        progress: 100,
      },
      {
        id: 't2',
        type: 'task',
        name: 'Task B',
        start: '2026-04-10',
        end: '2026-04-20',
        progress: 50,
      },
      {
        id: 'm1',
        type: 'milestone',
        name: 'Sign-off',
        date: '2026-04-22',
        color: 'rose',
      },
    ],
  },
];

describe('tree operations', () => {
  it('flattens tree with inherited colors and rolled-up group dates/progress', () => {
    const rows = flattenVisibleRows(sampleTree);
    expect(rows).toHaveLength(4);

    const groupRow = rows[0];
    expect(groupRow.isSummary).toBe(true);
    expect(groupRow.computedStart).toBe('2026-04-06');
    expect(groupRow.computedEnd).toBe('2026-04-22');
    expect(groupRow.computedProgress).toBe(75); // avg of 100 and 50

    expect(rows[1].depth).toBe(1);
    expect(rows[1].resolvedColor).toBe('teal'); // inherited from group
    expect(rows[3].resolvedColor).toBe('rose'); // explicit milestone override
  });

  it('hides descendants when collapsed', () => {
    const collapsed = updateItemById(sampleTree, 'g1', (item) =>
      item.type === 'group' ? { ...item, collapsed: true } : item,
    );
    const rows = flattenVisibleRows(collapsed);
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe('g1');
    expect(rows[0].computedStart).toBe('2026-04-06');
  });

  it('supports vertical reordering, indent, outdent, add, duplicate, and delete', () => {
    const moved = moveItemVertical(sampleTree, 't2', 'up');
    expect(flattenVisibleRows(moved).map((r) => r.id)).toEqual(['g1', 't2', 't1', 'm1']);

    // Indent t2 under t1 -> t2 becomes subtask at depth 2
    const indented = indentItem(sampleTree, 't2');
    const indentedRows = flattenVisibleRows(indented);
    const t2Row = indentedRows.find((r) => r.id === 't2');
    expect(t2Row?.depth).toBe(2);
    expect(t2Row?.parentId).toBe('t1');

    // Outdent t2 back to depth 1
    const outdented = outdentItem(indented, 't2');
    const outdentedRows = flattenVisibleRows(outdented);
    expect(outdentedRows.find((r) => r.id === 't2')?.depth).toBe(1);

    // Add child & delete
    const added = addChildItem(sampleTree, 'g1', {
      id: 't3',
      type: 'task',
      name: 'Task C',
      start: '2026-04-23',
      end: '2026-04-26',
    });
    expect(findItemById(added, 't3')?.name).toBe('Task C');

    const deleted = deleteItemById(added, 't3');
    expect(findItemById(deleted, 't3')).toBeNull();

    // Duplicate
    const dup = duplicateItemById(sampleTree, 't1');
    expect(dup.newId).not.toBeNull();
    expect(flattenVisibleRows(dup.items)).toHaveLength(5);
  });
});
