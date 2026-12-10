import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Download,
  FileCode2,
  Globe,
  Image as ImageIcon,
  RotateCcw,
  SlidersHorizontal,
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

function buildPresetOptions(presetId: ExportPreset): Partial<ExportOptions> {
  const info = EXPORT_PRESETS[presetId];
  return {
    preset: presetId,
    padding: info.defaultPadding,
    tightBounds: info.defaultTight,
    compactRows: info.defaultCompact,
    sharpCorners: info.defaultSharpCorners,
    barLabels: info.defaultBarLabels,
    background: info.defaultBackground,
    includeHeader: info.defaultIncludeHeader,
    includeLegend: info.defaultIncludeLegend,
    includeColumns: info.defaultIncludeColumns,
  };
}

function PresetThumbnail({ preset, active }: { preset: ExportPreset; active: boolean }) {
  const accent = active ? 'currentColor' : 'currentColor';
  const mutedOpacity = active ? 0.35 : 0.22;
  const barOpacity = active ? 0.85 : 0.55;

  if (preset === 'slide-16-9') {
    return (
      <svg width="30" height="20" viewBox="0 0 30 20" fill="none" aria-hidden="true" className="shrink-0">
        <rect x="0.75" y="1.75" width="28.5" height="16.5" stroke={accent} strokeOpacity={0.55} strokeWidth="1.2" />
        <rect x="3" y="4" width="9" height="1.6" fill={accent} fillOpacity={barOpacity} />
        <rect x="3" y="7.5" width="6" height="2" fill={accent} fillOpacity={mutedOpacity} />
        <rect x="11" y="7.5" width="10" height="2" fill={accent} fillOpacity={barOpacity} />
        <rect x="3" y="11" width="6" height="2" fill={accent} fillOpacity={mutedOpacity} />
        <rect x="15" y="11" width="11" height="2" fill={accent} fillOpacity={barOpacity} />
        <rect x="3" y="15" width="12" height="1.2" fill={accent} fillOpacity={mutedOpacity} />
      </svg>
    );
  }
  if (preset === 'report') {
    return (
      <svg width="30" height="20" viewBox="0 0 30 20" fill="none" aria-hidden="true" className="shrink-0">
        <rect x="4.75" y="0.75" width="20.5" height="18.5" rx="2.5" stroke={accent} strokeOpacity={0.55} strokeWidth="1.2" />
        <rect x="7" y="3.2" width="10" height="1.8" rx="0.9" fill={accent} fillOpacity={barOpacity} />
        <rect x="7" y="7" width="8" height="2.4" rx="1.2" fill={accent} fillOpacity={barOpacity} />
        <rect x="16.5" y="7.6" width="5.5" height="1.2" rx="0.6" fill={accent} fillOpacity={mutedOpacity} />
        <rect x="10" y="11.2" width="9" height="2.4" rx="1.2" fill={accent} fillOpacity={barOpacity} />
        <rect x="7" y="15.8" width="11" height="1.2" rx="0.6" fill={accent} fillOpacity={mutedOpacity} />
      </svg>
    );
  }
  if (preset === 'compact') {
    return (
      <svg width="30" height="20" viewBox="0 0 30 20" fill="none" aria-hidden="true" className="shrink-0">
        <rect
          x="1.25"
          y="4.25"
          width="27.5"
          height="11.5"
          rx="1.5"
          stroke={accent}
          strokeOpacity={0.45}
          strokeWidth="1"
          strokeDasharray="2 1.5"
        />
        <rect x="3.5" y="6.5" width="11" height="1.8" rx="0.9" fill={accent} fillOpacity={barOpacity} />
        <rect x="8.5" y="9.3" width="14" height="1.8" rx="0.9" fill={accent} fillOpacity={barOpacity} />
        <rect x="14" y="12.1" width="12" height="1.8" rx="0.9" fill={accent} fillOpacity={barOpacity} />
      </svg>
    );
  }
  // auto — Full Scale wide timeline
  return (
    <svg width="30" height="20" viewBox="0 0 30 20" fill="none" aria-hidden="true" className="shrink-0">
      <rect x="0.75" y="2.25" width="28.5" height="15.5" rx="2.5" stroke={accent} strokeOpacity={0.55} strokeWidth="1.2" />
      <line x1="9" y1="3" x2="9" y2="17" stroke={accent} strokeOpacity={mutedOpacity} strokeWidth="1" />
      <line x1="16" y1="3" x2="16" y2="17" stroke={accent} strokeOpacity={mutedOpacity} strokeWidth="1" />
      <line x1="23" y1="3" x2="23" y2="17" stroke={accent} strokeOpacity={mutedOpacity} strokeWidth="1" />
      <rect x="3" y="6" width="13" height="2.4" rx="1.2" fill={accent} fillOpacity={barOpacity} />
      <rect x="12" y="11" width="15" height="2.4" rx="1.2" fill={accent} fillOpacity={barOpacity} />
    </svg>
  );
}

