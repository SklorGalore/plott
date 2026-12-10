import { useState, type RefObject } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Diamond,
  FolderPlus,
  IndentDecrease,
  IndentIncrease,
  Plus,
  Trash2,
} from 'lucide-react';
import { formatShortDate } from '@/core/dates';
import type { ChartLayout } from '@/core/layout';
import { getSwatch, THEME_TOKENS } from '@/core/themes';
import {
  createDefaultGroup,
  createDefaultMilestone,
  createDefaultTask,
} from '@/core/tree';
import { COLOR_TOKENS, type FlatRow } from '@/core/types';
import { useGanttStore } from '@/store/useGanttStore';

interface TaskSidebarProps {
  layout: ChartLayout;
  width: number;
  scrollRef: RefObject<HTMLDivElement | null>;
  onScroll: () => void;
  hoveredId: string | null;
  onHoverId: (id: string | null) => void;
}

export function TaskSidebar({
  layout,
  width,
  scrollRef,
  onScroll,
  hoveredId,
  onHoverId,
}: TaskSidebarProps) {
  const {
    project,
    selectedId,
    selectItem,
    toggleCollapse,
    updateItem,
    addItem,
    deleteItem,
    moveItem,
    indent,
    outdent,
  } = useGanttStore();

  const { settings } = project;
  const theme = THEME_TOKENS[settings.theme];
  const isDark = settings.theme === 'dark';

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState('');

  const startInlineEdit = (row: FlatRow) => {
    setEditingId(row.id);
    setEditingDraft(row.item.name);
  };

  const commitInlineEdit = () => {
    if (editingId && editingDraft.trim()) {
      updateItem(editingId, (item) => ({ ...item, name: editingDraft.trim() }));
    }
    setEditingId(null);
  };

  const handleAddChild = (row: FlatRow) => {
    const refDate = row.computedStart ?? undefined;
    addItem(row.id, createDefaultTask(refDate), true);
  };

  const handleQuickAddGroup = () => {
    const nextColor = COLOR_TOKENS[project.items.length % COLOR_TOKENS.length];
    addItem(null, createDefaultGroup(nextColor), true);
  };

  const handleQuickAddTask = () => {
    const targetParent =
      selectedId && layout.rows.find((r) => r.id === selectedId)?.item.type === 'group'
        ? selectedId
        : null;
    addItem(targetParent, createDefaultTask(), true);
  };

  const handleQuickAddMilestone = () => {
    const targetParent =
      selectedId && layout.rows.find((r) => r.id === selectedId)?.item.type === 'group'
        ? selectedId
        : null;
    addItem(targetParent, createDefaultMilestone(), true);
  };

  return (
    <aside
      className="flex flex-col shrink-0 border-r select-none relative"
      style={{
        width,
        backgroundColor: theme.sidebarBg,
        borderColor: theme.divider,
      }}
    >
      {/* Sticky Header aligned with Timeline Header */}
      <div
        className="shrink-0 flex items-end justify-between px-3.5 pb-2.5 border-b"
        style={{
          height: layout.headerHeight,
          backgroundColor: theme.headerBg,
          borderColor: theme.divider,
        }}
      >
        <span
          className="text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: theme.textMuted }}
        >
          Workstream / Task
        </span>
        <span className="text-[10.5px] tabular-nums" style={{ color: theme.textMuted }}>
          {layout.rows.length} {layout.rows.length === 1 ? 'row' : 'rows'}
        </span>
      </div>

      {/* Synchronized scrollable rows */}
      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="flex-1 overflow-y-auto overflow-x-hidden"
      >
        <div style={{ minHeight: layout.bodyHeight }}>
          {layout.rows.length === 0 && (
            <div
              className="px-4 py-10 text-center text-xs space-y-2"
              style={{ color: theme.textMuted }}
            >
              <p>No phases or tasks yet.</p>
              <p className="opacity-75">Use the buttons below to start building your timeline.</p>
            </div>
          )}

          {layout.rows.map((row) => {
            const swatch = getSwatch(settings.palette, row.resolvedColor, settings.theme);
            const isSelected = selectedId === row.id;
            const isHovered = hoveredId === row.id;
            const isGroup = row.item.type === 'group';
            const isMilestone = row.item.type === 'milestone';

            let rowBg = 'transparent';
            if (isSelected) rowBg = theme.rowSelectedBg;
            else if (isHovered) rowBg = theme.rowHoverBg;
            else if (isGroup) rowBg = theme.rowAltBg;

            const canIndent =
              row.indexInParent > 0 &&
              layout.rows.some((r) => r.parentId === row.parentId && r.indexInParent === row.indexInParent - 1 && r.item.type !== 'milestone');

            return (
              <div
                key={row.id}
                onClick={() => selectItem(row.id)}
                onDoubleClick={() => startInlineEdit(row)}
                onMouseEnter={() => onHoverId(row.id)}
                onMouseLeave={() => onHoverId(null)}
                className="group relative flex items-center pr-2 border-b transition-colors cursor-pointer"
                style={{
                  height: layout.rowHeight,
                  paddingLeft: 10 + row.depth * 16,
                  backgroundColor: rowBg,
                  borderColor: theme.gridLine,
                }}
              >
                {/* Vertical hierarchy guide lines */}
                {Array.from({ length: row.depth }).map((_, d) => (
                  <span
                    key={d}
                    className="absolute top-0 bottom-0 w-px pointer-events-none"
                    style={{
                      left: 17 + d * 16,
                      backgroundColor: theme.gridLine,
                    }}
                  />
                ))}

                {/* Expand / Collapse toggle */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (row.hasChildren || isGroup) toggleCollapse(row.id);
                  }}
                  className={`w-4 h-4 flex items-center justify-center mr-1 rounded transition-opacity ${
                    row.hasChildren || isGroup
                      ? 'opacity-65 hover:opacity-100 cursor-pointer'
                      : 'opacity-0 pointer-events-none'
                  }`}
                  style={{ color: theme.textSecondary }}
                  aria-label={row.isCollapsed ? 'Expand' : 'Collapse'}
                >
                  {row.isCollapsed ? (
                    <ChevronRight className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>

                {/* Color / type marker */}
                <span className="mr-2 shrink-0 flex items-center justify-center w-3">
                  {isMilestone ? (
                    <span
                      className="w-2 h-2 rounded-[1.5px] rotate-45 block"
                      style={{ backgroundColor: swatch.bar }}
                    />
                  ) : isGroup ? (
                    <span
                      className="w-2 h-2 rounded-full block"
                      style={{ backgroundColor: swatch.bar }}
                    />
                  ) : (
                    <span
                      className="w-2 h-2 rounded-[2.5px] block"
                      style={{
                        backgroundColor: swatch.bar,
                        opacity: row.depth >= 2 ? 0.72 : 1,
                      }}
                    />
                  )}
                </span>

                {/* Name or inline rename input */}
                <div className="min-w-0 flex-1">
                  {editingId === row.id ? (
                    <input
                      autoFocus
                      type="text"
                      value={editingDraft}
                      onChange={(e) => setEditingDraft(e.target.value)}
                      onBlur={commitInlineEdit}
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitInlineEdit();
                        if (e.key === 'Escape') setEditingId(null);
                      }}
                      className={`w-full text-xs px-1.5 py-0.5 rounded border focus:outline-none ${
                        isDark
                          ? 'bg-[#090B0E] border-indigo-400 text-white'
                          : 'bg-white border-indigo-500 text-zinc-900'
                      }`}
                    />
                  ) : (
                    <span
                      className={`block truncate ${
                        isGroup
                          ? 'text-[12.5px] font-semibold'
                          : isMilestone
                            ? 'text-xs font-medium'
                            : row.depth >= 2
                              ? 'text-xs font-normal'
                              : 'text-xs font-medium'
                      }`}
                      style={{
                        color:
                          row.depth >= 2 && !isGroup && !isMilestone
                            ? theme.textSecondary
                            : theme.textPrimary,
                      }}
                    >
                      {row.item.name}
                    </span>
                  )}
                </div>

                {/* Date tag (hidden on hover when quick actions appear) */}
                <span
                  className="ml-2 text-[10.5px] tabular-nums shrink-0 group-hover:hidden"
                  style={{ color: theme.textMuted }}
                >
                  {row.item.type === 'milestone'
                    ? formatShortDate(row.item.date)
                    : row.computedStart
                      ? formatShortDate(row.computedStart)
                      : '—'}
                </span>

                {/* Hover row actions */}
                <div
                  className="hidden group-hover:flex items-center gap-0.5 ml-1 shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  {!isMilestone && (
                    <button
                      type="button"
                      onClick={() => handleAddChild(row)}
                      title={isGroup ? 'Add task inside phase' : 'Add subtask'}
                      className={`p-1 rounded cursor-pointer ${
                        isDark ? 'hover:bg-white/10 text-zinc-300' : 'hover:bg-zinc-200/80 text-zinc-600'
                      }`}
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={row.indexInParent === 0}
                    onClick={() => moveItem(row.id, 'up')}
                    title="Move up"
                    className={`p-1 rounded ${
                      row.indexInParent === 0
                        ? 'opacity-25 cursor-not-allowed'
                        : isDark
                          ? 'hover:bg-white/10 text-zinc-300 cursor-pointer'
                          : 'hover:bg-zinc-200/80 text-zinc-600 cursor-pointer'
                    }`}
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    disabled={row.indexInParent === row.siblingCount - 1}
                    onClick={() => moveItem(row.id, 'down')}
                    title="Move down"
                    className={`p-1 rounded ${
                      row.indexInParent === row.siblingCount - 1
                        ? 'opacity-25 cursor-not-allowed'
                        : isDark
                          ? 'hover:bg-white/10 text-zinc-300 cursor-pointer'
                          : 'hover:bg-zinc-200/80 text-zinc-600 cursor-pointer'
                    }`}
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                  {row.depth > 0 && (
                    <button
                      type="button"
                      onClick={() => outdent(row.id)}
                      title="Outdent"
                      className={`p-1 rounded cursor-pointer ${
                        isDark ? 'hover:bg-white/10 text-zinc-300' : 'hover:bg-zinc-200/80 text-zinc-600'
                      }`}
                    >
                      <IndentDecrease className="w-3 h-3" />
                    </button>
                  )}
                  {canIndent && (
                    <button
                      type="button"
                      onClick={() => indent(row.id)}
                      title="Indent under previous row"
                      className={`p-1 rounded cursor-pointer ${
                        isDark ? 'hover:bg-white/10 text-zinc-300' : 'hover:bg-zinc-200/80 text-zinc-600'
                      }`}
                    >
                      <IndentIncrease className="w-3 h-3" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => deleteItem(row.id)}
                    title="Delete"
                    className={`p-1 rounded cursor-pointer ${
                      isDark
                        ? 'hover:bg-rose-500/20 text-zinc-400 hover:text-rose-300'
                        : 'hover:bg-rose-50 text-zinc-500 hover:text-rose-600'
                    }`}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Bottom quick-add footer */}
      <div
        className="shrink-0 h-11 px-2.5 border-t flex items-center gap-1"
        style={{
          backgroundColor: theme.headerBg,
          borderColor: theme.divider,
        }}
      >
        <button
          type="button"
          onClick={handleQuickAddGroup}
          className={`flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
            isDark
              ? 'text-zinc-300 hover:text-white hover:bg-white/[0.07]'
              : 'text-zinc-600 hover:text-zinc-950 hover:bg-zinc-200/70'
          }`}
        >
          <FolderPlus className="w-3.5 h-3.5" />
          <span>Phase</span>
        </button>
        <button
          type="button"
          onClick={handleQuickAddTask}
          className={`flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
            isDark
              ? 'text-zinc-300 hover:text-white hover:bg-white/[0.07]'
              : 'text-zinc-600 hover:text-zinc-950 hover:bg-zinc-200/70'
          }`}
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Task</span>
        </button>
        <button
          type="button"
          onClick={handleQuickAddMilestone}
          className={`flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
            isDark
              ? 'text-zinc-300 hover:text-white hover:bg-white/[0.07]'
              : 'text-zinc-600 hover:text-zinc-950 hover:bg-zinc-200/70'
          }`}
        >
          <Diamond className="w-3 h-3" />
          <span>Milestone</span>
        </button>
      </div>
    </aside>
  );
}
