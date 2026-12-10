import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CalendarRange,
  Check,
  Columns3,
  Filter,
  Palette,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { CharmIcon, CharmPicker } from '@/components/CharmIcon';
import {
  addDays,
  isValidIsoDate,
  parseIsoToEpochDay,
  pickZoomForDateSpan,
  todayIso,
} from '@/core/dates';
import { DAY_WIDTH_BY_ZOOM } from '@/core/layout';
import {
  buildFieldColorMapping,
  hasActiveDateRange,
  hasActiveFilter,
  normalizeDateRange,
  SORT_COL_NAME,
  SORT_COL_START,
} from '@/core/metadata';
import { getSwatch, PALETTES, THEME_TOKENS } from '@/core/themes';
import { COLOR_TOKENS, normalizeHexColor, type ColorToken } from '@/core/types';
import { useGanttStore } from '@/store/useGanttStore';

const MAX_FILTER_VALUES_SHOWN = 100;

interface FilterColorBarProps {
  totalLeafCount: number;
  matchedLeafCount: number;
}

export function FilterColorBar({
  totalLeafCount,
  matchedLeafCount,
}: FilterColorBarProps) {
  const {
    project,
    metadataFields: fields,
    filter,
    sort,
    setFilterQuery,
    setDateRange,
    clearDateRange,
    toggleFilterValue,
    clearFilterField,
    clearFilters,
    clearSort,
    updateSettings,
    toggleVisibleColumn,
    addVisibleColumn,
    setColorByField,
    setFieldValueColor,
    setFieldValueIcon,
  } = useGanttStore();

  const { settings } = project;
  const isDark = settings.theme === 'dark';
  const theme = THEME_TOKENS[settings.theme];

  const [openMenu, setOpenMenu] = useState<'none' | 'columns' | 'filter' | 'date-range' | 'color-val'>('none');
  const [editingColorValue, setEditingColorValue] = useState<string | null>(null);
  const [newColDraft, setNewColDraft] = useState('');
  const [selectedFilterField, setSelectedFilterField] = useState<string>('');
  const [filterValueSearch, setFilterValueSearch] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  // Pick a sensible active field tab inside the Filter popover
  useEffect(() => {
    if (fields.length > 0 && !fields.some((f) => f.name === selectedFilterField)) {
      setSelectedFilterField(fields[0].name);
    }
  }, [fields, selectedFilterField]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpenMenu('none');
        setEditingColorValue(null);
      }
    }
    if (openMenu !== 'none') {
      document.addEventListener('mousedown', handleOutside);
      return () => document.removeEventListener('mousedown', handleOutside);
    }
  }, [openMenu]);

  const activeFilter = hasActiveFilter(filter);
  const dateRangeActive = hasActiveDateRange(filter.dateRange);
  const normalizedDateRange = normalizeDateRange(filter.dateRange);
  const activeFilterEntries = Object.entries(filter.fields).filter(
    ([, vals]) => vals.length > 0,
  );

  const applyViewDateRange = (
    nextStart: string | null,
    nextEnd: string | null,
    hideOutside = normalizedDateRange.hideOutside,
    autoFitZoom = true,
  ) => {
    const start = nextStart && isValidIsoDate(nextStart) ? nextStart : null;
    let end = nextEnd && isValidIsoDate(nextEnd) ? nextEnd : null;
    if (start && end && end < start) end = start;
    setDateRange(start || end ? { start, end, hideOutside } : undefined);

    if (autoFitZoom && start && end) {
      const sDay = parseIsoToEpochDay(start);
      const eDay = parseIsoToEpochDay(end);
      if (sDay !== null && eDay !== null) {
        const spanDays = Math.max(1, eDay - sDay + 1);
        const currPx = spanDays * DAY_WIDTH_BY_ZOOM[settings.zoom];
        if (currPx < 280 || currPx > 16000) {
          updateSettings({ zoom: pickZoomForDateSpan(spanDays) });
        }
      }
    }
  };

  const applyDatePreset = (preset: 'this-year' | '90d' | '12m' | '5y') => {
    const today = todayIso();
    const year = today.slice(0, 4);
    if (preset === 'this-year') {
      applyViewDateRange(`${year}-01-01`, `${year}-12-31`);
    } else if (preset === '90d') {
      applyViewDateRange(today, addDays(today, 90));
    } else if (preset === '12m') {
      applyViewDateRange(today, addDays(today, 365));
    } else {
      applyViewDateRange(today, addDays(today, 365 * 5));
    }
  };

  const dateRangeLabel = dateRangeActive
    ? normalizedDateRange.start && normalizedDateRange.end
      ? `${normalizedDateRange.start} → ${normalizedDateRange.end}`
      : normalizedDateRange.start
        ? `From ${normalizedDateRange.start}`
        : `Until ${normalizedDateRange.end}`
    : null;

  const colorByInfo = useMemo(
    () => (settings.colorByField ? fields.find((f) => f.name === settings.colorByField) : null),
    [fields, settings.colorByField],
  );

  const colorByMapping = useMemo(() => {
    if (!settings.colorByField || !colorByInfo) return {};
    return buildFieldColorMapping(
      settings.colorByField,
      colorByInfo.values,
      settings.colorFieldMap,
    );
  }, [settings.colorByField, colorByInfo, settings.colorFieldMap]);

  const popoverCls = isDark
    ? 'bg-[#131720] border-[#252D3C] text-zinc-100 shadow-2xl shadow-black/60'
    : 'bg-white border-zinc-200 text-zinc-900 shadow-xl shadow-zinc-900/10';

  const btnCls = isDark
    ? 'border-[#252D3C] bg-[#0F1218] text-zinc-300 hover:text-white hover:bg-white/[0.06]'
    : 'border-zinc-200 bg-white text-zinc-600 hover:text-zinc-950 hover:bg-zinc-50';

  const activeBtnCls = isDark
    ? 'border-indigo-400/50 bg-indigo-500/15 text-indigo-200'
    : 'border-indigo-300 bg-indigo-50 text-indigo-700';

  const handleAddColumn = () => {
    const clean = newColDraft.trim();
    if (!clean) return;
    addVisibleColumn(clean);
    setNewColDraft('');
  };

  return (
    <div
      ref={containerRef}
      className="min-h-10 shrink-0 border-b px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 select-none z-25"
      style={{
        backgroundColor: theme.headerBg,
        borderColor: theme.divider,
        color: theme.textPrimary,
      }}
    >
      {/* Left: Search, Columns, Filter, and Active Filter Chips */}
      <div className="flex flex-wrap items-center gap-1.5">
        {/* Search box */}
        <div className="relative flex items-center">
          <Search className="w-3.5 h-3.5 absolute left-2.5 opacity-45 pointer-events-none" />
          <input
            type="text"
            aria-label="Search tasks and metadata"
            value={filter.query}
            onChange={(e) => setFilterQuery(e.target.value)}
            placeholder="Search tasks, metadata…"
            className={`w-48 sm:w-56 pl-8 pr-6 py-1 rounded-lg border text-xs focus:outline-none transition-colors ${
              isDark
                ? 'bg-[#090B0E] border-[#252D3C] text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-400'
                : 'bg-white border-zinc-200 text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500'
            }`}
          />
          {filter.query && (
            <button
              type="button"
              onClick={() => setFilterQuery('')}
              aria-label="Clear search"
              className="absolute right-2 opacity-55 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Columns Picker */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setOpenMenu(openMenu === 'columns' ? 'none' : 'columns')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
              openMenu === 'columns' || settings.visibleColumns.length > 0
                ? activeBtnCls
                : btnCls
            }`}
          >
            <Columns3 className="w-3.5 h-3.5" />
            <span>Columns</span>
            {settings.visibleColumns.length > 0 && (
              <span className="text-[10px] font-bold tabular-nums opacity-85">
                ({settings.visibleColumns.length})
              </span>
            )}
          </button>

          {openMenu === 'columns' && (
            <div className={`absolute left-0 mt-1.5 w-64 rounded-xl border p-2.5 z-50 space-y-2.5 ${popoverCls}`}>
              <div className="text-[10.5px] font-semibold uppercase tracking-wider opacity-55 px-1">
                Metadata Columns
              </div>

              {fields.length === 0 ? (
                <p className="text-[11px] opacity-60 px-1">
                  No metadata columns yet. Add one below or import a CSV with custom columns.
                </p>
              ) : (
                <div className="max-h-48 overflow-y-auto space-y-0.5">
                  {fields.map((f) => {
                    const checked = settings.visibleColumns.includes(f.name);
                    return (
                      <button
                        key={f.name}
                        type="button"
                        onClick={() => toggleVisibleColumn(f.name)}
                        className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-xs cursor-pointer transition-colors ${
                          isDark ? 'hover:bg-white/[0.06]' : 'hover:bg-zinc-100'
                        }`}
                      >
                        <span className="truncate font-medium">{f.name}</span>
                        <span className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[10px] opacity-50 tabular-nums">
                            {f.values.length}
                          </span>
                          <span
                            className={`w-4 h-4 rounded flex items-center justify-center border ${
                              checked
                                ? 'bg-indigo-600 border-indigo-600 text-white'
                                : isDark
                                  ? 'border-zinc-600'
                                  : 'border-zinc-300'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" />}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="pt-2 border-t border-current/10 flex items-center gap-1.5">
                <input
                  type="text"
                  value={newColDraft}
                  onChange={(e) => setNewColDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddColumn();
                  }}
                  placeholder="New column (e.g. Voltage)…"
                  className={`flex-1 min-w-0 px-2 py-1 rounded-md border text-xs focus:outline-none ${
                    isDark
                      ? 'bg-[#090B0E] border-[#252D3C] text-zinc-100'
                      : 'bg-white border-zinc-200 text-zinc-900'
                  }`}
                />
                <button
                  type="button"
                  onClick={handleAddColumn}
                  disabled={!newColDraft.trim()}
                  className="p-1.5 rounded-md bg-indigo-600 text-white disabled:opacity-40 cursor-pointer"
                  title="Add column"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Filter Popover */}
        <div className="relative">
          <button
            type="button"
            disabled={fields.length === 0}
            onClick={() => setOpenMenu(openMenu === 'filter' ? 'none' : 'filter')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors ${
              fields.length === 0
                ? 'opacity-40 cursor-not-allowed border-transparent'
                : openMenu === 'filter' || activeFilterEntries.length > 0
                  ? `${activeBtnCls} cursor-pointer`
                  : `${btnCls} cursor-pointer`
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            <span>Filter</span>
          </button>

          {openMenu === 'filter' && fields.length > 0 && (
            <div className={`absolute left-0 mt-1.5 w-80 rounded-xl border p-2.5 z-50 flex gap-2 ${popoverCls}`}>
              {/* Left list of fields */}
              <div className="w-32 shrink-0 border-r border-current/10 pr-2 space-y-0.5 max-h-56 overflow-y-auto">
                <div className="text-[10px] font-semibold uppercase tracking-wider opacity-50 px-1.5 pb-1">
                  Field
                </div>
                {fields.map((f) => {
                  const activeCount = (filter.fields[f.name] ?? []).length;
                  const selected = selectedFilterField === f.name;
                  return (
                    <button
                      key={f.name}
                      type="button"
                      onClick={() => {
                        setSelectedFilterField(f.name);
                        setFilterValueSearch('');
                      }}
                      className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-xs cursor-pointer transition-colors ${
                        selected
                          ? isDark
                            ? 'bg-indigo-500/20 text-indigo-200 font-semibold'
                            : 'bg-indigo-50 text-indigo-700 font-semibold'
                          : isDark
                            ? 'hover:bg-white/[0.06] text-zinc-300'
                            : 'hover:bg-zinc-100 text-zinc-700'
                      }`}
                    >
                      <span className="truncate">{f.name}</span>
                      {activeCount > 0 && (
                        <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-indigo-500 text-white">
                          {activeCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Right list of distinct values for selected field (searchable & capped for high-cardinality cols) */}
              <div className="flex-1 min-w-0 max-h-56 overflow-y-auto space-y-0.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider opacity-50 px-1.5 pb-1">
                  Values
                </div>
                {(() => {
                  const info = fields.find((f) => f.name === selectedFilterField);
                  if (!info || info.values.length === 0) {
                    return (
                      <p className="text-[11px] opacity-55 px-1.5 py-2">
                        No values set for this field yet.
                      </p>
                    );
                  }
                  const chosen = filter.fields[info.name] ?? [];
                  const chosenSet = new Set(chosen);
                  const q = filterValueSearch.trim().toLowerCase();
                  const filteredValues = q
                    ? info.values.filter((v) => v.toLowerCase().includes(q))
                    : info.values;
                  // Keep selected values visible at top, then fill up to MAX_FILTER_VALUES_SHOWN
                  const shownValues: string[] = [];
                  for (const v of filteredValues) {
                    if (chosenSet.has(v)) shownValues.push(v);
                    if (shownValues.length >= MAX_FILTER_VALUES_SHOWN) break;
                  }
                  for (const v of filteredValues) {
                    if (shownValues.length >= MAX_FILTER_VALUES_SHOWN) break;
                    if (!chosenSet.has(v)) shownValues.push(v);
                  }
                  const truncatedCount = filteredValues.length - shownValues.length;

                  return (
                    <>
                      {info.values.length > 30 && (
                        <div className="px-1 pb-1.5">
                          <input
                            type="text"
                            aria-label={`Search ${info.name} values`}
                            value={filterValueSearch}
                            onChange={(e) => setFilterValueSearch(e.target.value)}
                            placeholder={`Search ${info.values.length.toLocaleString()} values…`}
                            className={`w-full px-2 py-1 rounded-md border text-[11px] focus:outline-none ${
                              isDark
                                ? 'bg-[#090B0E] border-[#252D3C] text-zinc-100 placeholder:text-zinc-500'
                                : 'bg-white border-zinc-200 text-zinc-900 placeholder:text-zinc-400'
                            }`}
                          />
                        </div>
                      )}
                      {shownValues.map((val) => {
                        const checked = chosenSet.has(val);
                        return (
                          <button
                            key={val}
                            type="button"
                            onClick={() => toggleFilterValue(info.name, val)}
                            className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs cursor-pointer transition-colors ${
                              isDark ? 'hover:bg-white/[0.06]' : 'hover:bg-zinc-100'
                            }`}
                          >
                            <span
                              className={`w-3.5 h-3.5 rounded flex items-center justify-center border shrink-0 ${
                                checked
                                  ? 'bg-indigo-600 border-indigo-600 text-white'
                                  : isDark
                                    ? 'border-zinc-600'
                                    : 'border-zinc-300'
                              }`}
                            >
                              {checked && <Check className="w-2.5 h-2.5" />}
                            </span>
                            <span className="truncate">{val}</span>
                          </button>
                        );
                      })}
                      {truncatedCount > 0 && (
                        <p className="text-[10.5px] opacity-55 px-2 py-1 tabular-nums">
                          +{truncatedCount.toLocaleString()} more — type above to narrow
                        </p>
                      )}
                    </>
                  );
                })()}
              </div>
            </div>
          )}
        </div>

        {/* Date Range Popover */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setOpenMenu(openMenu === 'date-range' ? 'none' : 'date-range')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
              openMenu === 'date-range' || dateRangeActive ? activeBtnCls : btnCls
            }`}
            title="Set custom viewing date range"
          >
            <CalendarRange className="w-3.5 h-3.5" />
            <span>Date Range</span>
          </button>

          {openMenu === 'date-range' && (
            <div
              className={`absolute left-0 mt-1.5 w-76 rounded-xl border p-3 z-50 space-y-3 ${popoverCls}`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-semibold uppercase tracking-wider opacity-55">
                  Viewing Date Range
                </span>
                {dateRangeActive && (
                  <button
                    type="button"
                    onClick={() => clearDateRange()}
                    className="text-[11px] text-indigo-500 hover:underline font-medium cursor-pointer"
                  >
                    Reset
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wider opacity-55 mb-1">
                    From
                  </label>
                  <input
                    type="date"
                    aria-label="View start date"
                    style={{ colorScheme: isDark ? 'dark' : 'light' }}
                    value={filter.dateRange?.start ?? ''}
                    onChange={(e) =>
                      applyViewDateRange(
                        e.target.value || null,
                        filter.dateRange?.end ?? null,
                      )
                    }
                    className={`w-full rounded-lg border px-2 py-1 text-xs tabular-nums focus:outline-none ${
                      isDark
                        ? 'bg-[#090B0E] border-[#252D3C] text-zinc-100 focus:border-indigo-400'
                        : 'bg-white border-zinc-200 text-zinc-900 focus:border-indigo-500'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wider opacity-55 mb-1">
                    To
                  </label>
                  <input
                    type="date"
                    aria-label="View end date"
                    style={{ colorScheme: isDark ? 'dark' : 'light' }}
                    value={filter.dateRange?.end ?? ''}
                    min={filter.dateRange?.start ?? undefined}
                    onChange={(e) =>
                      applyViewDateRange(
                        filter.dateRange?.start ?? null,
                        e.target.value || null,
                      )
                    }
                    className={`w-full rounded-lg border px-2 py-1 text-xs tabular-nums focus:outline-none ${
                      isDark
                        ? 'bg-[#090B0E] border-[#252D3C] text-zinc-100 focus:border-indigo-400'
                        : 'bg-white border-zinc-200 text-zinc-900 focus:border-indigo-500'
                    }`}
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-1">
                {(
                  [
                    ['this-year', 'This Year'],
                    ['90d', 'Next 90d'],
                    ['12m', 'Next 12m'],
                    ['5y', 'Next 5y'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => applyDatePreset(id)}
                    className={`px-2 py-0.5 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${btnCls}`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <label className="flex items-center justify-between text-xs cursor-pointer pt-1.5 border-t border-current/10">
                <span>Only show items in range</span>
                <input
                  type="checkbox"
                  checked={normalizedDateRange.hideOutside}
                  onChange={(e) =>
                    applyViewDateRange(
                      filter.dateRange?.start ?? null,
                      filter.dateRange?.end ?? null,
                      e.target.checked,
                      false,
                    )
                  }
                  className="accent-indigo-600 w-3.5 h-3.5 cursor-pointer"
                />
              </label>
            </div>
          )}
        </div>

        {/* Active date range chip */}
        {dateRangeLabel && (
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border tabular-nums ${activeBtnCls}`}
          >
            <CalendarRange className="w-3 h-3 opacity-75" />
            <span className="font-semibold">{dateRangeLabel}</span>
            <button
              type="button"
              onClick={() => clearDateRange()}
              aria-label="Clear date range"
              className="opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        )}

        {/* Active filter pills */}
        {activeFilterEntries.map(([field, vals]) => (
          <span
            key={field}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${activeBtnCls}`}
          >
            <span className="opacity-70">{field}:</span>
            <span className="font-semibold max-w-36 truncate">{vals.join(', ')}</span>
            <button
              type="button"
              onClick={() => clearFilterField(field)}
              aria-label={`Remove ${field} filter`}
              className="opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        ))}

        {activeFilter && (
          <div className="inline-flex items-center gap-1.5 ml-1 text-[11px]">
            <span className="opacity-60 tabular-nums">
              Showing {matchedLeafCount} of {totalLeafCount}
            </span>
            <button
              type="button"
              onClick={clearFilters}
              className="text-indigo-500 hover:underline font-medium cursor-pointer"
            >
              Clear
            </button>
          </div>
        )}

        {/* Active column sort chip */}
        {sort && (
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${activeBtnCls}`}
          >
            <span className="opacity-70">Sort:</span>
            <span className="font-semibold">
              {sort.column === SORT_COL_NAME
                ? 'Name'
                : sort.column === SORT_COL_START
                  ? 'Start'
                  : sort.column}
            </span>
            {sort.direction === 'asc' ? (
              <ArrowUp className="w-3 h-3" />
            ) : (
              <ArrowDown className="w-3 h-3" />
            )}
            <button
              type="button"
              onClick={clearSort}
              aria-label="Clear sort"
              className="opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        )}
      </div>

      {/* Right: Color-by Field selector + clickable inline value swatches */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex items-center gap-1.5">
          <Palette className="w-3.5 h-3.5 opacity-55" />
          <label htmlFor="pg-color-by" className="text-[11px] font-medium opacity-65">
            Color by
          </label>
          <select
            id="pg-color-by"
            aria-label="Color bars by metadata field"
            value={settings.colorByField ?? ''}
            onChange={(e) => setColorByField(e.target.value || null)}
            className={`rounded-lg border px-2 py-1 text-xs font-medium cursor-pointer focus:outline-none ${
              settings.colorByField
                ? activeBtnCls
                : isDark
                  ? 'bg-[#0F1218] border-[#252D3C] text-zinc-200'
                  : 'bg-white border-zinc-200 text-zinc-700'
            }`}
          >
            <option value="">Default (Item / Phase)</option>
            {fields.map((f) => (
              <option key={f.name} value={f.name}>
                {f.name}
              </option>
            ))}
          </select>
        </div>

        {/* Inline Value -> Color Key chips (clickable to customize color!) */}
        {settings.colorByField && colorByInfo && colorByInfo.values.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 relative">
            {colorByInfo.values.slice(0, 7).map((val) => {
              const assigned = colorByMapping[val] ?? 'slate';
              const assignedIcon = settings.iconFieldMap?.[settings.colorByField!]?.[val];
              const sw = getSwatch(settings.palette, assigned, settings.theme);
              const isEditingThis = openMenu === 'color-val' && editingColorValue === val;
              return (
                <div key={val} className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      if (isEditingThis) {
                        setOpenMenu('none');
                        setEditingColorValue(null);
                      } else {
                        setEditingColorValue(val);
                        setOpenMenu('color-val');
                      }
                    }}
                    title={`Click to customize color & charm for "${val}"`}
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border cursor-pointer transition-all ${
                      isEditingThis
                        ? 'ring-2 ring-indigo-500/60 border-indigo-400'
                        : isDark
                          ? 'border-[#252D3C] bg-[#0F1218] hover:bg-white/[0.06] text-zinc-200'
                          : 'border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700'
                    }`}
                  >
                    {assignedIcon ? (
                      <CharmIcon icon={assignedIcon} size={11} color={sw.bar} />
                    ) : (
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: sw.bar }}
                      />
                    )}
                    <span className="max-w-24 truncate">{val}</span>
                  </button>

                  {isEditingThis && (
                    <div
                      className={`absolute right-0 mt-1.5 w-64 rounded-xl border p-3 z-50 space-y-3 ${popoverCls}`}
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold truncate">{val}</span>
                        {settings.colorFieldMap[settings.colorByField!]?.[val] && (
                          <button
                            type="button"
                            onClick={() =>
                              setFieldValueColor(settings.colorByField!, val, null)
                            }
                            className="text-[10px] text-indigo-500 hover:underline cursor-pointer"
                          >
                            Reset color
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-4 gap-1.5">
                        {COLOR_TOKENS.map((tok: ColorToken) => {
                          const tokenSw = getSwatch(settings.palette, tok, settings.theme);
                          const active = assigned === tok;
                          return (
                            <button
                              key={tok}
                              type="button"
                              title={PALETTES[settings.palette].colors[tok].label}
                              onClick={() =>
                                setFieldValueColor(settings.colorByField!, val, tok)
                              }
                              className={`h-6 rounded-md border cursor-pointer ${
                                active
                                  ? isDark
                                    ? 'border-white scale-105'
                                    : 'border-zinc-900 scale-105'
                                  : 'border-transparent hover:scale-105'
                              }`}
                              style={{ backgroundColor: tokenSw.bar }}
                            />
                          );
                        })}
                      </div>
                      <div className="flex items-center gap-1.5 pt-1 border-t border-current/10">
                        <input
                          type="color"
                          aria-label={`Custom color for ${val}`}
                          value={normalizeHexColor(sw.bar) ?? '#6366F1'}
                          onChange={(e) => {
                            const hex = normalizeHexColor(e.target.value);
                            if (hex) {
                              setFieldValueColor(settings.colorByField!, val, hex);
                            }
                          }}
                          className="w-6 h-6 rounded cursor-pointer border-0 p-0 bg-transparent"
                        />
                        <span className="text-[10.5px] font-mono-code opacity-75">
                          {sw.bar}
                        </span>
                      </div>

                      <div className="pt-2 border-t border-current/10 space-y-1.5">
                        <div className="text-[10px] font-semibold uppercase tracking-wider opacity-55">
                          Category Charm / Icon
                        </div>
                        <CharmPicker
                          value={assignedIcon}
                          onChange={(nextIcon) =>
                            setFieldValueIcon(settings.colorByField!, val, nextIcon ?? null)
                          }
                          isDark={isDark}
                          compact
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