function slugifyTitle(title: string): string {
  const clean = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || 'gantt-chart';
}

export function ExportModal() {
  const { project, metadataFields, filter, sort, drawer, setDrawer } = useGanttStore();
  const isDark = project.settings.theme === 'dark';

  const [options, setOptions] = useState<ExportOptions>({
    ...DEFAULT_EXPORT_OPTIONS,
    ...buildPresetOptions('slide-16-9'),
    slideFit: 'paginate',
  });
  const [customizeOpen, setCustomizeOpen] = useState(false);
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
  const isHtml = options.format === 'html';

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
    () => (plan ? renderExportPage(plan, isHtml ? 0 : safePageIdx) : ''),
    [plan, safePageIdx, isHtml, iconVersion],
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

  const currentPreset = EXPORT_PRESETS[options.preset];
  const hasCustomColumns = (project.settings.visibleColumns?.length ?? 0) > 0;

  const isPresetModified =
    !isHtml &&
    (options.background !== currentPreset.defaultBackground ||
      options.barLabels !== currentPreset.defaultBarLabels ||
      options.sharpCorners !== currentPreset.defaultSharpCorners ||
      options.tightBounds !== currentPreset.defaultTight ||
      options.compactRows !== currentPreset.defaultCompact ||
      options.includeHeader !== currentPreset.defaultIncludeHeader ||
      options.includeLegend !== currentPreset.defaultIncludeLegend ||
      (hasCustomColumns && options.includeColumns !== currentPreset.defaultIncludeColumns));

  const customizeSummary = (() => {
    const bits: string[] = [];
    if (!isHtml) {
      bits.push(options.background === 'transparent' ? 'Transparent' : 'Card');
    }
    bits.push(
      options.barLabels === 'inside'
        ? 'Inside labels'
        : options.barLabels === 'auto'
          ? 'Full labels'
          : 'No labels',
    );
    if (options.compactRows) bits.push('Compact');
    if (options.sharpCorners) bits.push('Sharp');
    if (!options.includeHeader) bits.push('No title');
    return bits.slice(0, 3).join(' · ');
  })();

  const selectPreset = (presetId: ExportPreset) => {
    setPageIdx(0);
    setOptions((o) => ({
      ...o,
      ...buildPresetOptions(presetId),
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

  const totalRows = plan?.allRows.length ?? 0;
  const htmlFilename = `${slugifyTitle(project.title)}.html`;

  const segmentedBtn = (active: boolean) =>
    active
      ? isDark
        ? 'border-indigo-400 bg-indigo-500/20 text-indigo-100'
        : 'border-indigo-500 bg-indigo-50 text-indigo-800'
      : isDark
        ? 'border-[#252D3C] text-zinc-300 hover:bg-white/[0.04]'
        : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50';

  const pillToggleBtn = (active: boolean) =>
    active
      ? isDark
        ? 'border-indigo-400/70 bg-indigo-500/15 text-indigo-100'
        : 'border-indigo-400 bg-indigo-50/80 text-indigo-900'
      : isDark
        ? 'border-[#252D3C] bg-transparent text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.03]'
        : 'border-zinc-200 bg-white text-zinc-500 hover:text-zinc-800 hover:bg-zinc-50';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[2px]"
      onClick={() => setDrawer('none')}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-5xl max-h-[90vh] rounded-2xl border shadow-2xl flex flex-col overflow-hidden ${
          isDark
            ? 'bg-[#0F1218] border-[#252D3C] text-zinc-100'
            : 'bg-white border-zinc-200 text-zinc-900'
        }`}
      >
        {/* Header */}
        <div
          className={`px-5 py-3 border-b flex items-center justify-between shrink-0 ${
            isDark ? 'border-[#1F2530] bg-[#131720]' : 'border-zinc-200 bg-zinc-50/70'
          }`}
        >
          <div>
            <h2 className="text-sm font-semibold">Export Chart</h2>
            <p className="text-[11px] opacity-60">
              Slides, reports, compact embeds &amp; standalone interactive HTML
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

        {/* Main Content: Live Preview + Structured Controls */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          {/* Preview Canvas */}
          <div
            className="flex-1 min-h-60 min-w-0 overflow-auto p-6 flex flex-col items-center justify-center gap-3"
            style={{
              backgroundImage:
                !isHtml && options.background === 'transparent'
                  ? isDark
                    ? 'radial-gradient(#262D3D 1px, transparent 1px)'
                    : 'radial-gradient(#CBD5E1 1px, transparent 1px)'
                  : undefined,
              backgroundSize:
                !isHtml && options.background === 'transparent' ? '14px 14px' : undefined,
              backgroundColor: isDark ? '#090B0E' : '#F3F4F6',
            }}
          >
            {isHtml ? (
              /* Interactive HTML Viewer Preview Frame */
              <div
                className={`w-full max-w-2xl rounded-xl border shadow-xl overflow-hidden ${
                  isDark
                    ? 'bg-[#0F1218] border-[#252D3C]'
                    : 'bg-white border-zinc-200'
                }`}
              >
                <div
                  className={`px-3 py-2 border-b flex items-center justify-between gap-2 text-[11px] ${
                    isDark
                      ? 'bg-[#131720] border-[#1F2530] text-zinc-400'
                      : 'bg-zinc-50 border-zinc-200 text-zinc-500'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-2 h-2 rounded-full bg-rose-400/75" />
                    <span className="w-2 h-2 rounded-full bg-amber-400/75" />
                    <span className="w-2 h-2 rounded-full bg-emerald-400/75" />
                    <span className="ml-1.5 font-mono text-[10.5px] truncate">{htmlFilename}</span>
                  </div>
                  <span
                    className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-medium ${
                      isDark
                        ? 'bg-indigo-500/20 text-indigo-200'
                        : 'bg-indigo-50 text-indigo-700'
                    }`}
                  >
                    Interactive · Read-only
                  </span>
                </div>
                <div className="p-3 flex items-center justify-center bg-black/[0.03]">
                  {previewUrl && (
                    <img
                      src={previewUrl}
                      alt={`Preview of ${project.title}`}
                      className="max-w-full max-h-[48vh] object-contain rounded"
                    />
                  )}
                </div>
                <div
                  className={`px-3.5 py-2 border-t text-[10.5px] flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 opacity-70 ${
                    isDark ? 'border-[#1F2530]' : 'border-zinc-200'
                  }`}
                >
                  <span>Zoom Day–Decade</span>
                  <span>·</span>
                  <span>Pan &amp; Scrubber</span>
                  <span>·</span>
                  <span>Search &amp; Filter</span>
                  <span>·</span>
                  <span>Clickable Dependencies</span>
                </div>
              </div>
            ) : (
              previewUrl && (
                <img
                  src={previewUrl}
                  alt={`Preview of ${project.title}`}
                  className={`max-w-full max-h-[58vh] object-contain shadow-lg ${
                    options.sharpCorners ? 'rounded-none' : 'rounded-lg'
                  }`}
                />
              )
            )}

            {/* Preview Status Pills */}
            <div className="flex flex-wrap items-center justify-center gap-2">
              {!isHtml && pageCount > 1 && (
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

              {isHtml && (
                <div
                  className={`text-[11px] tabular-nums px-2.5 py-1 rounded-full border ${
                    isDark
                      ? 'bg-[#131720] border-[#252D3C] text-zinc-300'
                      : 'bg-white border-zinc-200 text-zinc-600'
                  }`}
                >
                  {totalRows.toLocaleString()} {totalRows === 1 ? 'row' : 'rows'} ·{' '}
                  {options.includeOverlap ? 'Gantt + Overlap · ' : ''}Offline single file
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

              {!isHtml && dims && (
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
                      · {options.scale}x: {dims.width * options.scale} ×{' '}
                      {dims.height * options.scale} px
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right Controls Column: Scrollable Body + Sticky Action Footer */}
          <div
            className={`w-full md:w-[340px] shrink-0 border-t md:border-t-0 md:border-l flex flex-col min-h-0 ${
              isDark ? 'border-[#1F2530]' : 'border-zinc-200'
            }`}
          >
            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
              {/* 1. Format */}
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
                        aria-pressed={active}
                        onClick={() => setOptions((o) => ({ ...o, format: id }))}
                        className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${segmentedBtn(active)}`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Inline PNG Scale */}
                {options.format === 'png' && (
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="text-[11px] opacity-65">Resolution scale</span>
                    <div className="inline-flex gap-1">
                      {([1, 2, 3] as const).map((s) => {
                        const active = options.scale === s;
                        return (
                          <button
                            key={s}
                            type="button"
                            onClick={() => setOptions((o) => ({ ...o, scale: s }))}
                            className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold tabular-nums cursor-pointer transition-colors ${segmentedBtn(active)}`}
                          >
                            {s}x
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {isHtml && (
                  <div className="mt-2 space-y-2">
                    <p className="text-[11px] opacity-65 leading-snug">
                      Self-contained browser file — recipients can pan, zoom, filter, sort, and inspect items without installing Plott.
                    </p>
                    <label
                      className={`flex items-start justify-between gap-2.5 px-2.5 py-2 rounded-lg border cursor-pointer transition-colors ${
                        options.includeOverlap
                          ? isDark
                            ? 'border-indigo-400/50 bg-indigo-500/12 text-indigo-100'
                            : 'border-indigo-300 bg-indigo-50/70 text-indigo-950'
                          : isDark
                            ? 'border-[#252D3C] bg-[#0B0E14] text-zinc-300 hover:bg-white/[0.03]'
                            : 'border-zinc-200 bg-zinc-50/70 text-zinc-700 hover:bg-zinc-100/70'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold leading-tight">
                          Include Overlap view
                        </div>
                        <div className="text-[10.5px] opacity-65 mt-0.5 leading-snug">
                          Adds Gantt / Split / Overlap view switcher with live concurrency counts
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        aria-label="Include overlap view in HTML export"
                        checked={options.includeOverlap}
                        onChange={(e) =>
                          setOptions((o) => ({ ...o, includeOverlap: e.target.checked }))
                        }
                        className="accent-indigo-600 w-3.5 h-3.5 mt-0.5 shrink-0 cursor-pointer"
                      />
                    </label>
                  </div>
                )}
              </div>

              {/* 2. Layout Preset (Static Image/Vector Formats Only) */}
              {!isHtml && (
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider opacity-60 mb-1.5">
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
                          aria-pressed={active}
                          onClick={() => selectPreset(pid)}
                          className={`text-left p-2 rounded-lg border transition-colors cursor-pointer ${segmentedBtn(active)}`}
                        >
                          <div className="flex items-center gap-2">
                            <PresetThumbnail preset={pid} active={active} />
                            <div className="min-w-0">
                              <div className="text-[11.5px] font-semibold leading-tight truncate">
                                {info.label}
                              </div>
                              <div className="text-[10px] opacity-65 mt-0.5 truncate">
                                {info.shortSpec}
                              </div>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Inline 16:9 Slide Fit Toggle */}
                  {options.preset === 'slide-16-9' && (
                    <div className="mt-2 grid grid-cols-2 gap-1.5">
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
                            className={`py-1.5 px-2 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${segmentedBtn(active)}`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* 3. Date Range & Scope */}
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
                        className={`py-1.5 px-2 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${segmentedBtn(active)}`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>

                {options.dateRangeMode === 'auto' &&
                  viewDateRangeActive &&
                  options.useActiveFilter && (
                    <div className="mt-1.5 text-[10.5px] opacity-65 tabular-nums">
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
                          style={{ colorScheme: isDark ? 'dark' : 'light' }}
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
                          style={{ colorScheme: isDark ? 'dark' : 'light' }}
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

                {filterActive && (
                  <label className="mt-2.5 flex items-center justify-between text-xs cursor-pointer">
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

              {/* 4. Collapsible Customize Section */}
              <div
                className={`rounded-xl border overflow-hidden ${
                  isDark ? 'border-[#252D3C] bg-[#131720]/50' : 'border-zinc-200 bg-zinc-50/50'
                }`}
              >
                <button
                  type="button"
                  aria-expanded={customizeOpen}
                  onClick={() => setCustomizeOpen((open) => !open)}
                  className={`w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors ${
                    isDark ? 'hover:bg-white/[0.03]' : 'hover:bg-zinc-100/70'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <SlidersHorizontal className="w-3.5 h-3.5 opacity-70 shrink-0" />
                    <span className="text-xs font-semibold">Customize</span>
                    {isPresetModified && (
                      <span
                        className={`text-[10px] px-1.5 py-0.2 rounded-full font-medium ${
                          isDark
                            ? 'bg-indigo-500/20 text-indigo-200'
                            : 'bg-indigo-100 text-indigo-700'
                        }`}
                      >
                        Modified
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 min-w-0">
                    {!customizeOpen && (
                      <span className="text-[10.5px] opacity-55 truncate max-w-[140px]">
                        {customizeSummary}
                      </span>
                    )}
                    {customizeOpen ? (
                      <ChevronUp className="w-3.5 h-3.5 opacity-60 shrink-0" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 opacity-60 shrink-0" />
                    )}
                  </div>
                </button>

                {customizeOpen && (
                  <div
                    className={`px-3 pb-3 pt-2.5 space-y-3 border-t ${
                      isDark ? 'border-[#1F2530]' : 'border-zinc-200/80'
                    }`}
                  >
                    {/* Bar Labels */}
                    <div>
                      <div className="text-[10.5px] font-semibold uppercase tracking-wider opacity-55 mb-1.5">
                        Bar Labels
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        {(
                          [
                            ['inside', 'Inside'],
                            ['auto', 'Full'],
                            ['none', 'Hidden'],
                          ] as [BarLabelMode, string][]
                        ).map(([mode, label]) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => setOptions((o) => ({ ...o, barLabels: mode }))}
                            className={`py-1 px-1.5 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${segmentedBtn(options.barLabels === mode)}`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Background (Static SVG/PNG only) */}
                    {!isHtml && (
                      <div>
                        <div className="text-[10.5px] font-semibold uppercase tracking-wider opacity-55 mb-1.5">
                          Background
                        </div>
                        <div className="grid grid-cols-2 gap-1">
                          {(
                            [
                              ['card', 'Framed Card'],
                              ['transparent', 'Transparent'],
                            ] as const
                          ).map(([bg, label]) => (
                            <button
                              key={bg}
                              type="button"
                              onClick={() => setOptions((o) => ({ ...o, background: bg }))}
                              className={`py-1 px-2 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${segmentedBtn(options.background === bg)}`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Elements & Density Pill Toggles */}
                    <div>
                      <div className="text-[10.5px] font-semibold uppercase tracking-wider opacity-55 mb-1.5">
                        Elements &amp; Style
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(
                          [
                            {
                              key: 'includeHeader' as const,
                              label: 'Title & subtitle',
                              show: true,
                            },
                            {
                              key: 'includeLegend' as const,
                              label: 'Color legend',
                              show: true,
                            },
                            {
                              key: 'includeColumns' as const,
                              label: 'Metadata cols',
                              show: hasCustomColumns,
                            },
                            {
                              key: 'compactRows' as const,
                              label: 'Compact rows',
                              show: true,
                            },
                            {
                              key: 'sharpCorners' as const,
                              label: 'Sharp corners',
                              show: true,
                            },
                            {
                              key: 'tightBounds' as const,
                              label: 'Tight margins',
                              show: !isHtml,
                            },
                          ] as const
                        )
                          .filter((item) => item.show)
                          .map((item) => {
                            const checked = options[item.key];
                            return (
                              <label
                                key={item.key}
                                className={`flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors select-none ${pillToggleBtn(checked)}`}
                              >
                                <span className="truncate">{item.label}</span>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) =>
                                    setOptions((o) => ({
                                      ...o,
                                      [item.key]: e.target.checked,
                                    }))
                                  }
                                  className="accent-indigo-600 w-3 h-3 shrink-0 cursor-pointer"
                                />
                              </label>
                            );
                          })}
                      </div>
                    </div>

                    {isPresetModified && (
                      <button
                        type="button"
                        onClick={() => selectPreset(options.preset)}
                        className={`w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
                          isDark
                            ? 'text-zinc-300 hover:bg-white/[0.05]'
                            : 'text-zinc-600 hover:bg-zinc-200/60'
                        }`}
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reset to {currentPreset.label}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Sticky Action Footer */}
            <div
              className={`shrink-0 border-t p-4 space-y-2 ${
                isDark ? 'border-[#1F2530] bg-[#131720]/70' : 'border-zinc-200 bg-zinc-50/70'
              }`}
            >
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
                      'PNG dimensions exceed browser canvas limits. Switch to SVG, 1x scale, or paginated 16:9 slides.'}
                  </span>
                </div>
              )}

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
                    : isHtml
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

              {!isHtml && (
                <div className={pageCount > 1 ? 'grid grid-cols-2 gap-1.5' : ''}>
                  {pageCount > 1 && (
                    <button
                      type="button"
                      disabled={busy || pngTooLarge}
                      onClick={() => void handleDownload(true)}
                      className={`inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl text-[11.5px] font-medium border transition-colors cursor-pointer disabled:opacity-45 ${
                        isDark
                          ? 'border-[#252D3C] hover:bg-white/[0.06] text-zinc-200'
                          : 'border-zinc-200 bg-white hover:bg-zinc-100 text-zinc-700'
                      }`}
                    >
                      <Download className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Slide {safePageIdx + 1} Only</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleCopySvg()}
                    className={`w-full inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl text-[11.5px] font-medium border transition-colors cursor-pointer ${
                      isDark
                        ? 'border-[#252D3C] hover:bg-white/[0.06] text-zinc-200'
                        : 'border-zinc-200 bg-white hover:bg-zinc-100 text-zinc-700'
                    }`}
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        <span className="truncate">Copied SVG</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">
                          {pageCount > 1
                            ? `Copy Slide ${safePageIdx + 1}`
                            : 'Copy SVG for PowerPoint / Figma'}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
