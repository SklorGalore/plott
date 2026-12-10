import { memo, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CalendarRange,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Filter,
  Layers,
  Search,
  X,
} from 'lucide-react';
import { CharmIcon } from '@/components/CharmIcon';
import { epochDayToIso, formatDateRange, formatShortDate } from '@/core/dates';
import {
  computePeriodPivot,
  PIVOT_BY_GROUP,
  PIVOT_BY_NONE,
  PIVOT_BY_TYPE,
  stepPivotTarget,
  type PeriodPivotTarget,
} from '@/core/pivot';
import { getSwatch, THEME_TOKENS } from '@/core/themes';
import { useGanttStore } from '@/store/useGanttStore';

interface PeriodPivotDrawerProps {
  target: PeriodPivotTarget | null;
  onChangeTarget: (next: PeriodPivotTarget | null) => void;
}

const GRANULARITY_BADGE: Record<PeriodPivotTarget['granularity'], string> = {
  day: 'Day',
  week: 'Week',
  month: 'Month',
  quarter: 'Quarter',
  year: 'Year',
  '5-year': '5 Years',
  decade: 'Decade',
};

const RELATION_LABEL = {
  contained: 'Within period',
  starts: 'Starts in period',
  ends: 'Ends in period',
  spans: 'Spans period',
} as const;

