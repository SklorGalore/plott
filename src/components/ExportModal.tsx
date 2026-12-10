import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileCode2,
  Globe,
  Image as ImageIcon,
  X,
} from 'lucide-react';
import { useIconCacheVersion } from '@/components/CharmIcon';
import { addDays, epochDayToIso, todayIso } from '@/core/dates';
import {
  copySvgToClipboard,
  downloadHtml,
  downloadPng,
  downloadSvg,
  exceedsPngCanvasLimit,
} from '@/core/export';
import { preloadIconsForProject } from '@/core/icons';
import {
  hasActiveDateRange,
  hasActiveFilter,
  normalizeDateRange,
} from '@/core/metadata';
import {
  EXPORT_PRESETS,
  getSvgDimensions,
  planExportPages,
  renderExportPage,
} from '@/core/renderSvg';
import {
  DEFAULT_EXPORT_OPTIONS,
  type BarLabelMode,
  type ExportDateRangeMode,
  type ExportOptions,
  type ExportPreset,
  type SlideFitMode,
} from '@/core/types';
import { useGanttStore } from '@/store/useGanttStore';

const PRESET_ORDER: ExportPreset[] = ['slide-16-9', 'report', 'compact', 'auto'];

export function ExportModal() {
  const { project, metadataFields, filter, sort, drawer, setDrawer } = useGanttStore();
  const isDark = project.settings.theme === 'dark';

  const [options, setOptions] = useState<ExportOptions>({
    ...DEFAULT_EXPORT_OPTIONS,
    preset: 'slide-16-9',
    slideFit: 'paginate',
    barLabels: 'inside',
    tightBounds: true,
    compactRows: true,
    sharpCorners: EXPORT_PRESETS['slide-16-9'].defaultSharpCorners,
    padding: EXPORT_PRESETS['slide-16-9'].defaultPadding,
  });
  const [pageIdx, setPageIdx] = useState(0);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const iconVersion = useIconCacheVersion();

  useEffect(() => {
    if (drawer === 'export') {
      void preloadIconsForProject(project);
    }
  }, [drawer, project]);

  const filterActive = hasActiveFilter(filter);
  const viewDateRangeActive = hasActiveDateRange(filter.dateRange);
  const viewDateRange = normalizeDateRange(filter.dateRange);
  const layoutOpts = useMemo(
    () => ({
      filter: filterActive && options.useActiveFilter ? filter : undefined,
      sort,
      metadataFields,
    }),
    [filterActive, options.useActiveFilter, filter, sort, metadataFields],
  );

  // Plan once (single layout & metadata pass), then lazily render ONLY the active page
  const plan = useMemo(
    () => (drawer === 'export' ? planExportPages(project, options, layoutOpts) : null),
    [drawer, project, options, layoutOpts],
  );

  const pageCount = plan?.pageCount ?? 0;

  useEffect(() => {
    if (pageIdx >= pageCount && pageCount > 0) {
      setPageIdx(0);
    }
  }, [pageIdx, pageCount]);

  const safePageIdx = pageCount > 0 ? Math.min(pageIdx, pageCount - 1) : 0;

  const activeSvg = useMemo(
    () => (plan ? renderExportPage(plan, safePageIdx) : ''),
    [plan, safePageIdx, iconVersion],
  );

  const dims = useMemo(
    () => (activeSvg ? getSvgDimensions(activeSvg) : null),
    [activeSvg],
  );

  const pngTooLarge =
    options.format === 'png' &&
    dims !== null &&
    exceedsPngCanvasLimit(dims.width, dims.height, options.scale);

  // Use Blob object URLs when available (avoids multi-MB encodeURIComponent overhead)
  const previewUrl = useMemo(() => {
    if (!activeSvg) return '';
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      const blob = new Blob([activeSvg], { type: 'image/svg+xml;charset=utf-8' });
      return URL.createObjectURL(blob);
    }
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(activeSvg)}`;
  }, [activeSvg]);

  useEffect(() => {
    if (
      previewUrl &&
      previewUrl.startsWith('blob:') &&
      typeof URL !== 'undefined' &&
      typeof URL.revokeObjectURL === 'function'
    ) {
      return () => URL.revokeObjectURL(previewUrl);
    }
  }, [previewUrl]);

  if (drawer !== 'export') return null;

  const selectPreset = (presetId: ExportPreset) => {
    const info = EXPORT_PRESETS[presetId];
    setPageIdx(0);
    setOptions((o) => ({
      ...o,
      preset: presetId,
      padding: info.defaultPadding,
      tightBounds: info.defaultTight,
      compactRows: info.defaultCompact,
      sharpCorners: info.defaultSharpCorners,
      barLabels: info.defaultBarLabels,
    }));
  };

  const handleDownload = async (onlyCurrentPage = false) => {
    setBusy(true);
    setExportError(null);
    try {
      const targetPage = onlyCurrentPage ? safePageIdx : undefined;
      if (options.format === 'svg') {
        await downloadSvg(project, options, layoutOpts, targetPage);
      } else if (options.format === 'html') {
        await downloadHtml(project, options, layoutOpts);
      } else {
        await downloadPng(project, options, layoutOpts, targetPage);
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopySvg = async () => {
    await copySvgToClipboard(project, options, layoutOpts, safePageIdx);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleSelectDateRangeMode = (mode: ExportDateRangeMode) => {
    setPageIdx(0);
    if (mode === 'custom' && !options.customStartDate && !options.customEndDate) {
      const defaultStart =
        viewDateRange.start ??
        (plan ? epochDayToIso(plan.sharedBounds.startDay) : todayIso());
      const defaultEnd =
        viewDateRange.end ??
        (plan
          ? epochDayToIso(Math.max(plan.sharedBounds.startDay, plan.sharedBounds.endDay - 1))
          : addDays(todayIso(), 90));
      setOptions((o) => ({
        ...o,
        dateRangeMode: 'custom',
        customStartDate: defaultStart,
        customEndDate: defaultEnd,
      }));
      return;
    }
    setOptions((o) => ({ ...o, dateRangeMode: mode }));
  };

  const applyExportDatePreset = (preset: 'this-year' | '12m' | '5y' | 'view') => {
    setPageIdx(0);
    const today = todayIso();
    const year = today.slice(0, 4);
    if (preset === 'view' && viewDateRangeActive) {
      setOptions((o) => ({
        ...o,
        dateRangeMode: 'custom',
        customStartDate: viewDateRange.start ?? '',
        customEndDate: viewDateRange.end ?? '',
        hideOutsideDateRange: viewDateRange.hideOutside,
      }));
      return;
    }
    const start = preset === 'this-year' ? `${year}-01-01` : today;
    const end =
      preset === 'this-year'
        ? `${year}-12-31`
        : preset === '12m'
          ? addDays(today, 365)
          : addDays(today, 365 * 5);
    setOptions((o) => ({
      ...o,
      dateRangeMode: 'custom',
      customStartDate: start,
      customEndDate: end,
    }));
  };

  const effectiveRangeBadge = plan
    ? `${epochDayToIso(plan.sharedBounds.startDay)} → ${epochDayToIso(Math.max(plan.sharedBounds.startDay, plan.sharedBounds.endDay - 1))}`
    : null;

  const hasCustomColumns = (project.settings.visibleColumns?.length ?? 0) > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[2px]"
      onClick={() => setDrawer('none')}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-5xl max-h-[92vh] rounded-2xl border shadow-2xl flex flex-col overflow-hidden ${
          isDark
            ? 'bg-[#0F1218] border-[#252D3C] text-zinc-100'
            : 'bg-white border-zinc-200 text-zinc-900'
        }`}
      >
        {/* Header */}
        <div
          className={`px-5 py-3.5 border-b flex items-center justify-between ${
            isDark ? 'border-[#1F2530] bg-[#131720]' : 'border-zinc-200 bg-zinc-50/70'
          }`}
        >
          <div>
            <h2 className="text-sm font-semibold">Export Chart</h2>
            <p className="text-[11px] opacity-60">
              True 16:9 PowerPoint decks (single or auto-paginated) &amp; tight report exports
            </p>
          </div>
          <button
            type="button"
            onClick={() => setDrawer('none')}
            className={`p-1.5 rounded-lg cursor-pointer ${
              isDark ? 'hover:bg-white/10 text-zinc-400' : 'hover:bg-zinc-200/70 text-zinc-500'
            }`}
            aria-label="Close export modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Main Content: Live Preview + Export Controls */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          {/* Preview Canvas */}
          <div
            className="flex-1 min-h-64 overflow-auto p-6 flex flex-col items-center justify-center gap-3"
            style={{
              backgroundImage:
                options.background === 'transparent'
                  ? isDark
                    ? 'radial-gradient(#262D3D 1px, transparent 1px)'
                    : 'radial-gradient(#CBD5E1 1px, transparent 1px)'
                  : undefined,
              backgroundSize: options.background === 'transparent' ? '14px 14px' : undefined,
              backgroundColor: isDark ? '#090B0E' : '#F3F4F6',
            }}
          >
            {previewUrl && (
              <img
                src={previewUrl}
                alt={`Preview of ${project.title}`}
                className={`max-w-full max-h-[60vh] object-contain shadow-lg ${
                  options.sharpCorners ? 'rounded-none' : 'rounded-lg'
                }`}
              />
            )}

            {/* Slide pagination controls + exact dimensions badge */}
            <div className="flex flex-wrap items-center justify-center gap-2">
              {pageCount > 1 && (
                <div
                  className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-full border text-xs font-medium ${
                    isDark
                      ? 'bg-[#131720] border-[#252D3C] text-zinc-200'
                      : 'bg-white border-zinc-200 text-zinc-800'
                  }`}
                >
                  <button
                    type="button"
                    disabled={safePageIdx === 0}
                    onClick={() => setPageIdx((i) => Math.max(0, i - 1))}
                    aria-label="Previous slide"
                    className="p-0.5 rounded-full hover:bg-current/10 disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-2 tabular-nums text-[11px] font-semibold">
                    Slide {safePageIdx + 1} of {pageCount}
                  </span>
                  <button
                    type="button"
                    disabled={safePageIdx >= pageCount - 1}
                    onClick={() => setPageIdx((i) => Math.min(pageCount - 1, i + 1))}
                    aria-label="Next slide"
                    className="p-0.5 rounded-full hover:bg-current/10 disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {effectiveRangeBadge && (
                <div
                  className={`text-[11px] tabular-nums px-2.5 py-1 rounded-full border ${
                    isDark
                      ? 'bg-[#131720] border-[#252D3C] text-zinc-400'
                      : 'bg-white border-zinc-200 text-zinc-500'
                  }`}
                >
                  {effectiveRangeBadge}
                </div>
              )}

              {dims && (
                <div
                  className={`text-[11px] tabular-nums px-2.5 py-1 rounded-full border ${
                    isDark
                      ? 'bg-[#131720] border-[#252D3C] text-zinc-400'
                      : 'bg-white border-zinc-200 text-zinc-500'
                  }`}
                >
                  {dims.width} × {dims.height} px
                  {options.format === 'png' && options.scale > 1 && (
                    <span>
                      {' '}
                      · {options.scale}x PNG: {dims.width * options.scale} ×{' '}
                      {dims.height * options.scale} px
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right Options Column */}
          <div
            className={`w-full md:w-82 shrink-0 border-t md:border-t-0 md:border-l p-5 space-y-4 overflow-y-auto ${
              isDark ? 'border-[#1F2530]' : 'border-zinc-200'
            }`}
          >
            {/* Layout Presets */}
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider opacity-60 mb-2">
                Layout Preset
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {PRESET_ORDER.map((pid) => {
                  const info = EXPORT_PRESETS[pid];
                  const active = options.preset === pid;
                  return (
                    <button
                      key={pid}
                      type="button"
                      onClick={() => selectPreset(pid)}
                      className={`text-left p-2 rounded-lg border transition-colors cursor-pointer ${
                        active
                          ? isDark
                            ? 'border-indigo-400 bg-indigo-500/20 text-indigo-100'
                            : 'border-indigo-500 bg-indigo-50 text-indigo-900'
                          : isDark
                            ? 'border-[#252D3C] text-zinc-300 hover:bg-white/[0.04]'
                            : 'border-zinc-200 text-zinc-700 hover:bg-zinc-50'
                      }`}
                    >
                      <div className="text-xs font-semibold leading-tight">{info.label}</div>
                      <div className="text-[10px] opacity-65 mt-0.5 leading-snug">
                        {info.description}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* PowerPoint 16:9 Slide Fit Mode (Paginated Deck vs Single Slide) */}
            {options.preset === 'slide-16-9' && (
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider opacity-60 mb-1.5">
                  16:9 Slide Fitting
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ['paginate', 'Multi-Slide Deck'],
                      ['single', 'Fit All on 1 Slide'],
                    ] as [SlideFitMode, string][]
                  ).map(([mode, label]) => {
                    const active = options.slideFit === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => {
                          setPageIdx(0);
                          setOptions((o) => ({ ...o, slideFit: mode }));
                        }}
                        className={`py-1.5 px-2 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                          active
                            ? isDark
                              ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                              : 'border-indigo-500 bg-indigo-50 text-indigo-700'
                            : isDark
                              ? 'border-[#252D3C] text-zinc-300 hover:bg-white/[0.04]'
                              : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Export Date Range */}
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider opacity-60 mb-1.5">
                Date Range
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    ['auto', 'Full / Active View'],
                    ['custom', 'Custom Range'],
                  ] as [ExportDateRangeMode, string][]
                ).map(([mode, label]) => {
                  const active = options.dateRangeMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => handleSelectDateRangeMode(mode)}
                      className={`py-1.5 px-2 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                        active
                          ? isDark
                            ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                            : 'border-indigo-500 bg-indigo-50 text-indigo-700'
                          : isDark
                            ? 'border-[#252D3C] text-zinc-300 hover:bg-white/[0.04]'
                            : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              {options.dateRangeMode === 'auto' &&
                viewDateRangeActive &&
                options.useActiveFilter && (
                  <div className="mt-1.5 text-[10.5px] opacity-70 tabular-nums">
                    Using view range: {viewDateRange.start ?? '…'} → {viewDateRange.end ?? '…'}
                  </div>
                )}

              {options.dateRangeMode === 'custom' && (
                <div className="mt-2 space-y-2">
                  <div className="grid grid-cols-2 gap-1.5">
                    <div>
                      <label className="block text-[10px] font-semibold uppercase tracking-wider opacity-55 mb-1">
                        From
                      </label>
                      <input
                        type="date"
                        aria-label="Export start date"
                        value={options.customStartDate}
                        onChange={(e) => {
                          setPageIdx(0);
                          setOptions((o) => ({ ...o, customStartDate: e.target.value }));
                        }}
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
                        aria-label="Export end date"
                        value={options.customEndDate}
                        min={options.customStartDate || undefined}
                        onChange={(e) => {
                          setPageIdx(0);
                          setOptions((o) => ({ ...o, customEndDate: e.target.value }));
                        }}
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
                        ['12m', 'Next 12m'],
                        ['5y', 'Next 5y'],
                      ] as const
                    ).map(([pid, label]) => (
                      <button
                        key={pid}
                        type="button"
                        onClick={() => applyExportDatePreset(pid)}
                        className={`px-2 py-0.5 rounded-md border text-[10.5px] font-medium cursor-pointer transition-colors ${
                          isDark
                            ? 'border-[#252D3C] text-zinc-300 hover:bg-white/[0.06]'
                            : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                    {viewDateRangeActive && (
                      <button
                        type="button"
                        onClick={() => applyExportDatePreset('view')}
                        className={`px-2 py-0.5 rounded-md border text-[10.5px] font-medium cursor-pointer transition-colors ${
                          isDark
                            ? 'border-indigo-400/50 text-indigo-200 hover:bg-indigo-500/20'
                            : 'border-indigo-300 text-indigo-700 hover:bg-indigo-50'
                        }`}
                      >
                        From View
                      </button>
                    )}
                  </div>

                  <label className="flex items-center justify-between text-xs cursor-pointer">
                    <span>Only include items in range</span>
                    <input
                      type="checkbox"
                      checked={options.hideOutsideDateRange}
                      onChange={(e) => {
                        setPageIdx(0);
                        setOptions((o) => ({
                          ...o,
                          hideOutsideDateRange: e.target.checked,
                        }));
                      }}
                      className="accent-indigo-600 w-3.5 h-3.5 cursor-pointer"
                    />
                  </label>
                </div>
              )}
            </div>

            {/* Bar Labels */}
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider opacity-60 mb-1.5">
                Timeline Bar Labels
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['inside', 'Inside Only'],
                    ['auto', 'Full'],
                    ['none', 'Hidden'],
                  ] as [BarLabelMode, string][]
                ).map(([mode, label]) => {
                  const active = options.barLabels === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setOptions((o) => ({ ...o, barLabels: mode }))}
                      className={`py-1.5 px-1.5 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                        active
                          ? isDark
                            ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                            : 'border-indigo-500 bg-indigo-50 text-indigo-700'
                          : isDark
                            ? 'border-[#252D3C] text-zinc-300 hover:bg-white/[0.04]'
                            : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Format */}
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider opacity-60 mb-1.5">
                Format
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'svg', label: 'SVG', Icon: FileCode2 },
                    { id: 'png', label: 'PNG', Icon: ImageIcon },
                    { id: 'html', label: 'HTML', Icon: Globe },
                  ] as const
                ).map(({ id, label, Icon }) => {
                  const active = options.format === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setOptions((o) => ({ ...o, format: id }))}
                      className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                        active
                          ? isDark
                            ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                            : 'border-indigo-500 bg-indigo-50 text-indigo-700'
                          : isDark
                            ? 'border-[#252D3C] text-zinc-300 hover:bg-white/[0.04]'
                            : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
              {options.format === 'html' && (
                <p className="text-[10.5px] opacity-65 mt-1.5 leading-snug">
                  Standalone offline read-only Gantt viewer — recipients can scroll (2D virtualized), zoom (Day–Decade), search, filter, sort, collapse phases, change date ranges, and inspect details in any browser without installing Plott.
                </p>
              )}
            </div>

            {/* PNG Scale */}
            {options.format === 'png' && (
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider opacity-60 mb-1.5">
                  Resolution Scale
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {([1, 2, 3] as const).map((s) => {
                    const active = options.scale === s;
                    return (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setOptions((o) => ({ ...o, scale: s }))}
                        className={`py-1.5 rounded-lg border text-xs font-semibold tabular-nums cursor-pointer transition-colors ${
                          active
                            ? isDark
                              ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                              : 'border-indigo-500 bg-indigo-50 text-indigo-700'
                            : isDark
                              ? 'border-[#252D3C] text-zinc-300 hover:bg-white/[0.04]'
                              : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50'
                        }`}
                      >
                        {s}x
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Background */}
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider opacity-60 mb-1.5">
                Background
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    ['card', 'Framed Card'],
                    ['transparent', 'Transparent'],
                  ] as const
                ).map(([bg, label]) => {
                  const active = options.background === bg;
                  return (
                    <button
                      key={bg}
                      type="button"
                      onClick={() => setOptions((o) => ({ ...o, background: bg }))}
                      className={`py-1.5 px-2 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                        active
                          ? isDark
                            ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                            : 'border-indigo-500 bg-indigo-50 text-indigo-700'
                          : isDark
                            ? 'border-[#252D3C] text-zinc-300 hover:bg-white/[0.04]'
                            : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Toggles */}
            <div className="space-y-2 pt-2 border-t border-current/10">
              {hasCustomColumns && (
                <label className="flex items-center justify-between text-xs cursor-pointer">
                  <span>Include metadata columns</span>
                  <input
                    type="checkbox"
                    checked={options.includeColumns}
                    onChange={(e) =>
                      setOptions((o) => ({ ...o, includeColumns: e.target.checked }))
                    }
                    className="accent-indigo-600 w-3.5 h-3.5 cursor-pointer"
                  />
                </label>
              )}
              <label className="flex items-center justify-between text-xs cursor-pointer">
                <span>Sharp corners (90°)</span>
                <input
                  type="checkbox"
                  checked={options.sharpCorners}
                  onChange={(e) =>
                    setOptions((o) => ({ ...o, sharpCorners: e.target.checked }))
                  }
                  className="accent-indigo-600 w-3.5 h-3.5 cursor-pointer"
                />
              </label>
              <label className="flex items-center justify-between text-xs cursor-pointer">
                <span>Tight date margins</span>
                <input
                  type="checkbox"
                  checked={options.tightBounds}
                  onChange={(e) =>
                    setOptions((o) => ({ ...o, tightBounds: e.target.checked }))
                  }
                  className="accent-indigo-600 w-3.5 h-3.5 cursor-pointer"
                />
              </label>
              <label className="flex items-center justify-between text-xs cursor-pointer">
                <span>Compact rows</span>
                <input
                  type="checkbox"
                  checked={options.compactRows}
                  onChange={(e) =>
                    setOptions((o) => ({ ...o, compactRows: e.target.checked }))
                  }
                  className="accent-indigo-600 w-3.5 h-3.5 cursor-pointer"
                />
              </label>
              <label className="flex items-center justify-between text-xs cursor-pointer">
                <span>Include title &amp; subtitle</span>
                <input
                  type="checkbox"
                  checked={options.includeHeader}
                  onChange={(e) =>
                    setOptions((o) => ({ ...o, includeHeader: e.target.checked }))
                  }
                  className="accent-indigo-600 w-3.5 h-3.5 cursor-pointer"
                />
              </label>
              <label className="flex items-center justify-between text-xs cursor-pointer">
                <span>Include color legend</span>
                <input
                  type="checkbox"
                  checked={options.includeLegend}
                  onChange={(e) =>
                    setOptions((o) => ({ ...o, includeLegend: e.target.checked }))
                  }
                  className="accent-indigo-600 w-3.5 h-3.5 cursor-pointer"
                />
              </label>
              {filterActive && (
                <label className="flex items-center justify-between text-xs cursor-pointer">
                  <span>Export filtered view only</span>
                  <input
                    type="checkbox"
                    checked={options.useActiveFilter}
                    onChange={(e) =>
                      setOptions((o) => ({ ...o, useActiveFilter: e.target.checked }))
                    }
                    className="accent-indigo-600 w-3.5 h-3.5 cursor-pointer"
                  />
                </label>
              )}
            </div>

            {/* PNG Canvas Limit Warning / Error */}
            {(pngTooLarge || exportError) && (
              <div
                className={`rounded-xl border px-3 py-2 text-[11px] flex items-start gap-2 leading-snug ${
                  isDark
                    ? 'bg-amber-950/35 border-amber-500/35 text-amber-200'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-500" />
                <span>
                  {exportError ??
                    'Selected PNG resolution exceeds browser canvas limits. Switch to SVG Vector, 1x scale, or paginated 16:9 slides.'}
                </span>
              </div>
            )}

            {/* Action Buttons */}
            <div className="pt-2 space-y-2">
              <button
                type="button"
                disabled={busy || pngTooLarge}
                onClick={() => void handleDownload(false)}
                className={`w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-semibold transition-colors ${
                  busy || pngTooLarge
                    ? 'opacity-45 cursor-not-allowed bg-zinc-500 text-white'
                    : isDark
                      ? 'bg-indigo-500 hover:bg-indigo-400 text-white cursor-pointer'
                      : 'bg-zinc-900 hover:bg-zinc-800 text-white cursor-pointer'
                }`}
              >
                <Download className="w-4 h-4" />
                <span>
                  {busy
                    ? 'Rendering…'
                    : options.format === 'html'
                      ? 'Download Interactive Gantt (.html)'
                      : pageCount > 1
                        ? options.format === 'svg'
                          ? `Download All ${pageCount} Slides (.svg)`
                          : `Download All ${pageCount} Slides (.png ${options.scale}x)`
                        : options.format === 'svg'
                          ? 'Download .svg'
                          : `Download .png (${options.scale}x)`}
                </span>
              </button>

              {pageCount > 1 && options.format !== 'html' && (
                <button
                  type="button"
                  disabled={busy || pngTooLarge}
                  onClick={() => void handleDownload(true)}
                  className={`w-full inline-flex items-center justify-center gap-2 py-2 px-4 rounded-xl text-xs font-medium border transition-colors cursor-pointer disabled:opacity-45 ${
                    isDark
                      ? 'border-[#252D3C] hover:bg-white/[0.06] text-zinc-200'
                      : 'border-zinc-200 hover:bg-zinc-100 text-zinc-700'
                  }`}
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Slide {safePageIdx + 1} Only</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleCopySvg()}
                className={`w-full inline-flex items-center justify-center gap-2 py-2 px-4 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                  isDark
                    ? 'border-[#252D3C] hover:bg-white/[0.06] text-zinc-200'
                    : 'border-zinc-200 hover:bg-zinc-100 text-zinc-700'
                }`}
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Copied SVG to clipboard</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>
                      {pageCount > 1
                        ? `Copy Slide ${safePageIdx + 1} SVG for PowerPoint`
                        : 'Copy SVG for PowerPoint / Figma'}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
