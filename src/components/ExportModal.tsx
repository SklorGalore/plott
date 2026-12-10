import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileCode2,
  Image as ImageIcon,
  X,
} from 'lucide-react';
import { useIconCacheVersion } from '@/components/CharmIcon';
import { copySvgToClipboard, downloadPng, downloadSvg } from '@/core/export';
import { preloadIconsForProject } from '@/core/icons';
import { hasActiveFilter } from '@/core/metadata';
import {
  EXPORT_PRESETS,
  getSvgDimensions,
  renderStandaloneSvg,
} from '@/core/renderSvg';
import {
  DEFAULT_EXPORT_OPTIONS,
  type ExportOptions,
  type ExportPreset,
} from '@/core/types';
import { useGanttStore } from '@/store/useGanttStore';

const PRESET_ORDER: ExportPreset[] = ['slide-16-9', 'report', 'compact', 'auto'];

export function ExportModal() {
  const { project, filter, sort, drawer, setDrawer } = useGanttStore();
  const isDark = project.settings.theme === 'dark';

  const [options, setOptions] = useState<ExportOptions>({
    ...DEFAULT_EXPORT_OPTIONS,
    preset: 'slide-16-9',
    tightBounds: true,
    compactRows: true,
    padding: EXPORT_PRESETS['slide-16-9'].defaultPadding,
  });
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const iconVersion = useIconCacheVersion();

  useEffect(() => {
    if (drawer === 'export') {
      void preloadIconsForProject(project);
    }
  }, [drawer, project]);

  const filterActive = hasActiveFilter(filter);
  const layoutOpts = useMemo(
    () => ({
      filter: filterActive && options.useActiveFilter ? filter : undefined,
      sort,
    }),
    [filterActive, options.useActiveFilter, filter, sort],
  );

  const svgMarkup = useMemo(
    () => (drawer === 'export' ? renderStandaloneSvg(project, options, layoutOpts) : ''),
    [drawer, project, options, layoutOpts, iconVersion],
  );

  const dims = useMemo(
    () => (svgMarkup ? getSvgDimensions(svgMarkup) : null),
    [svgMarkup],
  );

  const previewUrl = useMemo(() => {
    if (!svgMarkup) return '';
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
  }, [svgMarkup]);

  if (drawer !== 'export') return null;

  const selectPreset = (presetId: ExportPreset) => {
    const info = EXPORT_PRESETS[presetId];
    setOptions((o) => ({
      ...o,
      preset: presetId,
      padding: info.defaultPadding,
      tightBounds: info.defaultTight,
      compactRows: info.defaultCompact,
    }));
  };

  const handleDownload = async () => {
    setBusy(true);
    try {
      if (options.format === 'svg') {
        await downloadSvg(project, options, layoutOpts);
      } else {
        await downloadPng(project, options, layoutOpts);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCopySvg = async () => {
    await copySvgToClipboard(project, options, layoutOpts);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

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
              Tight slide &amp; report presets — deterministic vector SVG &amp; Retina PNG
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
                className="max-w-full max-h-[62vh] object-contain rounded-lg shadow-lg"
              />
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

          {/* Right Options Column */}
          <div
            className={`w-full md:w-80 shrink-0 border-t md:border-t-0 md:border-l p-5 space-y-4 overflow-y-auto ${
              isDark ? 'border-[#1F2530]' : 'border-zinc-200'
            }`}
          >
            {/* Layout Presets (PowerPoint / Report / Compact / Auto) */}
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

            {/* Format */}
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider opacity-60 mb-2">
                Format
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'svg', label: 'SVG Vector', Icon: FileCode2 },
                    { id: 'png', label: 'PNG Image', Icon: ImageIcon },
                  ] as const
                ).map(({ id, label, Icon }) => {
                  const active = options.format === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setOptions((o) => ({ ...o, format: id }))}
                      className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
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
            </div>

            {/* PNG Scale */}
            {options.format === 'png' && (
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider opacity-60 mb-2">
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
              <div className="text-[11px] font-semibold uppercase tracking-wider opacity-60 mb-2">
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

            {/* Action Buttons */}
            <div className="pt-2 space-y-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDownload()}
                className={`w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                  isDark
                    ? 'bg-indigo-500 hover:bg-indigo-400 text-white'
                    : 'bg-zinc-900 hover:bg-zinc-800 text-white'
                }`}
              >
                <Download className="w-4 h-4" />
                <span>
                  {busy
                    ? 'Rendering…'
                    : options.format === 'svg'
                      ? 'Download .svg'
                      : `Download .png (${options.scale}x)`}
                </span>
              </button>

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
                    <span>Copy SVG for PowerPoint / Figma</span>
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
