import { useEffect, useMemo, useState } from 'react';
import { Copy, GitBranch, Plus, Sparkles, Tag, Trash2, X } from 'lucide-react';
import { CharmPicker } from '@/components/CharmIcon';
import { addDays, inclusiveDurationDays, isValidIsoDate, maxIso } from '@/core/dates';
import { ASSIGNEE_FIELD } from '@/core/metadata';
import { getSwatch, PALETTES, THEME_TOKENS } from '@/core/themes';
import {
  createDefaultTask,
  getDependencyCandidates,
} from '@/core/tree';
import {
  COLOR_TOKENS,
  isHexColor,
  normalizeHexColor,
  type ColorToken,
  type GanttItem,
} from '@/core/types';
import { useGanttStore } from '@/store/useGanttStore';

const MAX_DEP_OPTIONS = 150;
const MAX_DATALIST_OPTIONS = 100;

export function InspectorPanel() {
  const {
    project,
    itemMap,
    metadataFields,
    selectedItem,
    selectItem,
    updateItem,
    setItemMeta,
    addItem,
    addDependency,
    removeDependency,
    addVisibleColumn,
    duplicateItem,
    deleteItem,
  } = useGanttStore();

  const [hexDraft, setHexDraft] = useState('#6366F1');
  const [newFieldKey, setNewFieldKey] = useState('');
  const [newFieldVal, setNewFieldVal] = useState('');
  const [depSearch, setDepSearch] = useState('');

  const projectFields = useMemo(
    () => metadataFields.filter((f) => !f.isBuiltIn || f.name !== ASSIGNEE_FIELD),
    [metadataFields],
  );

  const resolvedSwatch = useMemo(() => {
    if (!selectedItem) return null;
    const color = selectedItem.color ?? 'indigo';
    return getSwatch(project.settings.palette, color, project.settings.theme);
  }, [selectedItem, project.settings.palette, project.settings.theme]);

  useEffect(() => {
    if (!selectedItem) return;
    setDepSearch('');
    if (selectedItem.color && isHexColor(selectedItem.color)) {
      setHexDraft(normalizeHexColor(selectedItem.color) ?? '#6366F1');
    } else if (resolvedSwatch) {
      setHexDraft(resolvedSwatch.bar.toUpperCase());
    }
  }, [selectedItem?.id, selectedItem?.color, resolvedSwatch?.bar]);

  const depCandidates = useMemo(() => {
    if (!selectedItem || selectedItem.type === 'group') return [];
    return getDependencyCandidates(project.items, selectedItem.id, itemMap);
  }, [project.items, selectedItem, itemMap]);

  const visibleDepCandidates = useMemo(() => {
    const q = depSearch.trim().toLowerCase();
    if (!q) return depCandidates.slice(0, MAX_DEP_OPTIONS);
    const out: typeof depCandidates = [];
    for (const c of depCandidates) {
      if (c.name.toLowerCase().includes(q) || c.id.toLowerCase().includes(q)) {
        out.push(c);
        if (out.length >= MAX_DEP_OPTIONS) break;
      }
    }
    return out;
  }, [depCandidates, depSearch]);

  if (!selectedItem) return null;

  const { settings } = project;
  const theme = THEME_TOKENS[settings.theme];
  const isDark = settings.theme === 'dark';

  const inputCls = isDark
    ? 'w-full rounded-lg border border-[#252D3C] bg-[#090B0E] px-2.5 py-1.5 text-xs text-zinc-100 focus:outline-none focus:border-indigo-400'
    : 'w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 focus:outline-none focus:border-indigo-500';

  const labelCls = 'block text-[10.5px] font-semibold uppercase tracking-wider opacity-60 mb-1.5';

  const handleConvertType = (target: 'task' | 'milestone') => {
    if (selectedItem.type === target || selectedItem.type === 'group') return;
    updateItem(selectedItem.id, (item): GanttItem => {
      if (item.type === 'task' && target === 'milestone') {
        return {
          id: item.id,
          type: 'milestone',
          name: item.name,
          date: item.end,
          color: item.color ?? 'rose',
          assignee: item.assignee,
          notes: item.notes,
          dependsOn: item.dependsOn,
        };
      }
      if (item.type === 'milestone' && target === 'task') {
        return {
          id: item.id,
          type: 'task',
          name: item.name,
          start: item.date,
          end: addDays(item.date, 4),
          progress: 0,
          color: item.color,
          assignee: item.assignee,
          notes: item.notes,
          dependsOn: item.dependsOn,
        };
      }
      return item;
    });
  };

  const applyCustomHex = (raw: string) => {
    setHexDraft(raw);
    const normalized = normalizeHexColor(raw);
    if (normalized) {
      updateItem(selectedItem.id, (it) => ({ ...it, color: normalized }));
    }
  };

  const currentDeps =
    selectedItem.type !== 'group' ? (selectedItem.dependsOn ?? []) : [];

  return (
    <aside
      className="w-80 shrink-0 border-l flex flex-col overflow-hidden z-20"
      style={{
        backgroundColor: theme.sidebarBg,
        borderColor: theme.divider,
        color: theme.textPrimary,
      }}
    >
      {/* Header */}
      <div
        className="h-12 px-4 border-b flex items-center justify-between shrink-0"
        style={{
          backgroundColor: theme.headerBg,
          borderColor: theme.divider,
        }}
      >
        <span className="text-xs font-semibold capitalize">
          {selectedItem.type === 'group' ? 'Phase Details' : `${selectedItem.type} Details`}
        </span>
        <button
          type="button"
          onClick={() => selectItem(null)}
          className={`p-1 rounded-md cursor-pointer ${
            isDark ? 'hover:bg-white/10 text-zinc-400' : 'hover:bg-zinc-200/70 text-zinc-500'
          }`}
          aria-label="Close inspector"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Name */}
        <div>
          <label className={labelCls}>Title</label>
          <input
            type="text"
            value={selectedItem.name}
            onChange={(e) =>
              updateItem(selectedItem.id, (it) => ({ ...it, name: e.target.value }))
            }
            className={inputCls}
          />
        </div>

        {/* Type switcher (Task <-> Milestone) */}
        {selectedItem.type !== 'group' && (
          <div>
            <label className={labelCls}>Item Type</label>
            <div className="grid grid-cols-2 gap-1.5">
              {(['task', 'milestone'] as const).map((t) => {
                const active = selectedItem.type === t;
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => handleConvertType(t)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border capitalize cursor-pointer transition-colors ${
                      active
                        ? isDark
                          ? 'border-indigo-400/70 bg-indigo-500/15 text-indigo-200'
                          : 'border-indigo-500 bg-indigo-50 text-indigo-700'
                        : isDark
                          ? 'border-[#252D3C] text-zinc-400 hover:bg-white/[0.04]'
                          : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50'
                    }`}
                  >
                    {t}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Dates */}
        {selectedItem.type === 'task' && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>Start Date</label>
                <input
                  type="date"
                  style={{ colorScheme: isDark ? 'dark' : 'light' }}
                  value={selectedItem.start}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!isValidIsoDate(val)) return;
                    updateItem(selectedItem.id, (it) =>
                      it.type === 'task'
                        ? { ...it, start: val, end: maxIso(val, it.end) }
                        : it,
                    );
                  }}
                  className={`${inputCls} tabular-nums`}
                />
              </div>
              <div>
                <label className={labelCls}>End Date</label>
                <input
                  type="date"
                  style={{ colorScheme: isDark ? 'dark' : 'light' }}
                  value={selectedItem.end}
                  min={selectedItem.start}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!isValidIsoDate(val)) return;
                    updateItem(selectedItem.id, (it) =>
                      it.type === 'task'
                        ? { ...it, end: maxIso(it.start, val) }
                        : it,
                    );
                  }}
                  className={`${inputCls} tabular-nums`}
                />
              </div>
            </div>
            <div
              className={`text-[11px] tabular-nums px-2.5 py-1.5 rounded-lg flex items-center justify-between ${
                isDark ? 'bg-white/[0.04] text-zinc-300' : 'bg-zinc-50 text-zinc-600'
              }`}
            >
              <span>Duration</span>
              <span className="font-semibold">
                {inclusiveDurationDays(selectedItem.start, selectedItem.end)} days
              </span>
            </div>
          </div>
        )}

        {selectedItem.type === 'milestone' && (
          <div>
            <label className={labelCls}>Target Date</label>
            <input
              type="date"
              style={{ colorScheme: isDark ? 'dark' : 'light' }}
              value={selectedItem.date}
              onChange={(e) => {
                const val = e.target.value;
                if (!isValidIsoDate(val)) return;
                updateItem(selectedItem.id, (it) =>
                  it.type === 'milestone' ? { ...it, date: val } : it,
                );
              }}
              className={`${inputCls} tabular-nums`}
            />
          </div>
        )}

        {/* Progress slider for leaf tasks */}
        {selectedItem.type === 'task' &&
          (!selectedItem.children || selectedItem.children.length === 0) && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-[10.5px] font-semibold uppercase tracking-wider opacity-60">
                  Progress
                </label>
                <span className="text-xs font-semibold tabular-nums">
                  {Math.round(selectedItem.progress ?? 0)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={selectedItem.progress ?? 0}
                onChange={(e) =>
                  updateItem(selectedItem.id, (it) =>
                    it.type === 'task' ? { ...it, progress: Number(e.target.value) } : it,
                  )
                }
                className="w-full accent-indigo-600 cursor-pointer"
              />
            </div>
          )}

        {/* Color Swatch Picker + Custom Hex Color */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-[10.5px] font-semibold uppercase tracking-wider opacity-60">
              Color
            </label>
            {selectedItem.color && (
              <button
                type="button"
                onClick={() =>
                  updateItem(selectedItem.id, (it) => ({ ...it, color: undefined }))
                }
                className="text-[10.5px] text-indigo-500 hover:underline cursor-pointer"
              >
                Reset to inherit
              </button>
            )}
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {COLOR_TOKENS.map((tok: ColorToken) => {
              const sw = getSwatch(settings.palette, tok, settings.theme);
              const active = selectedItem.color === tok;
              return (
                <button
                  key={tok}
                  type="button"
                  title={PALETTES[settings.palette].colors[tok].label}
                  onClick={() =>
                    updateItem(selectedItem.id, (it) => ({ ...it, color: tok }))
                  }
                  className={`h-7 rounded-lg flex items-center justify-center border transition-all cursor-pointer ${
                    active
                      ? isDark
                        ? 'border-white scale-105'
                        : 'border-zinc-900 scale-105'
                      : 'border-transparent hover:scale-105'
                  }`}
                  style={{ backgroundColor: sw.bar }}
                >
                  {active && (
                    <span className="w-2 h-2 rounded-full bg-white shadow-xs" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Custom Hex Color Picker */}
          <div className="mt-2.5 flex items-center gap-2">
            <label
              className={`relative w-8 h-8 rounded-lg border overflow-hidden shrink-0 cursor-pointer ${
                selectedItem.color && isHexColor(selectedItem.color)
                  ? isDark
                    ? 'border-white ring-1 ring-white/40'
                    : 'border-zinc-900 ring-1 ring-zinc-900/20'
                  : isDark
                    ? 'border-[#252D3C]'
                    : 'border-zinc-200'
              }`}
              title="Pick custom color"
            >
              <input
                type="color"
                aria-label="Custom color picker"
                value={normalizeHexColor(hexDraft) ?? '#6366F1'}
                onChange={(e) => applyCustomHex(e.target.value)}
                className="absolute inset-0 w-12 h-12 -top-2 -left-2 cursor-pointer border-0 p-0"
              />
            </label>
            <input
              type="text"
              aria-label="Custom hex color"
              value={hexDraft}
              onChange={(e) => applyCustomHex(e.target.value)}
              placeholder="#6366F1"
              maxLength={7}
              className={`${inputCls} font-mono-code uppercase`}
            />
          </div>
        </div>

        {/* Category / Item Charm / Icon Picker */}
        <div className="pt-2 border-t border-current/10 space-y-2">
          <div className="flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 opacity-60" />
            <label className="text-[10.5px] font-semibold uppercase tracking-wider opacity-60">
              Charm / Icon
            </label>
          </div>
          <CharmPicker
            value={selectedItem.icon}
            onChange={(nextIcon) =>
              updateItem(selectedItem.id, (it) => ({ ...it, icon: nextIcon }))
            }
            isDark={isDark}
          />
        </div>

        {/* Dependencies (Predecessors) */}
        {selectedItem.type !== 'group' && (
          <div className="pt-1 border-t border-current/10">
            <div className="flex items-center gap-1.5 mb-2">
              <GitBranch className="w-3.5 h-3.5 opacity-60" />
              <label className="text-[10.5px] font-semibold uppercase tracking-wider opacity-60">
                Depends On (Predecessors)
              </label>
            </div>

            {currentDeps.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mb-2">
                {currentDeps.map((depId) => {
                  const pred = itemMap.get(depId);
                  return (
                    <span
                      key={depId}
                      className={`inline-flex items-center gap-1 max-w-full px-2 py-1 rounded-md text-[11px] font-medium border ${
                        isDark
                          ? 'bg-white/[0.05] border-[#252D3C] text-zinc-200'
                          : 'bg-zinc-100 border-zinc-200 text-zinc-700'
                      }`}
                    >
                      <span className="truncate max-w-44">{pred?.name ?? depId}</span>
                      <button
                        type="button"
                        onClick={() => removeDependency(depId, selectedItem.id)}
                        title="Remove dependency"
                        className="opacity-60 hover:opacity-100 cursor-pointer shrink-0"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  );
                })}
              </div>
            )}

            {depCandidates.length > MAX_DEP_OPTIONS && (
              <input
                type="text"
                aria-label="Filter predecessor candidates"
                value={depSearch}
                onChange={(e) => setDepSearch(e.target.value)}
                placeholder={`Filter ${depCandidates.length.toLocaleString()} predecessors…`}
                className={`${inputCls} mb-1.5`}
              />
            )}

            <select
              aria-label="Add dependency"
              value=""
              onChange={(e) => {
                if (e.target.value) {
                  addDependency(e.target.value, selectedItem.id);
                }
              }}
              disabled={visibleDepCandidates.length === 0}
              className={`${inputCls} cursor-pointer disabled:opacity-45`}
            >
              <option value="">
                {visibleDepCandidates.length > 0
                  ? depCandidates.length > MAX_DEP_OPTIONS && !depSearch.trim()
                    ? `+ Add predecessor (first ${MAX_DEP_OPTIONS} of ${depCandidates.length.toLocaleString()})…`
                    : '+ Add predecessor…'
                  : 'No available predecessors'}
              </option>
              {visibleDepCandidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.type === 'milestone' ? '◆ ' : ''}
                  {c.name}
                </option>
              ))}
            </select>
            <p className="text-[10.5px] opacity-55 mt-1.5 leading-snug">
              Tip: You can also drag from the connector dot on any bar&apos;s right edge onto another item.
            </p>
          </div>
        )}

        {/* Custom Metadata Fields (arbitrary key-value pairs) */}
        <div className="pt-2 border-t border-current/10 space-y-2.5">
          <div className="flex items-center gap-1.5">
            <Tag className="w-3.5 h-3.5 opacity-60" />
            <label className="text-[10.5px] font-semibold uppercase tracking-wider opacity-60">
              Metadata Fields
            </label>
          </div>

          {projectFields.length > 0 && (
            <div className="space-y-2">
              {projectFields.map((field) => {
                const listId = `pg-meta-suggest-${field.name.replace(/[^a-zA-Z0-9]/g, '_')}`;
                const val = selectedItem.meta?.[field.name] ?? '';
                return (
                  <div key={field.name} className="flex items-center gap-1.5">
                    <span
                      className="w-22 shrink-0 text-[11px] font-medium opacity-75 truncate"
                      title={field.name}
                    >
                      {field.name}
                    </span>
                    <input
                      type="text"
                      list={listId}
                      aria-label={`Metadata ${field.name}`}
                      value={val}
                      placeholder="—"
                      onChange={(e) => setItemMeta(selectedItem.id, field.name, e.target.value)}
                      className={`${inputCls} flex-1 min-w-0`}
                    />
                    <datalist id={listId}>
                      {(field.values.length <= MAX_DATALIST_OPTIONS
                        ? field.values
                        : val.trim()
                          ? field.values
                              .filter((opt) =>
                                opt.toLowerCase().includes(val.trim().toLowerCase()),
                              )
                              .slice(0, MAX_DATALIST_OPTIONS)
                          : field.values.slice(0, MAX_DATALIST_OPTIONS)
                      ).map((opt) => (
                        <option key={opt} value={opt} />
                      ))}
                    </datalist>
                    {val && (
                      <button
                        type="button"
                        onClick={() => setItemMeta(selectedItem.id, field.name, null)}
                        title={`Clear ${field.name}`}
                        className="p-1 opacity-50 hover:opacity-100 cursor-pointer shrink-0"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Add brand-new custom metadata key + value */}
          <div className="flex items-center gap-1.5 pt-1">
            <input
              type="text"
              aria-label="New metadata field name"
              value={newFieldKey}
              onChange={(e) => setNewFieldKey(e.target.value)}
              placeholder="Field (e.g. Voltage)"
              className={`${inputCls} w-28 shrink-0`}
            />
            <input
              type="text"
              aria-label="New metadata field value"
              value={newFieldVal}
              onChange={(e) => setNewFieldVal(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && newFieldKey.trim()) {
                  setItemMeta(selectedItem.id, newFieldKey.trim(), newFieldVal.trim());
                  addVisibleColumn(newFieldKey.trim());
                  setNewFieldKey('');
                  setNewFieldVal('');
                }
              }}
              placeholder="Value"
              className={`${inputCls} flex-1 min-w-0`}
            />
            <button
              type="button"
              disabled={!newFieldKey.trim()}
              onClick={() => {
                if (!newFieldKey.trim()) return;
                setItemMeta(selectedItem.id, newFieldKey.trim(), newFieldVal.trim());
                addVisibleColumn(newFieldKey.trim());
                setNewFieldKey('');
                setNewFieldVal('');
              }}
              title="Add metadata field"
              className="p-1.5 rounded-lg bg-indigo-600 text-white disabled:opacity-35 cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Assignee & Notes */}
        {selectedItem.type !== 'group' && (
          <>
            <div>
              <label className={labelCls}>Owner / Tag</label>
              <input
                type="text"
                value={selectedItem.assignee ?? ''}
                placeholder="e.g. Maya, Platform Team"
                onChange={(e) =>
                  updateItem(selectedItem.id, (it) =>
                    it.type !== 'group' ? { ...it, assignee: e.target.value } : it,
                  )
                }
                className={inputCls}
              />
            </div>

            <div>
              <label className={labelCls}>Notes</label>
              <textarea
                rows={3}
                value={selectedItem.notes ?? ''}
                placeholder="Optional context or deliverables…"
                onChange={(e) =>
                  updateItem(selectedItem.id, (it) =>
                    it.type !== 'group' ? { ...it, notes: e.target.value } : it,
                  )
                }
                className={`${inputCls} resize-none`}
              />
            </div>
          </>
        )}
      </div>

      {/* Footer Actions */}
      <div
        className="p-3 border-t space-y-1.5 shrink-0"
        style={{
          backgroundColor: theme.headerBg,
          borderColor: theme.divider,
        }}
      >
        {selectedItem.type !== 'milestone' && (
          <button
            type="button"
            onClick={() => {
              const refDate =
                selectedItem.type === 'task' ? selectedItem.start : undefined;
              addItem(selectedItem.id, createDefaultTask(refDate), true);
            }}
            className={`w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
              isDark
                ? 'border-[#252D3C] hover:bg-white/[0.06] text-zinc-200'
                : 'border-zinc-200 hover:bg-zinc-100 text-zinc-700'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>
              {selectedItem.type === 'group' ? 'Add Task to Phase' : 'Add Subtask'}
            </span>
          </button>
        )}

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => duplicateItem(selectedItem.id)}
            className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
              isDark
                ? 'border-[#252D3C] hover:bg-white/[0.06] text-zinc-300'
                : 'border-zinc-200 hover:bg-zinc-100 text-zinc-700'
            }`}
          >
            <Copy className="w-3.5 h-3.5" />
            <span>Duplicate</span>
          </button>
          <button
            type="button"
            onClick={() => deleteItem(selectedItem.id)}
            className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
              isDark
                ? 'border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300'
                : 'border-rose-200 bg-rose-50/70 hover:bg-rose-100 text-rose-700'
            }`}
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
