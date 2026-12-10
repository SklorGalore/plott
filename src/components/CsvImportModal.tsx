import { useDeferredValue, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  FileSpreadsheet,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  CSV_FIELD_OPTIONS,
  generateSampleCsv,
  importProjectFromCsvMatrix,
  inferCsvColumnMapping,
  parseCsvMatrix,
  type CsvColumnRole,
} from '@/core/csv';
import { downloadTextFile } from '@/core/export';
import { flattenVisibleRows } from '@/core/tree';
import { DEFAULT_SETTINGS } from '@/core/types';
import { useGanttStore } from '@/store/useGanttStore';

const LARGE_CSV_TEXTAREA_THRESHOLD = 100_000;
const CORE_FIELD_OPTIONS = CSV_FIELD_OPTIONS.filter((o) => o.group === 'core');
const OPTIONAL_FIELD_OPTIONS = CSV_FIELD_OPTIONS.filter((o) => o.group === 'optional');

export function CsvImportModal() {
  const { project, drawer, setDrawer, setProject, appendItems } = useGanttStore();
  const isDark = project.settings.theme === 'dark';

  const [csvText, setCsvText] = useState('');
  const [loadedFileName, setLoadedFileName] = useState<string | null>(null);
  const [showRawEditor, setShowRawEditor] = useState(false);
  const [importTitle, setImportTitle] = useState('');
  const [draggingOver, setDraggingOver] = useState(false);
  const [manualMappingState, setManualMappingState] = useState<{
    sig: string;
    roles: CsvColumnRole[];
  } | null>(null);
  const [mapperExpandedOverride, setMapperExpandedOverride] = useState<{
    sig: string;
    expanded: boolean;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const deferredCsvText = useDeferredValue(csvText);
  const isLargeFile = csvText.length > LARGE_CSV_TEXTAREA_THRESHOLD;

  // Parse CSV matrix ONCE per text change so column remapping is instant even on 4,000+ rows
  const matrix = useMemo(() => {
    if (!deferredCsvText.trim()) return [];
    return parseCsvMatrix(deferredCsvText);
  }, [deferredCsvText]);

  const headerSignature = useMemo(
    () => (matrix.length > 0 ? matrix[0].join('\x00') : ''),
    [matrix],
  );

  const inferredColumns = useMemo(() => inferCsvColumnMapping(matrix), [matrix]);

  const hasCustomMapping =
    manualMappingState !== null && manualMappingState.sig === headerSignature;

  const activeMapping = useMemo<CsvColumnRole[]>(() => {
    if (hasCustomMapping && manualMappingState) {
      return manualMappingState.roles;
    }
    return inferredColumns.map((c) => c.role);
  }, [hasCustomMapping, manualMappingState, inferredColumns]);

  // Decouple `importTitle` from CSV parsing so typing a chart title never re-parses 4,000+ rows!
  const parsed = useMemo(() => {
    if (matrix.length === 0) return null;
    return importProjectFromCsvMatrix(matrix, { columnMapping: activeMapping });
  }, [matrix, activeMapping]);

  // Only flatten the first 30 rows needed for the preview table
  const previewRows = useMemo(() => {
    if (!parsed || !parsed.ok) return [];
    return flattenVisibleRows(parsed.items, 'indigo', undefined, undefined, 30);
  }, [parsed]);

  if (drawer !== 'csv') return null;

  const hasNameMapped = activeMapping.includes('name');
  const hasStartOrDateMapped =
    activeMapping.includes('start') ||
    activeMapping.includes('end') ||
    activeMapping.includes('date');
  const hasInferredMatch = inferredColumns.some((c) => c.confidence === 'inferred');
  const defaultMapperExpanded =
    matrix.length >= 2 && (!hasNameMapped || !hasStartOrDateMapped || hasInferredMatch);
  const showMapper =
    mapperExpandedOverride?.sig === headerSignature
      ? mapperExpandedOverride.expanded
      : defaultMapperExpanded;

  const mappedCoreCount = activeMapping.filter((r) => r !== 'meta' && r !== 'ignore').length;
  const metaColCount = activeMapping.filter((r) => r === 'meta').length;
  const ignoredColCount = activeMapping.filter((r) => r === 'ignore').length;

  const handleChangeColumnRole = (colIdx: number, nextRole: CsvColumnRole) => {
    const next = [...activeMapping];
    // Keep canonical Plott fields unique: if another column held `nextRole`, demote it to metadata
    if (nextRole !== 'meta' && nextRole !== 'ignore') {
      for (let i = 0; i < next.length; i++) {
        if (i !== colIdx && next[i] === nextRole) {
          next[i] = 'meta';
        }
      }
    }
    next[colIdx] = nextRole;
    setManualMappingState({ sig: headerSignature, roles: next });
    setMapperExpandedOverride({ sig: headerSignature, expanded: true });
  };

  const handleResetMapping = () => {
    setManualMappingState(null);
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
    setLoadedFileName(file.name);
    setShowRawEditor(text.length <= LARGE_CSV_TEXTAREA_THRESHOLD);
    const stem = file.name.replace(/\.csv$/i, '').replace(/[-_]+/g, ' ').trim();
    if (stem && !importTitle) {
      setImportTitle(stem.replace(/\b\w/g, (c) => c.toUpperCase()));
    }
  };

  const handleLoadSample = () => {
    setCsvText(generateSampleCsv());
    setLoadedFileName(null);
    setShowRawEditor(true);
    setImportTitle('Q3 Platform Delivery');
  };

  const handleDownloadSample = () => {
    downloadTextFile(generateSampleCsv(), 'plott-sample.csv', 'text/csv;charset=utf-8');
  };

  const handleReplace = () => {
    if (!parsed || !parsed.ok) return;
    const autoZoom =
      parsed.project.settings.zoom !== DEFAULT_SETTINGS.zoom
        ? parsed.project.settings.zoom
        : project.settings.zoom;
    const next = {
      ...parsed.project,
      title: importTitle.trim() || parsed.project.title,
      settings: {
        ...project.settings,
        zoom: autoZoom,
        visibleColumns: parsed.project.settings.visibleColumns,
        colorByField:
          parsed.summary.customColumns.find((c) => c.toLowerCase() === 'status') ??
          project.settings.colorByField,
      },
    };
    setProject(next, true, true);
    setDrawer('none');
  };

  const handleAppend = () => {
    if (!parsed || !parsed.ok) return;
    appendItems(parsed.items, parsed.summary.customColumns);
    setDrawer('none');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[2px]"
      onClick={() => setDrawer('none')}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-4xl max-h-[90vh] rounded-2xl border shadow-2xl flex flex-col overflow-hidden ${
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
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-4 h-4 text-indigo-500" />
            <div>
              <h2 className="text-sm font-semibold">Import from CSV</h2>
              <p className="text-[11px] opacity-60">
                Auto-matches your columns to Plott fields, lets you remap any column interactively, and preserves remaining columns as metadata
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDrawer('none')}
            className={`p-1.5 rounded-lg cursor-pointer ${
              isDark ? 'hover:bg-white/10 text-zinc-400' : 'hover:bg-zinc-200/70 text-zinc-500'
            }`}
            aria-label="Close CSV import modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
          {/* Upload Dropzone + Quick Sample actions */}
          <div className="flex flex-col sm:flex-row items-stretch gap-3">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDraggingOver(true);
              }}
              onDragLeave={() => setDraggingOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDraggingOver(false);
                void handleFile(e.dataTransfer.files?.[0]);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`flex-1 rounded-xl border-2 border-dashed p-4 flex items-center justify-center gap-3 cursor-pointer transition-colors ${
                draggingOver
                  ? 'border-indigo-500 bg-indigo-500/10'
                  : isDark
                    ? 'border-[#252D3C] hover:border-indigo-400/60 bg-[#090B0E]'
                    : 'border-zinc-200 hover:border-indigo-400 bg-zinc-50/70'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => {
                  void handleFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <Upload className="w-4 h-4 opacity-70" />
              <div className="text-xs">
                <span className="font-semibold">Click to upload a .csv file</span>
                <span className="opacity-65"> or drag &amp; drop here</span>
              </div>
            </div>

            <div className="flex sm:flex-col gap-2 justify-center">
              <button
                type="button"
                onClick={handleLoadSample}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                  isDark
                    ? 'border-[#252D3C] hover:bg-white/[0.06] text-zinc-200'
                    : 'border-zinc-200 hover:bg-zinc-100 text-zinc-700'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                <span>Load Sample CSV</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadSample}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                  isDark
                    ? 'border-[#252D3C] hover:bg-white/[0.06] text-zinc-300'
                    : 'border-zinc-200 hover:bg-zinc-100 text-zinc-600'
                }`}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Template</span>
              </button>
            </div>
          </div>

          {/* Optional project title + Paste CSV editor */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <label className="text-[11px] font-semibold uppercase tracking-wider opacity-60">
                CSV Data (paste or edit directly)
              </label>
              <input
                type="text"
                value={importTitle}
                onChange={(e) => setImportTitle(e.target.value)}
                placeholder="Chart title (when replacing)…"
                className={`w-60 rounded-lg border px-2.5 py-1 text-xs focus:outline-none ${
                  isDark
                    ? 'bg-[#090B0E] border-[#252D3C] text-zinc-100 focus:border-indigo-400'
                    : 'bg-white border-zinc-200 text-zinc-900 focus:border-indigo-500'
                }`}
              />
            </div>

            {isLargeFile && !showRawEditor ? (
              <div
                className={`rounded-xl border px-3.5 py-3 flex items-center justify-between gap-3 text-xs ${
                  isDark
                    ? 'bg-[#090B0E] border-[#252D3C] text-zinc-200'
                    : 'bg-[#FAFBFD] border-zinc-200 text-zinc-800'
                }`}
              >
                <div className="min-w-0">
                  <div className="font-semibold truncate">
                    {loadedFileName ?? 'Large CSV loaded'}
                  </div>
                  <div className="text-[11px] opacity-65 tabular-nums mt-0.5">
                    {(csvText.length / 1024).toFixed(0)} KB · Raw text editor collapsed for fast performance
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowRawEditor(true)}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer ${
                      isDark
                        ? 'border-[#252D3C] hover:bg-white/[0.06] text-zinc-200'
                        : 'border-zinc-200 hover:bg-zinc-100 text-zinc-700'
                    }`}
                  >
                    Edit raw CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCsvText('');
                      setLoadedFileName(null);
                      setShowRawEditor(false);
                    }}
                    className="text-[11px] text-rose-500 hover:underline cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>
            ) : (
              <textarea
                rows={6}
                value={csvText}
                onChange={(e) => {
                  setCsvText(e.target.value);
                  setLoadedFileName(null);
                }}
                spellCheck={false}
                placeholder="id,group,type,name,start,end,progress,assignee,color,depends_on&#10;t-1,Discovery,task,User interviews,2026-04-06,2026-04-12,100,Maya,#6366F1,"
                className={`w-full rounded-xl border p-3 font-mono-code text-xs leading-relaxed resize-y focus:outline-none ${
                  isDark
                    ? 'bg-[#090B0E] border-[#252D3C] text-zinc-200 focus:border-indigo-400'
                    : 'bg-[#FAFBFD] border-zinc-200 text-zinc-800 focus:border-indigo-500'
                }`}
              />
            )}
          </div>

          {/* Interactive Column Mapping (shown whenever CSV has headers + data) */}
          {matrix.length >= 2 && inferredColumns.length > 0 && (
            <div
              className={`rounded-xl border overflow-hidden ${
                !hasNameMapped
                  ? isDark
                    ? 'border-amber-500/50 bg-[#0C1017]'
                    : 'border-amber-300 bg-amber-50/30'
                  : isDark
                    ? 'border-[#1F2530] bg-[#0C1017]'
                    : 'border-zinc-200 bg-zinc-50/50'
              }`}
            >
              <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setMapperExpandedOverride({
                      sig: headerSignature,
                      expanded: !showMapper,
                    })
                  }
                  aria-expanded={showMapper}
                  className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer"
                >
                  {showMapper ? (
                    <ChevronDown className="w-3.5 h-3.5 opacity-70" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 opacity-70" />
                  )}
                  <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-500" />
                  <span>Column Mapping</span>
                  <span className="text-[11px] font-normal opacity-65 tabular-nums">
                    ({mappedCoreCount} mapped · {metaColCount} metadata
                    {ignoredColCount > 0 ? ` · ${ignoredColCount} ignored` : ''})
                  </span>
                </button>

                <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                  <span
                    className={`px-2 py-0.5 rounded-full font-medium ${
                      hasNameMapped
                        ? isDark
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-emerald-100 text-emerald-800'
                        : isDark
                          ? 'bg-rose-500/20 text-rose-300'
                          : 'bg-rose-100 text-rose-700'
                    }`}
                  >
                    {hasNameMapped ? 'Name ✓' : 'Name required'}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full font-medium ${
                      hasStartOrDateMapped
                        ? isDark
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-emerald-100 text-emerald-800'
                        : isDark
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {hasStartOrDateMapped ? 'Dates ✓' : 'No dates mapped'}
                  </span>
                  {hasCustomMapping && (
                    <button
                      type="button"
                      onClick={handleResetMapping}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-indigo-500 hover:underline font-medium cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reset auto-match</span>
                    </button>
                  )}
                </div>
              </div>

              {showMapper && (
                <div
                  className={`px-3.5 pb-3.5 pt-2 border-t space-y-2 ${
                    isDark ? 'border-[#1F2530]' : 'border-zinc-200/80'
                  }`}
                >
                  <p className="text-[11px] opacity-65">
                    Review auto-matched columns or choose how each CSV column maps to Plott. Any column left as{' '}
                    <span className="font-medium">Metadata Column</span> becomes available for sidebar columns, filtering, sorting, and color-by-field.
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-60 overflow-y-auto pr-0.5">
                    {inferredColumns.map((col) => {
                      const currentRole = activeMapping[col.index] ?? 'meta';
                      const isOverridden =
                        hasCustomMapping && currentRole !== col.role;
                      const isCore = currentRole !== 'meta' && currentRole !== 'ignore';
                      const badgeText = isOverridden
                        ? 'Manual'
                        : col.confidence === 'exact' && isCore
                          ? 'Auto'
                          : col.confidence === 'inferred' && isCore
                            ? 'Suggested'
                            : null;

                      return (
                        <div
                          key={`${col.index}-${col.header}`}
                          className={`rounded-lg border px-2.5 py-2 flex items-center gap-2 ${
                            isCore
                              ? isDark
                                ? 'bg-indigo-500/[0.08] border-indigo-400/35'
                                : 'bg-indigo-50/60 border-indigo-200'
                              : currentRole === 'ignore'
                                ? isDark
                                  ? 'bg-[#090B0E]/60 border-[#1F2530] opacity-60'
                                  : 'bg-zinc-100/70 border-zinc-200 opacity-65'
                                : isDark
                                  ? 'bg-[#090B0E] border-[#252D3C]'
                                  : 'bg-white border-zinc-200'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span
                                className="text-xs font-semibold truncate"
                                title={col.header}
                              >
                                {col.header}
                              </span>
                              {badgeText && (
                                <span
                                  className={`text-[9.5px] px-1.5 py-0.2 rounded-full font-semibold shrink-0 ${
                                    badgeText === 'Suggested'
                                      ? isDark
                                        ? 'bg-amber-500/20 text-amber-300'
                                        : 'bg-amber-100 text-amber-800'
                                      : isDark
                                        ? 'bg-indigo-500/25 text-indigo-200'
                                        : 'bg-indigo-100 text-indigo-700'
                                  }`}
                                >
                                  {badgeText}
                                </span>
                              )}
                            </div>
                            <div
                              className="text-[10.5px] opacity-55 truncate tabular-nums mt-0.5"
                              title={col.samples.join(' · ')}
                            >
                              {col.samples.length > 0
                                ? col.samples.slice(0, 2).join(' · ')
                                : '(empty)'}
                            </div>
                          </div>

                          <ArrowRight className="w-3 h-3 opacity-35 shrink-0" />

                          <select
                            aria-label={`Map column ${col.header}`}
                            value={currentRole}
                            onChange={(e) =>
                              handleChangeColumnRole(
                                col.index,
                                e.target.value as CsvColumnRole,
                              )
                            }
                            className={`w-40 shrink-0 rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer focus:outline-none ${
                              isDark
                                ? 'bg-[#0F1218] border-[#252D3C] text-zinc-100 focus:border-indigo-400'
                                : 'bg-white border-zinc-200 text-zinc-800 focus:border-indigo-500'
                            }`}
                          >
                            <optgroup label="Core Timeline Fields">
                              {CORE_FIELD_OPTIONS.map((opt) => (
                                <option key={opt.role} value={opt.role}>
                                  {opt.label}
                                  {opt.required ? ' *' : ''}
                                </option>
                              ))}
                            </optgroup>
                            <optgroup label="Optional Fields">
                              {OPTIONAL_FIELD_OPTIONS.map((opt) => (
                                <option key={opt.role} value={opt.role}>
                                  {opt.label}
                                </option>
                              ))}
                            </optgroup>
                            <optgroup label="Other">
                              <option value="meta">Metadata Column</option>
                              <option value="ignore">Ignore Column</option>
                            </optgroup>
                          </select>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Parse Diagnostics & Live Preview */}
          {parsed && !parsed.ok && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-start gap-2 ${
                isDark
                  ? 'bg-rose-950/40 border-rose-500/30 text-rose-200'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
              <span>{parsed.error}</span>
            </div>
          )}

          {parsed && parsed.ok && (
            <div className="space-y-3">
              {/* Summary Strip */}
              <div
                className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center gap-3 text-xs ${
                  isDark
                    ? 'bg-emerald-950/25 border-emerald-500/30 text-emerald-200'
                    : 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                }`}
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                <span className="font-semibold">Ready to import:</span>
                <span className="tabular-nums">{parsed.summary.groupCount} phases</span>
                <span>·</span>
                <span className="tabular-nums">{parsed.summary.taskCount} tasks</span>
                <span>·</span>
                <span className="tabular-nums">{parsed.summary.milestoneCount} milestones</span>
                <span>·</span>
                <span className="tabular-nums">
                  {parsed.summary.dependencyCount} dependencies
                </span>
                {parsed.summary.customColumns.length > 0 && (
                  <>
                    <span>·</span>
                    <span>
                      {parsed.summary.customColumns.length} metadata cols (
                      {parsed.summary.customColumns.slice(0, 4).join(', ')}
                      {parsed.summary.customColumns.length > 4 ? '…' : ''})
                    </span>
                  </>
                )}
              </div>

              {parsed.summary.warnings.length > 0 && (
                <div
                  className={`rounded-xl border px-3.5 py-2.5 text-xs space-y-1 ${
                    isDark
                      ? 'bg-amber-950/30 border-amber-500/30 text-amber-200'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                    <span>{parsed.summary.warnings.length} warning(s)</span>
                  </div>
                  <ul className="list-disc pl-5 space-y-0.5 text-[11px] opacity-85">
                    {parsed.summary.warnings.slice(0, 5).map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Preview Table */}
              <div
                className={`rounded-xl border overflow-hidden ${
                  isDark ? 'border-[#1F2530]' : 'border-zinc-200'
                }`}
              >
                <div className="max-h-48 overflow-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead
                      className={`sticky top-0 text-[10.5px] uppercase tracking-wider ${
                        isDark ? 'bg-[#131720] text-zinc-400' : 'bg-zinc-50 text-zinc-500'
                      }`}
                    >
                      <tr>
                        <th className="py-2 px-3 font-semibold">Item</th>
                        <th className="py-2 px-3 font-semibold">Type</th>
                        <th className="py-2 px-3 font-semibold">Dates</th>
                        {parsed.summary.customColumns.slice(0, 4).map((col) => (
                          <th key={col} className="py-2 px-3 font-semibold">
                            {col}
                          </th>
                        ))}
                        <th className="py-2 px-3 font-semibold">Depends On</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-current/10">
                      {previewRows.slice(0, 30).map((row) => (
                        <tr key={row.id}>
                          <td
                            className="py-1.5 px-3 font-medium"
                            style={{ paddingLeft: 12 + row.depth * 14 }}
                          >
                            {row.item.name}
                          </td>
                          <td className="py-1.5 px-3 capitalize opacity-70">
                            {row.item.type === 'group' ? 'phase' : row.item.type}
                          </td>
                          <td className="py-1.5 px-3 tabular-nums opacity-75">
                            {row.item.type === 'milestone'
                              ? row.item.date
                              : row.computedStart && row.computedEnd
                                ? `${row.computedStart} → ${row.computedEnd}`
                                : '—'}
                          </td>
                          {parsed.summary.customColumns.slice(0, 4).map((col) => (
                            <td key={col} className="py-1.5 px-3 opacity-80">
                              {row.item.meta?.[col] ?? '—'}
                            </td>
                          ))}
                          <td className="py-1.5 px-3 font-mono-code text-[11px] opacity-75">
                            {row.item.type !== 'group' && row.item.dependsOn?.length
                              ? row.item.dependsOn.join(', ')
                              : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className={`px-5 py-3 border-t flex items-center justify-end gap-2 ${
            isDark ? 'border-[#1F2530] bg-[#131720]' : 'border-zinc-200 bg-zinc-50/70'
          }`}
        >
          <button
            type="button"
            onClick={() => setDrawer('none')}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer ${
              isDark ? 'hover:bg-white/10 text-zinc-300' : 'hover:bg-zinc-200/70 text-zinc-600'
            }`}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!parsed?.ok}
            onClick={handleAppend}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors ${
              parsed?.ok
                ? isDark
                  ? 'border-[#252D3C] hover:bg-white/[0.07] text-zinc-100 cursor-pointer'
                  : 'border-zinc-300 hover:bg-zinc-100 text-zinc-800 cursor-pointer'
                : 'opacity-40 cursor-not-allowed border-transparent'
            }`}
          >
            Append to Current Chart
          </button>
          <button
            type="button"
            disabled={!parsed?.ok}
            onClick={handleReplace}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
              parsed?.ok
                ? isDark
                  ? 'bg-indigo-500 hover:bg-indigo-400 text-white cursor-pointer'
                  : 'bg-zinc-900 hover:bg-zinc-800 text-white cursor-pointer'
                : 'opacity-40 cursor-not-allowed bg-zinc-500 text-white'
            }`}
          >
            Replace Chart
          </button>
        </div>
      </div>
    </div>
  );
}