export const PeriodPivotDrawer = memo(function PeriodPivotDrawer({
  target,
  onChangeTarget,
}: PeriodPivotDrawerProps) {
  const {
    project,
    metadataFields,
    filter,
    selectedId,
    selectItem,
    setDateRange,
    setViewMode,
  } = useGanttStore();

  const { settings } = project;
  const theme = THEME_TOKENS[settings.theme];
  const isDark = settings.theme === 'dark';

  const defaultGroupBy = settings.colorByField ?? PIVOT_BY_GROUP;
  const [groupBy, setGroupBy] = useState<string>(defaultGroupBy);
  const [includeMilestones, setIncludeMilestones] = useState(true);
  const [query, setQuery] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());

  // Reset local search / collapsed groups when opening a fresh pivot target
  useEffect(() => {
    if (!target) return;
    setCollapsedGroups(new Set());
  }, [target?.startDay, target?.endDay, target?.granularity]);

  // Keep default groupBy valid if colorByField changes while drawer is closed
  useEffect(() => {
    if (!target) {
      setGroupBy(settings.colorByField ?? PIVOT_BY_GROUP);
    }
  }, [target, settings.colorByField]);

  const pivot = useMemo(() => {
    if (!target) return null;
    return computePeriodPivot(project, target, {
      groupBy,
      includeMilestones,
      query,
      filter,
      metadataFields,
    });
  }, [project, target, groupBy, includeMilestones, query, filter, metadataFields]);

  if (!target || !pivot) return null;

  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleFilterToPeriod = () => {
    const startIso = epochDayToIso(target.startDay);
    const endIso = epochDayToIso(Math.max(target.startDay, target.endDay - 1));
    setDateRange({ start: startIso, end: endIso, hideOutside: true });
    onChangeTarget(null);
  };

  const btnCls = isDark
    ? 'border-[#252D3C] bg-[#0F1218] text-zinc-300 hover:text-white hover:bg-white/[0.06]'
    : 'border-zinc-200 bg-white text-zinc-600 hover:text-zinc-950 hover:bg-zinc-50';

  return (
    <aside
      aria-label="Period pivot view"
      className="w-[420px] sm:w-[460px] max-w-[92vw] shrink-0 border-l flex flex-col overflow-hidden z-25 shadow-2xl"
      style={{
        backgroundColor: theme.sidebarBg,
        borderColor: theme.divider,
        color: theme.textPrimary,
      }}
    >
      {/* Header with period title, prev/next stepper, and close */}
      <div
        className="px-4 py-3 border-b shrink-0 space-y-2.5"
        style={{
          backgroundColor: theme.headerBg,
          borderColor: theme.divider,
        }}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                  isDark
                    ? 'bg-indigo-500/20 text-indigo-300'
                    : 'bg-indigo-50 text-indigo-700'
                }`}
              >
                {GRANULARITY_BADGE[target.granularity]} Pivot
              </span>
              <span className="text-[11px] tabular-nums opacity-60 truncate">
                {target.dateRangeLabel}
              </span>
            </div>
            <h2 className="text-sm font-semibold tracking-tight mt-1 truncate">
              {target.title}
            </h2>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => onChangeTarget(stepPivotTarget(target, -1))}
              aria-label="Previous period"
              title={`Previous ${GRANULARITY_BADGE[target.granularity].toLowerCase()}`}
              className={`p-1 rounded-md border transition-colors cursor-pointer ${btnCls}`}
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onChangeTarget(stepPivotTarget(target, 1))}
              aria-label="Next period"
              title={`Next ${GRANULARITY_BADGE[target.granularity].toLowerCase()}`}
              className={`p-1 rounded-md border transition-colors cursor-pointer ${btnCls}`}
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onChangeTarget(null)}
              aria-label="Close period pivot"
              title="Close (Esc)"
              className={`p-1 rounded-md border transition-colors cursor-pointer ml-1 ${btnCls}`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-3 gap-1.5 text-center">
          <div
            className="rounded-lg border px-2 py-1.5"
            style={{ borderColor: theme.divider, backgroundColor: theme.cardBg }}
          >
            <div className="text-[10px] uppercase tracking-wider opacity-55">Items</div>
            <div className="text-sm font-bold tabular-nums">{pivot.totalItems}</div>
          </div>
          <div
            className="rounded-lg border px-2 py-1.5"
            style={{ borderColor: theme.divider, backgroundColor: theme.cardBg }}
          >
            <div className="text-[10px] uppercase tracking-wider opacity-55">
              Peak Overlap
            </div>
            <div className="text-sm font-bold tabular-nums">
              {pivot.peakConcurrent}
              {pivot.peakDateIso && target.granularity !== 'day' && (
                <span className="text-[10px] font-normal opacity-60 ml-1">
                  ({formatShortDate(pivot.peakDateIso)})
                </span>
              )}
            </div>
          </div>
          <div
            className="rounded-lg border px-2 py-1.5"
            style={{ borderColor: theme.divider, backgroundColor: theme.cardBg }}
          >
            <div className="text-[10px] uppercase tracking-wider opacity-55">Flow</div>
            <div className="text-[11px] font-semibold tabular-nums mt-0.5 truncate" title="Starting / Ending / Spanning full period">
              {pivot.startingCount}↑ · {pivot.endingCount}↓ · {pivot.spanningCount}↔
            </div>
          </div>
        </div>

        {/* Pivot By + Search + Milestones */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex items-center gap-1 flex-1 min-w-[160px]">
            <Layers className="w-3.5 h-3.5 opacity-55 shrink-0" />
            <label htmlFor="pg-pivot-by" className="text-[11px] opacity-65 shrink-0">
              Pivot by
            </label>
            <select
              id="pg-pivot-by"
              aria-label="Pivot items by field"
              value={groupBy}
              onChange={(e) => {
                setGroupBy(e.target.value);
                setCollapsedGroups(new Set());
              }}
              className={`flex-1 min-w-0 rounded-lg border px-2 py-1 text-xs font-medium cursor-pointer focus:outline-none ${btnCls}`}
            >
              <option value={PIVOT_BY_GROUP}>Group / Phase</option>
              <option value={PIVOT_BY_TYPE}>Item Type</option>
              <option value={PIVOT_BY_NONE}>Chronological (Flat)</option>
              {metadataFields.length > 0 && (
                <optgroup label="Metadata Fields">
                  {metadataFields.map((f) => (
                    <option key={f.name} value={f.name}>
                      {f.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>

          <label
            className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[11px] font-medium cursor-pointer ${btnCls}`}
          >
            <input
              type="checkbox"
              checked={includeMilestones}
              onChange={(e) => setIncludeMilestones(e.target.checked)}
              className="accent-indigo-600 w-3 h-3 cursor-pointer"
            />
            <span>Milestones</span>
          </label>
        </div>

        <div className="relative flex items-center">
          <Search className="w-3.5 h-3.5 absolute left-2.5 opacity-45 pointer-events-none" />
          <input
            type="text"
            aria-label="Filter items in pivoted period"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter items in this period…"
            className={`w-full pl-8 pr-6 py-1 rounded-lg border text-xs focus:outline-none ${
              isDark
                ? 'bg-[#090B0E] border-[#252D3C] text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-400'
                : 'bg-white border-zinc-200 text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500'
            }`}
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear pivot search"
              className="absolute right-2 opacity-55 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Pivot Breakdown & Grouped Items List */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5">
        {pivot.totalItems === 0 ? (
          <div className="py-12 px-4 text-center space-y-1.5">
            <CalendarRange className="w-7 h-7 mx-auto opacity-30" />
            <div className="text-xs font-medium opacity-75">
              No items occur during {target.title}
            </div>
            <div className="text-[11px] opacity-55">
              Use the previous/next arrows above or right-click another period on the timeline axis.
            </div>
          </div>
        ) : (
          pivot.groups.map((grp) => {
            const sw = getSwatch(settings.palette, grp.color, settings.theme);
            const isCollapsed = collapsedGroups.has(grp.key);

            return (
              <div
                key={grp.key}
                className="rounded-xl border overflow-hidden"
                style={{
                  borderColor: theme.divider,
                  backgroundColor: theme.cardBg,
                }}
              >
                {/* Pivot Group Header with Share Bar */}
                <button
                  type="button"
                  onClick={() => toggleGroup(grp.key)}
                  className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 cursor-pointer transition-colors"
                  style={{ backgroundColor: theme.headerBg }}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    {isCollapsed ? (
                      <ChevronRight className="w-3.5 h-3.5 opacity-55 shrink-0" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 opacity-55 shrink-0" />
                    )}
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: sw.bar }}
                    />
                    <span className="text-xs font-semibold truncate">{grp.label}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div
                      className="w-16 h-1.5 rounded-full overflow-hidden hidden sm:block"
                      style={{ backgroundColor: theme.gridLine }}
                    >
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.max(6, grp.sharePct)}%`,
                          backgroundColor: sw.bar,
                        }}
                      />
                    </div>
                    <span className="text-[11px] font-bold tabular-nums">
                      {grp.count}
                    </span>
                    <span className="text-[10px] opacity-55 tabular-nums w-8 text-right">
                      {grp.sharePct}%
                    </span>
                  </div>
                </button>

                {/* Group Items */}
                {!isCollapsed && (
                  <div className="divide-y" style={{ borderColor: theme.gridLine }}>
                    {grp.items.map(({ event: ev, overlapDays, relation }) => {
                      const evSw = getSwatch(settings.palette, ev.color, settings.theme);
                      const isSelected = selectedId === ev.id;
                      return (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={() => {
                            selectItem(ev.id);
                            onChangeTarget(null);
                          }}
                          className="w-full text-left px-3 py-2 transition-colors cursor-pointer flex items-start gap-2.5"
                          style={{
                            backgroundColor: isSelected ? theme.rowSelectedBg : undefined,
                            borderColor: theme.gridLine,
                          }}
                        >
                          <div className="mt-0.5 shrink-0 w-4 h-4 flex items-center justify-center">
                            {ev.icon ? (
                              <CharmIcon icon={ev.icon} size={12} color={evSw.bar} />
                            ) : ev.type === 'milestone' ? (
                              <span
                                className="w-2.5 h-2.5 rotate-45 inline-block rounded-[1px]"
                                style={{ backgroundColor: evSw.bar }}
                              />
                            ) : (
                              <span
                                className="w-2.5 h-2.5 rounded-full inline-block"
                                style={{ backgroundColor: evSw.bar }}
                              />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-medium truncate">
                                {ev.name}
                              </span>
                              <span
                                className="text-[10px] px-1.5 py-0.2 rounded-full border shrink-0 tabular-nums"
                                style={{
                                  borderColor: theme.divider,
                                  color: theme.textMuted,
                                }}
                                title={RELATION_LABEL[relation]}
                              >
                                {overlapDays}d
                              </span>
                            </div>
                            <div
                              className="text-[10.5px] tabular-nums mt-0.5 flex items-center gap-1.5 truncate"
                              style={{ color: theme.textMuted }}
                            >
                              <span>
                                {ev.type === 'milestone'
                                  ? formatShortDate(ev.startIso)
                                  : formatDateRange(ev.startIso, ev.endIso)}
                              </span>
                              {ev.assignee && (
                                <>
                                  <span>·</span>
                                  <span className="truncate">{ev.assignee}</span>
                                </>
                              )}
                              {groupBy !== PIVOT_BY_GROUP && ev.groupName && (
                                <>
                                  <span>·</span>
                                  <span className="truncate">{ev.groupName}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Footer Quick Actions */}
      <div
        className="px-3.5 py-2.5 border-t shrink-0 flex items-center justify-between gap-2"
        style={{
          backgroundColor: theme.headerBg,
          borderColor: theme.divider,
        }}
      >
        <button
          type="button"
          onClick={handleFilterToPeriod}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${btnCls}`}
        >
          <Filter className="w-3.5 h-3.5" />
          <span>Filter Gantt to period</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setViewMode('overlap');
            onChangeTarget(null);
          }}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${btnCls}`}
        >
          <Activity className="w-3.5 h-3.5 text-indigo-500" />
          <span>Overlap view</span>
        </button>
      </div>
    </aside>
  );
});
