import { getIconElementsSync } from './icons';
import type { LayoutOptions } from './layout';
import {
  filterProjectItems,
  normalizeDateRange,
  sortProjectItems,
} from './metadata';
import { PALETTES, THEME_TOKENS } from './themes';
import {
  DEFAULT_EXPORT_OPTIONS,
  type DateRangeFilter,
  type ExportOptions,
  type GanttItem,
  type GanttProject,
  type SortState,
} from './types';

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonForScript(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function collectEmbeddedIcons(project: GanttProject, items: GanttItem[]): Record<string, string[]> {
  const names = new Set<string>();
  function walk(list: GanttItem[]) {
    for (const item of list) {
      if (item.icon) names.add(item.icon);
      if (item.type === 'group') walk(item.children);
      else if (item.type === 'task' && item.children) walk(item.children);
    }
  }
  walk(items);
  const iconFieldMap = project.settings.iconFieldMap ?? {};
  for (const fieldVals of Object.values(iconFieldMap)) {
    for (const icon of Object.values(fieldVals)) {
      if (icon) names.add(icon);
    }
  }

  const embedded: Record<string, string[]> = {};
  for (const name of names) {
    const key = name.trim().toLowerCase().replace(/[\s_]+/g, '-');
    const elements = getIconElementsSync(name);
    if (elements) {
      embedded[key] = elements;
    }
  }
  return embedded;
}

interface HtmlViewerPayload {
  project: GanttProject;
  initialDateRange: DateRangeFilter | null;
  initialSort: SortState | null;
  ui: {
    includeHeader: boolean;
    includeLegend: boolean;
    includeOverlap: boolean;
    sharpCorners: boolean;
    barLabels: ExportOptions['barLabels'];
  };
  themes: typeof THEME_TOKENS;
  paletteColors: (typeof PALETTES)[keyof typeof PALETTES]['colors'];
  paletteId: GanttProject['settings']['palette'];
  icons: Record<string, string[]>;
}

/**
 * Generates a self-contained, offline-ready, interactive read-only Gantt HTML viewer.
 * Recipients can double-click the .html file in any browser with zero dependencies to
 * scroll (2D virtualized for 4,000+ entries across decades), zoom (Day–Decade), expand/collapse
 * groups, search, filter metadata, sort columns, adjust date ranges, re-color by field,
 * and inspect task details & clickable dependency links.
 */
export function renderStandaloneHtml(
  project: GanttProject,
  partialOptions: Partial<ExportOptions> = {},
  layoutOptions: LayoutOptions = {},
): string {
  const options: ExportOptions = {
    ...DEFAULT_EXPORT_OPTIONS,
    ...partialOptions,
  };

  // Resolve effective export date range (explicit custom range takes precedence over active view filter)
  const explicitExportRange: DateRangeFilter | undefined =
    options.dateRangeMode === 'custom' &&
    (options.customStartDate.trim() || options.customEndDate.trim())
      ? {
          start: options.customStartDate.trim() || null,
          end: options.customEndDate.trim() || null,
          hideOutside: options.hideOutsideDateRange,
        }
      : undefined;

  const activeFilter = options.useActiveFilter ? layoutOptions.filter : undefined;
  const effectiveRange = explicitExportRange ?? activeFilter?.dateRange;
  const normalizedRange = normalizeDateRange(effectiveRange);
  const hasRange = normalizedRange.start !== null || normalizedRange.end !== null;

  // Bake active filter / custom date-range pruning into exported items so filtered-out rows are never leaked
  const filterForExport =
    activeFilter || explicitExportRange
      ? {
          query: activeFilter?.query ?? '',
          fields: activeFilter?.fields ?? {},
          dateRange: effectiveRange,
        }
      : undefined;

  const filtered = filterProjectItems(project.items, filterForExport);
  const sortedItems = sortProjectItems(filtered.items, layoutOptions.sort);

  const exportProject: GanttProject = {
    title: project.title,
    subtitle: project.subtitle,
    settings: {
      ...project.settings,
      density: options.compactRows ? 'compact' : project.settings.density,
      visibleColumns: options.includeColumns ? [...(project.settings.visibleColumns ?? [])] : [],
      showLegend: options.includeLegend && project.settings.showLegend,
    },
    items: sortedItems,
  };

  const payload: HtmlViewerPayload = {
    project: exportProject,
    initialDateRange: hasRange ? normalizedRange : null,
    initialSort: layoutOptions.sort ?? null,
    ui: {
      includeHeader: options.includeHeader,
      includeLegend: options.includeLegend,
      includeOverlap: options.includeOverlap,
      sharpCorners: options.sharpCorners,
      barLabels: options.barLabels,
    },
    themes: THEME_TOKENS,
    paletteColors: PALETTES[project.settings.palette].colors,
    paletteId: project.settings.palette,
    icons: collectEmbeddedIcons(exportProject, sortedItems),
  };

  const isDark = project.settings.theme === 'dark';
  const titleEsc = escapeHtml(project.title);
  const payloadJson = safeJsonForScript(payload);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${titleEsc} — Plott Interactive Viewer</title>
  <style>
    :root {
      color-scheme: ${isDark ? 'dark' : 'light'};
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      height: 100%;
      width: 100%;
      overflow: hidden;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Segoe UI", Roboto, sans-serif;
      -webkit-font-smoothing: antialiased;
      font-size: 12px;
    }
    .pg-app {
      display: flex;
      flex-direction: column;
      height: 100vh;
      width: 100vw;
      overflow: hidden;
    }
    .pg-topbar {
      min-height: 52px;
      padding: 8px 16px;
      border-bottom: 1px solid var(--divider);
      background: var(--cardBg);
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px 14px;
      flex-shrink: 0;
      user-select: none;
    }
    .pg-brand {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
      flex: 1 1 220px;
    }
    .pg-logo {
      width: 28px;
      height: 28px;
      border-radius: 8px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      background: var(--logoBg);
      border: 1px solid var(--divider);
    }
    .pg-title-wrap { min-width: 0; }
    .pg-title {
      font-size: 14px;
      font-weight: 650;
      letter-spacing: -0.015em;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      color: var(--textPrimary);
    }
    .pg-subtitle {
      font-size: 11px;
      color: var(--textSecondary);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      margin-top: 1px;
    }
    .pg-badge {
      font-size: 10px;
      font-weight: 600;
      padding: 2px 7px;
      border-radius: 999px;
      border: 1px solid var(--divider);
      color: var(--textMuted);
      background: var(--headerBg);
      white-space: nowrap;
    }
    .pg-seg {
      display: inline-flex;
      align-items: center;
      padding: 2px;
      border-radius: 8px;
      border: 1px solid var(--divider);
      background: var(--canvasBg);
      gap: 2px;
    }
    .pg-seg button {
      border: 0;
      background: transparent;
      color: var(--textSecondary);
      font: inherit;
      font-size: 11.5px;
      font-weight: 500;
      padding: 4px 8px;
      border-radius: 6px;
      cursor: pointer;
    }
    .pg-seg button:hover { color: var(--textPrimary); }
    .pg-seg button.active {
      background: var(--cardBg);
      color: var(--textPrimary);
      font-weight: 600;
      box-shadow: 0 1px 2px rgba(0,0,0,0.08);
    }
    .pg-btn {
      font: inherit;
      font-size: 11.5px;
      font-weight: 500;
      color: var(--textSecondary);
      background: var(--cardBg);
      border: 1px solid var(--divider);
      border-radius: 8px;
      padding: 4px 9px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      white-space: nowrap;
    }
    .pg-btn:hover { color: var(--textPrimary); border-color: var(--accent); }
    .pg-btn.active {
      color: var(--accent);
      border-color: var(--accent);
      background: var(--rowSelectedBg);
    }
    .pg-controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
    }
    .pg-filterbar {
      min-height: 40px;
      padding: 6px 16px;
      border-bottom: 1px solid var(--divider);
      background: var(--headerBg);
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-shrink: 0;
      user-select: none;
    }
    .pg-input, .pg-select {
      font: inherit;
      font-size: 11.5px;
      color: var(--textPrimary);
      background: var(--cardBg);
      border: 1px solid var(--divider);
      border-radius: 8px;
      padding: 4px 8px;
      outline: none;
    }
    .pg-input:focus, .pg-select:focus { border-color: var(--accent); }
    .pg-search { width: 200px; }
    .pg-pop-wrap { position: relative; }
    .pg-popover {
      position: absolute;
      top: calc(100% + 6px);
      left: 0;
      z-index: 60;
      background: var(--cardBg);
      border: 1px solid var(--divider);
      border-radius: 12px;
      box-shadow: 0 14px 36px rgba(0,0,0,0.22);
      padding: 10px;
      min-width: 240px;
      color: var(--textPrimary);
    }
    .pg-popover.right { left: auto; right: 0; }
    .pg-popover.hidden { display: none; }
    .pg-pop-title {
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--textMuted);
      margin-bottom: 6px;
    }
    .pg-check-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 4px 6px;
      border-radius: 6px;
      cursor: pointer;
      font-size: 11.5px;
    }
    .pg-check-row:hover { background: var(--rowHoverBg); }
    .pg-chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px;
      border-radius: 999px;
      border: 1px solid var(--accent);
      background: var(--rowSelectedBg);
      color: var(--accent);
      font-size: 11px;
      font-weight: 500;
      font-variant-numeric: tabular-nums;
    }
    .pg-chip button {
      border: 0;
      background: transparent;
      color: inherit;
      cursor: pointer;
      padding: 0 2px;
      font-size: 12px;
      line-height: 1;
    }
    .pg-main {
      flex: 1;
      min-height: 0;
      display: flex;
      overflow: hidden;
      position: relative;
      background: var(--cardBg);
    }
    .pg-sidebar {
      flex-shrink: 0;
      display: flex;
      flex-direction: column;
      border-right: 1px solid var(--divider);
      background: var(--sidebarBg);
      user-select: none;
    }
    .pg-sidebar-hdr {
      flex-shrink: 0;
      display: flex;
      align-items: flex-end;
      border-bottom: 1px solid var(--divider);
      background: var(--headerBg);
    }
    .pg-hdr-btn {
      border: 0;
      background: transparent;
      color: var(--textMuted);
      font: inherit;
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 0;
      min-width: 0;
    }
    .pg-hdr-btn:hover, .pg-hdr-btn.active { color: var(--accent); }
    .pg-sidebar-scroll {
      flex: 1;
      overflow-y: auto;
      overflow-x: hidden;
    }
    .pg-row {
      display: flex;
      align-items: center;
      border-bottom: 1px solid var(--gridLine);
      cursor: pointer;
      position: relative;
    }
    .pg-row-name-cell {
      flex: 1;
      min-width: 0;
      height: 100%;
      display: flex;
      align-items: center;
      padding-right: 8px;
      position: relative;
    }
    .pg-row-text {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex: 1;
      min-width: 0;
    }
    .pg-collapse-btn {
      width: 16px;
      height: 16px;
      border: 0;
      background: transparent;
      color: var(--textSecondary);
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      margin-right: 4px;
      padding: 0;
      flex-shrink: 0;
      font-size: 10px;
    }
    .pg-collapse-btn.empty { opacity: 0; pointer-events: none; }
    .pg-meta-cell {
      width: 84px;
      flex-shrink: 0;
      height: 100%;
      padding: 0 6px;
      border-left: 1px solid var(--gridLine);
      display: flex;
      align-items: center;
      overflow: hidden;
      font-size: 11px;
      color: var(--textSecondary);
      font-variant-numeric: tabular-nums;
    }
    .pg-meta-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 1px 6px;
      border-radius: 999px;
      font-size: 10.5px;
      font-weight: 600;
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .pg-date-cell {
      width: 58px;
      flex-shrink: 0;
      height: 100%;
      padding-right: 8px;
      border-left: 1px solid var(--gridLine);
      display: flex;
      align-items: center;
      justify-content: flex-end;
      font-size: 10.5px;
      color: var(--textMuted);
      font-variant-numeric: tabular-nums;
    }
    .pg-splitter {
      width: 4px;
      margin-left: -2px;
      cursor: col-resize;
      z-index: 10;
      flex-shrink: 0;
    }
    .pg-splitter:hover { background: var(--accent); opacity: 0.45; }
    .pg-timeline {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      user-select: none;
    }
    .pg-axis-scroll {
      flex-shrink: 0;
      overflow: hidden;
      border-bottom: 1px solid var(--divider);
      background: var(--headerBg);
      cursor: grab;
    }
    .pg-body-scroll {
      flex: 1;
      overflow: auto;
      position: relative;
      cursor: grab;
    }
    .pg-panning, .pg-panning * { cursor: grabbing !important; }
    .pg-scrubber-bar {
      flex-shrink: 0;
      height: 36px;
      padding: 0 12px;
      border-top: 1px solid var(--divider);
      background: var(--headerBg);
      display: flex;
      align-items: center;
      gap: 8px;
      user-select: none;
    }
    .pg-scrubber-track {
      flex: 1;
      height: 14px;
      border-radius: 999px;
      background: var(--canvasBg);
      border: 1px solid var(--gridLine);
      position: relative;
      overflow: hidden;
      cursor: pointer;
    }
    .pg-scrubber-thumb {
      position: absolute;
      top: 1px;
      bottom: 1px;
      min-width: 28px;
      border-radius: 999px;
      background: var(--textMuted);
      opacity: 0.72;
      cursor: grab;
    }
    .pg-scrubber-thumb:hover, .pg-panning .pg-scrubber-thumb {
      background: var(--accent);
      opacity: 0.95;
    }
    .pg-scrubber-today {
      position: absolute;
      top: 0;
      bottom: 0;
      width: 2px;
      pointer-events: none;
      z-index: 2;
    }
    .pg-inspector {
      width: 320px;
      flex-shrink: 0;
      border-left: 1px solid var(--divider);
      background: var(--sidebarBg);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      z-index: 20;
    }
    .pg-inspector.hidden { display: none; }
    .pg-insp-hdr {
      height: 44px;
      padding: 0 14px;
      border-bottom: 1px solid var(--divider);
      background: var(--headerBg);
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-shrink: 0;
      font-weight: 650;
      font-size: 12px;
    }
    .pg-insp-body {
      flex: 1;
      overflow-y: auto;
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .pg-insp-label {
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--textMuted);
      margin-bottom: 4px;
    }
    .pg-insp-box {
      padding: 8px 10px;
      border-radius: 8px;
      border: 1px solid var(--gridLine);
      background: var(--headerBg);
      font-size: 12px;
      line-height: 1.45;
      word-break: break-word;
    }
    .pg-dep-link {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 3px 8px;
      border-radius: 6px;
      border: 1px solid var(--divider);
      background: var(--cardBg);
      color: var(--textPrimary);
      font-size: 11px;
      cursor: pointer;
      max-width: 100%;
    }
    .pg-dep-link:hover { border-color: var(--accent); color: var(--accent); }
    .pg-legend {
      flex-shrink: 0;
      padding: 6px 16px;
      border-top: 1px solid var(--divider);
      background: var(--headerBg);
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 14px;
      font-size: 11px;
      color: var(--textSecondary);
    }
    .pg-legend.hidden { display: none; }
    .pg-legend-item { display: inline-flex; align-items: center; gap: 5px; }
    .pg-tooltip {
      position: fixed;
      z-index: 80;
      pointer-events: none;
      padding: 6px 10px;
      border-radius: 8px;
      background: #111827;
      color: #F9FAFB;
      border: 1px solid rgba(255,255,255,0.14);
      box-shadow: 0 8px 24px rgba(0,0,0,0.3);
      font-size: 11px;
      line-height: 1.4;
      max-width: 300px;
      display: none;
    }
    .pg-num { font-variant-numeric: tabular-nums; }
    .pg-workspace-col { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
    .pg-gantt-row { flex: 1; min-height: 0; display: flex; overflow: hidden; }
    .pg-gantt-row.hidden { display: none; }
    .pg-ov-strip { height: 132px; flex-shrink: 0; border-top: 1px solid var(--divider); background: var(--cardBg); display: flex; overflow: hidden; user-select: none; }
    .pg-ov-strip.hidden { display: none; }
    .pg-ov-strip-side { flex-shrink: 0; border-right: 1px solid var(--divider); background: var(--headerBg); padding: 8px 12px; display: flex; flex-direction: column; justify-content: space-between; overflow: hidden; }
    .pg-ov-strip-chart { flex: 1; min-width: 0; position: relative; overflow: hidden; }
    .pg-ov-strip-scroll { width: 100%; height: 100%; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; }
    .pg-ov-view { flex: 1; min-height: 0; display: flex; overflow: hidden; user-select: none; background: var(--cardBg); }
    .pg-ov-view.hidden { display: none; }
    .pg-ov-side { flex-shrink: 0; border-right: 1px solid var(--divider); background: var(--sidebarBg); display: flex; flex-direction: column; overflow: hidden; }
    .pg-ov-side-hdr { padding: 10px 12px; border-bottom: 1px solid var(--divider); background: var(--headerBg); flex-shrink: 0; }
    .pg-ov-side-list { flex: 1; min-height: 0; overflow-y: auto; }
    .pg-ov-ev { width: 100%; text-align: left; border: 0; border-bottom: 1px solid var(--gridLine); background: transparent; color: var(--textPrimary); padding: 7px 12px; cursor: pointer; display: flex; align-items: flex-start; gap: 8px; font: inherit; }
    .pg-ov-ev:hover { background: var(--rowHoverBg); }
    .pg-ov-ev.selected { background: var(--rowSelectedBg); }
    .pg-ov-peaks { flex-shrink: 0; border-top: 1px solid var(--divider); background: var(--headerBg); padding: 8px 12px; }
    .pg-ov-peak-btn { width: 100%; border: 0; background: transparent; color: var(--textSecondary); border-radius: 5px; padding: 3px 6px; font: inherit; font-size: 11px; display: flex; justify-content: space-between; gap: 8px; cursor: pointer; }
    .pg-ov-peak-btn:hover { background: var(--rowHoverBg); color: var(--textPrimary); }
    .pg-ov-peak-btn.active { background: var(--rowSelectedBg); color: var(--accent); font-weight: 600; }
    .pg-ov-right { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
    .pg-ov-bar { flex-shrink: 0; border-bottom: 1px solid var(--divider); background: var(--headerBg); padding: 7px 14px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
    .pg-ov-kpi { display: inline-flex; align-items: center; gap: 5px; padding: 3px 9px; border-radius: 7px; border: 1px solid var(--divider); background: var(--cardBg); font-size: 11.5px; }
    .pg-ov-grid { flex: 1; min-height: 0; display: flex; overflow: hidden; }
    .pg-ov-yaxis { width: 50px; flex-shrink: 0; border-right: 1px solid var(--divider); background: var(--headerBg); display: flex; flex-direction: column; overflow: hidden; }
    .pg-ov-ycorner { height: 52px; flex-shrink: 0; border-bottom: 1px solid var(--divider); display: flex; align-items: flex-end; justify-content: flex-end; padding: 0 7px 6px; font-size: 10px; font-weight: 650; text-transform: uppercase; letter-spacing: 0.04em; color: var(--textMuted); }
    .pg-ov-plotcol { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
    .pg-ov-axis { height: 52px; flex-shrink: 0; border-bottom: 1px solid var(--divider); background: var(--headerBg); overflow: hidden; }
    .pg-ov-scroll { flex: 1; min-height: 0; overflow-x: auto; overflow-y: hidden; position: relative; }
    .pg-ov-legend { flex-shrink: 0; border-top: 1px solid var(--gridLine); background: var(--headerBg); padding: 5px 14px; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; font-size: 11px; color: var(--textSecondary); }
    .pg-ov-legend.hidden { display: none; }
    @media print {
      .pg-filterbar, .pg-controls, .pg-inspector, .pg-tooltip { display: none !important; }
    }
  </style>
</head>
<body>
  <div id="pg-app" class="pg-app">
    <header id="pg-topbar" class="pg-topbar">
      <div class="pg-brand">
        <div class="pg-logo" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 20 20" fill="none">
            <rect x="2" y="3.5" width="9" height="3" rx="1.5" fill="#818CF8" />
            <rect x="6" y="8.5" width="12" height="3" rx="1.5" fill="#2DD4BF" />
            <rect x="9" y="13.5" width="7" height="3" rx="1.5" fill="#FB7185" />
          </svg>
        </div>
        <div class="pg-title-wrap">
          <div id="pg-title" class="pg-title">${titleEsc}</div>
          <div id="pg-subtitle" class="pg-subtitle">${project.subtitle ? escapeHtml(project.subtitle) : ''}</div>
        </div>
        <span class="pg-badge">Read-Only</span>
      </div>

      <div class="pg-controls">
        <div class="pg-seg hidden" id="pg-view-seg" role="group" aria-label="Timeline view mode">
          <button type="button" data-view="gantt" class="active">Gantt</button>
          <button type="button" data-view="split">Split</button>
          <button type="button" data-view="overlap">Overlap</button>
        </div>

        <div class="pg-seg" id="pg-zoom-seg" role="group" aria-label="Zoom level">
          <button type="button" data-zoom="day">Day</button>
          <button type="button" data-zoom="week">Week</button>
          <button type="button" data-zoom="month">Month</button>
          <button type="button" data-zoom="quarter">Quarter</button>
          <button type="button" data-zoom="year">Year</button>
          <button type="button" data-zoom="decade">Decade</button>
        </div>

        <button id="pg-today-btn" class="pg-btn" type="button" title="Jump to Today (T)">Today</button>
        <button id="pg-expand-all" class="pg-btn" type="button" title="Expand all phases">Expand</button>
        <button id="pg-collapse-all" class="pg-btn" type="button" title="Collapse all phases">Collapse</button>

        <div class="pg-pop-wrap">
          <button id="pg-view-btn" class="pg-btn" type="button">Display</button>
          <div id="pg-view-pop" class="pg-popover right hidden">
            <div class="pg-pop-title">Display Options</div>
            <label class="pg-check-row"><span>Compact rows</span><input type="checkbox" id="pg-opt-compact" /></label>
            <label class="pg-check-row"><span>Dependency arrows</span><input type="checkbox" id="pg-opt-deps" /></label>
            <label class="pg-check-row"><span>Progress fills</span><input type="checkbox" id="pg-opt-progress" /></label>
            <label class="pg-check-row"><span>Weekend shading</span><input type="checkbox" id="pg-opt-weekends" /></label>
            <label class="pg-check-row"><span>Assignees / tags</span><input type="checkbox" id="pg-opt-assignees" /></label>
          </div>
        </div>

        <button id="pg-theme-btn" class="pg-btn" type="button" title="Toggle light / dark theme">Theme</button>
        <button id="pg-print-btn" class="pg-btn" type="button" title="Print view">Print</button>
      </div>
    </header>

    <div class="pg-filterbar">
      <div class="pg-controls">
        <input id="pg-search" class="pg-input pg-search" type="search" placeholder="Search tasks, metadata… (/)" aria-label="Search tasks and metadata" />

        <div class="pg-pop-wrap">
          <button id="pg-cols-btn" class="pg-btn" type="button">Columns</button>
          <div id="pg-cols-pop" class="pg-popover hidden"></div>
        </div>

        <div class="pg-pop-wrap">
          <button id="pg-filter-btn" class="pg-btn" type="button">Filter</button>
          <div id="pg-filter-pop" class="pg-popover hidden" style="min-width: 310px;"></div>
        </div>

        <div class="pg-pop-wrap">
          <button id="pg-range-btn" class="pg-btn" type="button">Date Range</button>
          <div id="pg-range-pop" class="pg-popover hidden" style="width: 270px;">
            <div class="pg-pop-title" style="display:flex;justify-content:space-between;align-items:center;">
              <span>Viewing Date Range</span>
              <button id="pg-range-reset" type="button" style="border:0;background:none;color:var(--accent);cursor:pointer;font-size:11px;font-weight:600;text-transform:none;">Reset</button>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:8px;">
              <div>
                <div style="font-size:10px;color:var(--textMuted);margin-bottom:2px;">From</div>
                <input id="pg-range-start" class="pg-input" type="date" aria-label="Start date" style="width:100%;" />
              </div>
              <div>
                <div style="font-size:10px;color:var(--textMuted);margin-bottom:2px;">To</div>
                <input id="pg-range-end" class="pg-input" type="date" aria-label="End date" style="width:100%;" />
              </div>
            </div>
            <label class="pg-check-row">
              <span>Only show items in range</span>
              <input id="pg-range-hide" type="checkbox" checked />
            </label>
          </div>
        </div>

        <div id="pg-active-chips" class="pg-controls"></div>
        <span id="pg-count-label" style="font-size:11px;color:var(--textMuted);" class="pg-num"></span>
      </div>

      <div class="pg-controls">
        <label for="pg-color-by" style="font-size:11px;color:var(--textMuted);">Color by</label>
        <select id="pg-color-by" class="pg-select" aria-label="Color bars by field"></select>
      </div>
    </div>

    <main class="pg-main">
      <div id="pg-workspace-col" class="pg-workspace-col">
        <div id="pg-gantt-row" class="pg-gantt-row">
          <aside id="pg-sidebar" class="pg-sidebar">
            <div id="pg-sidebar-hdr" class="pg-sidebar-hdr"></div>
            <div id="pg-sidebar-scroll" class="pg-sidebar-scroll">
              <div id="pg-sidebar-spacer" style="position:relative;">
                <div id="pg-sidebar-rows"></div>
              </div>
            </div>
          </aside>

          <div id="pg-splitter" class="pg-splitter" title="Drag to resize sidebar"></div>

          <section class="pg-timeline">
            <div id="pg-axis-scroll" class="pg-axis-scroll" title="Drag or scroll wheel here to pan timeline">
              <div id="pg-axis-spacer" style="position:relative;"></div>
            </div>
            <div id="pg-body-scroll" class="pg-body-scroll">
              <div id="pg-body-spacer" style="position:relative;"></div>
            </div>
            <div id="pg-scrubber-bar" class="pg-scrubber-bar">
              <button id="pg-pan-left" class="pg-btn" type="button" aria-label="Pan timeline left" title="Pan left (Shift+click to jump to start)" style="padding:2px 7px;">◀</button>
              <span id="pg-scrub-start" class="pg-num" style="font-size:10.5px;color:var(--textMuted);flex-shrink:0;"></span>
              <div id="pg-scrub-track" class="pg-scrubber-track" role="slider" aria-label="Timeline horizontal pan scrubber" title="Click or drag to pan across the full timeline (or drag chart / Shift+scroll / ← →)">
                <span id="pg-scrub-today" class="pg-scrubber-today" style="display:none;"></span>
                <div id="pg-scrub-thumb" class="pg-scrubber-thumb"></div>
              </div>
              <span id="pg-scrub-end" class="pg-num" style="font-size:10.5px;color:var(--textMuted);flex-shrink:0;"></span>
              <button id="pg-pan-right" class="pg-btn" type="button" aria-label="Pan timeline right" title="Pan right (Shift+click to jump to end)" style="padding:2px 7px;">▶</button>
              <span id="pg-scrub-window" class="pg-badge pg-num"></span>
            </div>
          </section>
        </div>

        <section id="pg-ov-strip" class="pg-ov-strip hidden" aria-label="Synchronized overlap timeline strip">
          <div id="pg-ov-strip-side" class="pg-ov-strip-side">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
              <span style="font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:var(--textSecondary);">Overlap Count</span>
              <button id="pg-ov-expand" class="pg-btn" type="button" style="padding:2px 6px;font-size:10.5px;" title="Open full Overlap view">Expand</button>
            </div>
            <div id="pg-ov-strip-kpi" class="pg-num" style="font-size:11px;color:var(--textSecondary);"></div>
            <div style="display:flex;gap:4px;flex-wrap:wrap;">
              <select id="pg-ov-strip-gran" class="pg-select" style="padding:2px 5px;font-size:10.5px;" aria-label="Strip overlap period">
                <option value="auto">Auto</option>
                <option value="day">Day</option>
                <option value="week">Week</option>
                <option value="month">Month</option>
                <option value="quarter">Quarter</option>
                <option value="year">Year</option>
              </select>
              <button id="pg-ov-strip-metric" class="pg-btn" type="button" style="padding:2px 6px;font-size:10.5px;">Peak</button>
              <button id="pg-ov-strip-stack" class="pg-btn active" type="button" style="padding:2px 6px;font-size:10.5px;">Stack</button>
            </div>
          </div>
          <div style="width:4px;margin-left:-2px;flex-shrink:0;"></div>
          <div class="pg-ov-strip-chart">
            <div id="pg-ov-strip-scroll" class="pg-ov-strip-scroll">
              <div id="pg-ov-strip-spacer" style="position:relative;height:132px;"></div>
            </div>
          </div>
        </section>

        <section id="pg-ov-view" class="pg-ov-view hidden" aria-label="Overlap timeline view">
          <aside id="pg-ov-side" class="pg-ov-side">
            <div id="pg-ov-side-hdr" class="pg-ov-side-hdr"></div>
            <div id="pg-ov-side-list" class="pg-ov-side-list"></div>
            <div id="pg-ov-peaks" class="pg-ov-peaks"></div>
          </aside>
          <div class="pg-ov-right">
            <div class="pg-ov-bar">
              <div id="pg-ov-kpis" style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;"></div>
              <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
                <select id="pg-ov-gran" class="pg-select" aria-label="Overlap time period">
                  <option value="auto">Period: Auto</option>
                  <option value="day">Day</option>
                  <option value="week">Week</option>
                  <option value="month">Month</option>
                  <option value="quarter">Quarter</option>
                  <option value="year">Year</option>
                </select>
                <div class="pg-seg" id="pg-ov-metric-seg" role="group" aria-label="Overlap metric">
                  <button type="button" data-metric="peak" class="active">Peak</button>
                  <button type="button" data-metric="total">Total</button>
                </div>
                <div class="pg-seg" id="pg-ov-style-seg" role="group" aria-label="Chart style">
                  <button type="button" data-style="bars" class="active">Bars</button>
                  <button type="button" data-style="area">Area</button>
                </div>
                <button id="pg-ov-stack-btn" class="pg-btn active" type="button">Stack</button>
              </div>
            </div>
            <div class="pg-ov-grid">
              <div class="pg-ov-yaxis">
                <div class="pg-ov-ycorner">Count</div>
                <div id="pg-ov-yplot" style="flex:1;min-height:0;overflow:hidden;"></div>
              </div>
              <div class="pg-ov-plotcol">
                <div id="pg-ov-axis" class="pg-ov-axis">
                  <div id="pg-ov-axis-spacer" style="position:relative;height:52px;"></div>
                </div>
                <div id="pg-ov-scroll" class="pg-ov-scroll">
                  <div id="pg-ov-spacer" style="position:relative;"></div>
                </div>
              </div>
            </div>
            <div id="pg-ov-legend" class="pg-ov-legend hidden"></div>
          </div>
        </section>
      </div>

      <aside id="pg-inspector" class="pg-inspector hidden" aria-label="Item details">
        <div class="pg-insp-hdr">
          <span id="pg-insp-kind">Details</span>
          <button id="pg-insp-close" class="pg-btn" type="button" style="padding:2px 6px;">✕</button>
        </div>
        <div id="pg-insp-body" class="pg-insp-body"></div>
      </aside>
    </main>

    <footer id="pg-legend" class="pg-legend"></footer>
    <div id="pg-tooltip" class="pg-tooltip"></div>
  </div>

  <script id="plott-data" type="application/json">${payloadJson}</script>
  <script>
  (function () {
    'use strict';
    var dataEl = document.getElementById('plott-data');
    if (!dataEl) return;
    var DATA = JSON.parse(dataEl.textContent || '{}');
    var PROJECT = DATA.project;
    var THEMES = DATA.themes;
    var PALETTE_COLORS = DATA.paletteColors;
    var PALETTE_ID = DATA.paletteId;
    var ICONS = DATA.icons || {};
    var UI = DATA.ui || {};

    var COLOR_TOKENS = ['indigo', 'teal', 'amber', 'rose', 'violet', 'emerald', 'coral', 'slate'];
    var DAY_WIDTH = { day: 36, week: 19, month: 7.5, quarter: 3.2, year: 0.6, decade: 0.16 };
    var MONTH_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    var MONTH_LONG = ['January','February','March','April','May','June','July','August','September','October','November','December'];
    var WEEKDAY_SHORT = ['S','M','T','W','T','F','S'];
    var DAYS_IN_MONTH = [0,31,28,31,30,31,30,31,31,30,31,30,31];
    var COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
    var MS_PER_DAY = 86400000;
    var ROW_OVERSCAN = 8;
    var X_OVERSCAN = 360;

    // --- Fast pure-integer date utilities ---
    function isLeap(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }
    function daysFromCivil(y, m, d) {
      var yr = m <= 2 ? y - 1 : y;
      var era = Math.floor(yr / 400);
      var yoe = yr - era * 400;
      var doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
      var doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
      return era * 146097 + doe - 719468;
    }
    function parseIso(iso) {
      if (!iso || typeof iso !== 'string') return null;
      var s = iso.trim();
      if (s.length !== 10 || s.charCodeAt(4) !== 45 || s.charCodeAt(7) !== 45) return null;
      var y = Number(s.slice(0, 4)), m = Number(s.slice(5, 7)), d = Number(s.slice(8, 10));
      if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
      if (m < 1 || m > 12 || d < 1) return null;
      var maxD = m === 2 && isLeap(y) ? 29 : DAYS_IN_MONTH[m];
      if (d > maxD) return null;
      return daysFromCivil(y, m, d);
    }
    function epochToParts(ep) {
      var dt = new Date(ep * MS_PER_DAY);
      return { year: dt.getUTCFullYear(), month: dt.getUTCMonth(), day: dt.getUTCDate(), weekday: dt.getUTCDay() };
    }
    function epochToIso(ep) {
      var p = epochToParts(ep);
      return p.year + '-' + String(p.month + 1).padStart(2, '0') + '-' + String(p.day).padStart(2, '0');
    }
    function isWeekend(ep) {
      var wd = (((ep + 4) % 7) + 7) % 7;
      return wd === 0 || wd === 6;
    }
    function todayIso() {
      var n = new Date();
      return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0');
    }
    function minIso(a, b) { return a <= b ? a : b; }
    function maxIso(a, b) { return a >= b ? a : b; }
    function formatShortDate(iso, withYear) {
      var ep = parseIso(iso);
      if (ep === null) return iso || '—';
      var p = epochToParts(ep);
      return withYear ? (MONTH_SHORT[p.month] + " '" + String(p.year).slice(-2)) : (MONTH_SHORT[p.month] + ' ' + p.day);
    }
    function startOfNextMonth(y, m) { return Math.floor(Date.UTC(y, m + 1, 1) / MS_PER_DAY); }
    function startOfQuarter(y, q) { return Math.floor(Date.UTC(y, q * 3, 1) / MS_PER_DAY); }
    function startOfYear(y) { return daysFromCivil(y, 1, 1); }
    function startOfWeekMonday(ep) {
      var wd = (((ep + 4) % 7) + 7) % 7;
      return ep + (wd === 0 ? -6 : 1 - wd);
    }
    function pickZoomForSpan(spanDays) {
      if (spanDays <= 180) return 'week';
      if (spanDays <= 730) return 'month';
      if (spanDays <= 2555) return 'quarter';
      if (spanDays <= 9125) return 'year';
      return 'decade';
    }
    function generateTicks(startDay, endDay, zoom) {
      var top = [], bot = [];
      if (endDay <= startDay) return { top: top, bot: bot };
      if (zoom === 'day') {
        var c = startDay;
        while (c < endDay) {
          var p = epochToParts(c), nx = Math.min(endDay, startOfNextMonth(p.year, p.month));
          top.push({ startDay: c, endDay: nx, label: MONTH_LONG[p.month] + ' ' + p.year });
          c = nx;
        }
        for (var d = startDay; d < endDay; d++) {
          var pd = epochToParts(d);
          bot.push({ startDay: d, endDay: d + 1, label: String(pd.day), subLabel: WEEKDAY_SHORT[pd.weekday], isMajor: pd.weekday === 1 });
        }
        return { top: top, bot: bot };
      }
      if (zoom === 'week') {
        var cw = startDay;
        while (cw < endDay) {
          var pw = epochToParts(cw), nxw = Math.min(endDay, startOfNextMonth(pw.year, pw.month));
          top.push({ startDay: cw, endDay: nxw, label: MONTH_LONG[pw.month] + ' ' + pw.year });
          cw = nxw;
        }
        var wk = startOfWeekMonday(startDay);
        while (wk < endDay) {
          var we = wk + 7, pwk = epochToParts(wk);
          bot.push({ startDay: Math.max(startDay, wk), endDay: Math.min(endDay, we), label: MONTH_SHORT[pwk.month] + ' ' + pwk.day, isMajor: true });
          wk = we;
        }
        return { top: top, bot: bot };
      }
      if (zoom === 'month') {
        var cy = startDay;
        while (cy < endDay) {
          var py = epochToParts(cy), ny = Math.min(endDay, startOfYear(py.year + 1));
          top.push({ startDay: cy, endDay: ny, label: String(py.year) });
          cy = ny;
        }
        var cm = startDay;
        while (cm < endDay) {
          var pm = epochToParts(cm), nm = Math.min(endDay, startOfNextMonth(pm.year, pm.month));
          bot.push({ startDay: cm, endDay: nm, label: MONTH_SHORT[pm.month], isMajor: true });
          cm = nm;
        }
        return { top: top, bot: bot };
      }
      if (zoom === 'quarter') {
        var cyq = startDay;
        while (cyq < endDay) {
          var pyq = epochToParts(cyq), nyq = Math.min(endDay, startOfYear(pyq.year + 1));
          top.push({ startDay: cyq, endDay: nyq, label: String(pyq.year) });
          cyq = nyq;
        }
        var cq = startDay;
        while (cq < endDay) {
          var pq = epochToParts(cq), qi = Math.floor(pq.month / 3), nq = Math.min(endDay, startOfQuarter(pq.year, qi + 1));
          bot.push({ startDay: cq, endDay: nq, label: 'Q' + (qi + 1), isMajor: true });
          cq = nq;
        }
        return { top: top, bot: bot };
      }
      if (zoom === 'year') {
        var cd = startDay;
        while (cd < endDay) {
          var pd2 = epochToParts(cd), ds = Math.floor(pd2.year / 10) * 10, nd = Math.min(endDay, startOfYear(ds + 10));
          top.push({ startDay: cd, endDay: nd, label: ds + 's' });
          cd = nd;
        }
        var cy2 = startDay;
        while (cy2 < endDay) {
          var py2 = epochToParts(cy2), ny2 = Math.min(endDay, startOfYear(py2.year + 1));
          bot.push({ startDay: cy2, endDay: ny2, label: String(py2.year), isMajor: py2.year % 5 === 0 });
          cy2 = ny2;
        }
        return { top: top, bot: bot };
      }
      var cdec = startDay;
      while (cdec < endDay) {
        var pdec = epochToParts(cdec), dstart = Math.floor(pdec.year / 10) * 10, ndec = Math.min(endDay, startOfYear(dstart + 10));
        top.push({ startDay: cdec, endDay: ndec, label: dstart + 's' });
        cdec = ndec;
      }
      var cs = startDay;
      while (cs < endDay) {
        var ps = epochToParts(cs), nb = Math.floor(ps.year / 5) * 5 + 5, ns = Math.min(endDay, startOfYear(nb));
        bot.push({ startDay: cs, endDay: ns, label: String(ps.year), isMajor: ps.year % 10 === 0 });
        cs = ns;
      }
      return { top: top, bot: bot };
    }

    // --- Color & Swatch helpers ---
    var swatchCache = new Map();
    function hexToRgb(h) {
      var c = h.replace('#', '');
      if (c.length === 3) c = c[0]+c[0]+c[1]+c[1]+c[2]+c[2];
      return [parseInt(c.slice(0,2),16)||99, parseInt(c.slice(2,4),16)||102, parseInt(c.slice(4,6),16)||241];
    }
    function rgbToHex(r,g,b) {
      function cl(n) { return Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2,'0'); }
      return ('#' + cl(r) + cl(g) + cl(b)).toUpperCase();
    }
    function mix(a,b,t) { return [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t]; }
    function getSwatch(color, mode) {
      var key = color + '|' + mode;
      if (swatchCache.has(key)) return swatchCache.get(key);
      var out;
      if (PALETTE_COLORS[color]) {
        var base = PALETTE_COLORS[color];
        if (mode === 'light') {
          out = base;
        } else if (PALETTE_ID === 'monochrome' && color !== 'rose') {
          out = Object.assign({}, base, { bar: '#A1A1AA', progress: '#D4D4D8', border: '#D4D4D8', textOnBar: '#090B0E', softBg: '#1F242E', softText: '#E4E4E7', summaryFill: '#D4D4D8' });
        } else {
          out = Object.assign({}, base, { softBg: '#1C2230', softText: '#E5E7EB' });
        }
      } else {
        var rgb = hexToRgb(color || '#6366F1');
        var lum = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
        var darkBase = lum < 0.15;
        var prog = darkBase ? mix(rgb, [255,255,255], 0.22) : mix(rgb, [0,0,0], 0.22);
        var sb = mode === 'light' ? mix(rgb, [255,255,255], 0.88) : mix(rgb, [15,18,24], 0.78);
        var st = mode === 'light' ? mix(rgb, [0,0,0], 0.32) : mix(rgb, [255,255,255], 0.72);
        out = {
          label: color,
          bar: rgbToHex(rgb[0],rgb[1],rgb[2]),
          progress: rgbToHex(prog[0],prog[1],prog[2]),
          border: rgbToHex(prog[0],prog[1],prog[2]),
          textOnBar: lum > 0.62 ? '#111827' : '#FFFFFF',
          softBg: rgbToHex(sb[0],sb[1],sb[2]),
          softText: rgbToHex(st[0],st[1],st[2]),
          summaryFill: rgbToHex(prog[0],prog[1],prog[2])
        };
      }
      swatchCache.set(key, out);
      return out;
    }

    function esc(s) {
      return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }
    function estTextW(text, fs) {
      var u = 0;
      for (var i = 0; i < text.length; i++) {
        var ch = text[i];
        if ('ilI1|.,;:! '.indexOf(ch) !== -1) u += 0.34;
        else if ('mwMW@'.indexOf(ch) !== -1) u += 0.86;
        else if (ch >= 'A' && ch <= 'Z') u += 0.68;
        else u += 0.56;
      }
      return Math.ceil(u * (fs || 11.5));
    }
    function renderIconHtml(icon, size, color) {
      if (!icon) return '';
      var k = icon.trim().toLowerCase().replace(/[\s_]+/g, '-');
      var els = ICONS[k];
      if (els) {
        return '<svg width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="'+color+'" stroke-width="2.15" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;">' + els.join('') + '</svg>';
      }
      return '<span style="font-size:'+Math.max(10,Math.round(size*0.92))+'px;line-height:1;">' + esc(icon.trim().slice(0, 4)) + '</span>';
    }
    function renderIconSvg(icon, x, y, size, color) {
      if (!icon) return '';
      var k = icon.trim().toLowerCase().replace(/[\s_]+/g, '-');
      var els = ICONS[k];
      if (els) {
        var sc = (size / 24).toFixed(4);
        return '<g transform="translate('+x.toFixed(1)+' '+y.toFixed(1)+') scale('+sc+')" fill="none" stroke="'+color+'" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' + els.join('') + '</g>';
      }
      return '<text x="'+(x+size/2).toFixed(1)+'" y="'+(y+size*0.82).toFixed(1)+'" text-anchor="middle" font-size="'+Math.max(9,Math.round(size*0.92))+'">' + esc(icon.trim().slice(0, 4)) + '</text>';
    }

    // --- Metadata & Tree Indexing ---
    function getChildren(item) {
      if (item.type === 'group') return item.children || [];
      if (item.type === 'task') return item.children || [];
      return [];
    }
    function getFieldVal(item, field) {
      if (item.meta && item.meta[field] !== undefined && String(item.meta[field]).trim() !== '') {
        return String(item.meta[field]).trim();
      }
      if (field === 'Assignee' && item.type !== 'group' && item.assignee && item.assignee.trim()) {
        return item.assignee.trim();
      }
      return undefined;
    }

    var itemById = new Map();
    var parentOfId = new Map();
    var dependentsOf = new Map();
    var initialCollapsed = new Set();

    function indexTree(list, parentId) {
      for (var i = 0; i < list.length; i++) {
        var it = list[i];
        itemById.set(it.id, it);
        if (parentId) parentOfId.set(it.id, parentId);
        if (it.collapsed) initialCollapsed.add(it.id);
        if (it.type !== 'group' && it.dependsOn) {
          for (var j = 0; j < it.dependsOn.length; j++) {
            var dep = it.dependsOn[j];
            if (!dependentsOf.has(dep)) dependentsOf.set(dep, []);
            dependentsOf.get(dep).push(it.id);
          }
        }
        var ch = getChildren(it);
        if (ch.length > 0) indexTree(ch, it.id);
      }
    }
    indexTree(PROJECT.items, null);

    function collectFields(items, extraCols) {
      var sets = new Map(), keys = [];
      function ensure(k) { if (!sets.has(k)) { sets.set(k, new Set()); keys.push(k); } return sets.get(k); }
      (extraCols || []).forEach(function (c) { if (c && c.trim()) ensure(c.trim()); });
      var hasAssignee = false, assignees = new Set();
      function walk(list) {
        for (var i = 0; i < list.length; i++) {
          var it = list[i];
          if (it.meta) {
            var ents = Object.entries(it.meta);
            for (var e = 0; e < ents.length; e++) {
              var k = ents[e][0].trim(), v = String(ents[e][1] || '').trim();
              if (!k) continue;
              var s = ensure(k);
              if (v) s.add(v);
            }
          }
          if (it.type !== 'group' && it.assignee && it.assignee.trim()) {
            hasAssignee = true; assignees.add(it.assignee.trim());
          }
          var ch = getChildren(it);
          if (ch.length > 0) walk(ch);
        }
      }
      walk(items);
      var out = keys.map(function (name) {
        return { name: name, values: Array.from(sets.get(name)).sort(COLLATOR.compare) };
      });
      if (hasAssignee && !sets.has('Assignee')) {
        out.push({ name: 'Assignee', values: Array.from(assignees).sort(COLLATOR.compare), isBuiltIn: true });
      }
      return out;
    }
    var ALL_FIELDS = collectFields(PROJECT.items, PROJECT.settings.visibleColumns);

    function inferColorToken(val, idx) {
      var l = val.toLowerCase();
      if (/\\b(forced|emergency|outage|critical|blocked|overdue|high risk|fail|red)\\b/.test(l)) return 'rose';
      if (/\\b(pending|requested|review|at risk|hold|derate|partial|medium|warn|amber)\\b/.test(l)) return 'amber';
      if (/\\b(approved|scheduled|confirmed|complete|completed|done|active|ok|green)\\b/.test(l)) return 'emerald';
      if (/\\b(planned|draft|proposed|normal|standard)\\b/.test(l)) return 'indigo';
      if (/\\b(500\\s*kv|765\\s*kv)\\b/.test(l)) return 'rose';
      if (/\\b(345\\s*kv)\\b/.test(l)) return 'indigo';
      if (/\\b(230\\s*kv)\\b/.test(l)) return 'teal';
      if (/\\b(138\\s*kv|115\\s*kv)\\b/.test(l)) return 'amber';
      return COLOR_TOKENS[idx % COLOR_TOKENS.length];
    }
    function buildFieldMapping(field, values) {
      var overrides = (PROJECT.settings.colorFieldMap && PROJECT.settings.colorFieldMap[field]) || {};
      var used = new Set(), map = {};
      for (var i = 0; i < values.length; i++) {
        if (overrides[values[i]]) map[values[i]] = overrides[values[i]];
      }
      var fb = 0;
      for (var j = 0; j < values.length; j++) {
        var v = values[j];
        if (map[v]) continue;
        var cand = inferColorToken(v, j);
        if (used.has(cand) && used.size < COLOR_TOKENS.length) {
          while (used.has(COLOR_TOKENS[fb % COLOR_TOKENS.length])) fb++;
          cand = COLOR_TOKENS[fb % COLOR_TOKENS.length];
        }
        used.add(cand); map[v] = cand;
      }
      return map;
    }

    // --- Interactive Viewer State ---
    var state = {
      theme: PROJECT.settings.theme || 'light',
      viewMode: 'gantt',
      ovGran: 'auto',
      ovMetric: 'peak',
      ovStyle: 'bars',
      ovStack: true,
      ovPinnedIdx: null,
      zoom: PROJECT.settings.zoom || 'week',
      compact: PROJECT.settings.density === 'compact',
      dense: PROJECT.settings.density === 'dense',
      showWeekends: PROJECT.settings.showWeekends !== false,
      showToday: PROJECT.settings.showToday !== false,
      showProgress: PROJECT.settings.showProgress !== false,
      showAssignees: PROJECT.settings.showAssignees !== false,
      showDependencies: PROJECT.settings.showDependencies !== false,
      visibleColumns: (PROJECT.settings.visibleColumns || []).slice(),
      colorByField: PROJECT.settings.colorByField || null,
      query: '',
      fieldFilters: {},
      dateRange: DATA.initialDateRange ? Object.assign({}, DATA.initialDateRange) : { start: null, end: null, hideOutside: true },
      sort: DATA.initialSort ? Object.assign({}, DATA.initialSort) : null,
      collapsed: new Set(initialCollapsed),
      selectedId: null,
      hoveredId: null,
      sidebarWidth: 310,
      scrollTop: 0,
      scrollLeft: 0,
      vpW: 1000,
      vpH: 700,
      filterTab: ALL_FIELDS.length > 0 ? ALL_FIELDS[0].name : '',
      filterValQuery: ''
    };

    var layout = null;
    var geomById = new Map();

    function applyThemeVars() {
      var t = THEMES[state.theme] || THEMES.light;
      var root = document.documentElement;
      root.style.colorScheme = state.theme;
      var vars = {
        '--canvasBg': t.canvasBg, '--cardBg': t.cardBg, '--headerBg': t.headerBg,
        '--sidebarBg': t.sidebarBg, '--rowAltBg': t.rowAltBg, '--rowHoverBg': t.rowHoverBg,
        '--rowSelectedBg': t.rowSelectedBg, '--gridLine': t.gridLine, '--divider': t.divider,
        '--textPrimary': t.textPrimary, '--textSecondary': t.textSecondary, '--textMuted': t.textMuted,
        '--accent': t.dependencyLineActive, '--logoBg': state.theme === 'dark' ? '#181D27' : '#18181B'
      };
      for (var k in vars) root.style.setProperty(k, vars[k]);
      document.body.style.background = t.canvasBg;
      document.body.style.color = t.textPrimary;
    }

    // --- Filter, Sort, Rollup & Layout Pipeline ---
    function parseLeadingNum(v) {
      var m = /^\\s*([+-]?\\d[\\d,]*(?:\\.\\d+)?)\\s*(?:[a-zA-Z%°/]*)\\s*$/.exec(v);
      if (!m) return null;
      var n = Number(m[1].replace(/,/g, ''));
      return Number.isFinite(n) ? n : null;
    }
    function isEmptyVal(v) {
      if (!v) return true;
      var t = v.trim();
      return t === '' || t === '—' || t === '-' || t === '–';
    }
    function computeRollup(items, cache) {
      var start = null, end = null, pSum = 0, pCnt = 0;
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        if (it.type === 'milestone') {
          start = start ? minIso(start, it.date) : it.date;
          end = end ? maxIso(end, it.date) : it.date;
        } else if (it.type === 'task') {
          var ch = it.children && it.children.length > 0 ? it.children : null;
          var cr = ch ? (cache.get(it.id) || computeRollup(ch, cache)) : null;
          if (ch && !cache.has(it.id)) cache.set(it.id, cr);
          var es = cr && cr.start ? minIso(it.start, cr.start) : it.start;
          var ee = cr && cr.end ? maxIso(it.end, cr.end) : it.end;
          start = start ? minIso(start, es) : es;
          end = end ? maxIso(end, ee) : ee;
          if (cr && cr.pCnt > 0) { pSum += cr.pSum; pCnt += cr.pCnt; }
          else { pSum += (it.progress || 0); pCnt += 1; }
        } else if (it.type === 'group') {
          var gr = cache.get(it.id) || computeRollup(it.children || [], cache);
          if (!cache.has(it.id)) cache.set(it.id, gr);
          if (gr.start) start = start ? minIso(start, gr.start) : gr.start;
          if (gr.end) end = end ? maxIso(end, gr.end) : gr.end;
          pSum += gr.pSum; pCnt += gr.pCnt;
        }
      }
      return { start: start, end: end, pSum: pSum, pCnt: pCnt };
    }

    function filterItems(items) {
      var totalLeaves = 0, matchedLeaves = 0;
      function countLeaves(list) {
        for (var i = 0; i < list.length; i++) {
          var it = list[i], ch = getChildren(it);
          if (it.type === 'group' || ch.length > 0) countLeaves(ch);
          else totalLeaves++;
        }
      }
      countLeaves(items);

      var q = state.query.trim().toLowerCase();
      var fieldEntries = [];
      for (var fk in state.fieldFilters) {
        if (state.fieldFilters[fk] && state.fieldFilters[fk].length > 0) {
          fieldEntries.push([fk, new Set(state.fieldFilters[fk])]);
        }
      }
      var drStart = state.dateRange.start && parseIso(state.dateRange.start) !== null ? state.dateRange.start : null;
      var drEnd = state.dateRange.end && parseIso(state.dateRange.end) !== null ? state.dateRange.end : null;
      if (drStart && drEnd && drEnd < drStart) drEnd = drStart;
      var filterByDate = state.dateRange.hideOutside !== false && (drStart !== null || drEnd !== null);

      if (!q && fieldEntries.length === 0 && !filterByDate) {
        return { items: items, totalLeaves: totalLeaves, matchedLeaves: totalLeaves, drStart: drStart, drEnd: drEnd };
      }

      function matches(it) {
        if (filterByDate) {
          if (it.type === 'milestone') {
            if (drStart && it.date < drStart) return false;
            if (drEnd && it.date > drEnd) return false;
          } else if (it.type === 'task') {
            if (drStart && it.end < drStart) return false;
            if (drEnd && it.start > drEnd) return false;
          }
        }
        if (q) {
          var ok = it.name.toLowerCase().indexOf(q) !== -1;
          if (!ok && it.type !== 'group') {
            if (it.assignee && it.assignee.toLowerCase().indexOf(q) !== -1) ok = true;
            else if (it.notes && it.notes.toLowerCase().indexOf(q) !== -1) ok = true;
          }
          if (!ok && it.meta) {
            for (var mk in it.meta) {
              if (mk.toLowerCase().indexOf(q) !== -1 || String(it.meta[mk]).toLowerCase().indexOf(q) !== -1) { ok = true; break; }
            }
          }
          if (!ok) return false;
        }
        for (var i = 0; i < fieldEntries.length; i++) {
          var val = getFieldVal(it, fieldEntries[i][0]);
          if (!val || !fieldEntries[i][1].has(val)) return false;
        }
        return true;
      }

      function prune(list, inhMeta) {
        var kept = [];
        for (var i = 0; i < list.length; i++) {
          var it = list[i];
          var merged = inhMeta || it.meta ? Object.assign({}, inhMeta || {}, it.meta || {}) : undefined;
          var withMeta = merged ? Object.assign({}, it, { meta: merged }) : it;
          if (it.type === 'group') {
            var fc = prune(it.children || [], merged);
            if (fc.length > 0) kept.push(Object.assign({}, it, { children: fc }));
          } else if (it.type === 'task' && it.children && it.children.length > 0) {
            var fc2 = prune(it.children, merged);
            if (fc2.length > 0) kept.push(Object.assign({}, it, { children: fc2 }));
            else if (matches(withMeta)) { matchedLeaves++; kept.push(Object.assign({}, it, { children: [] })); }
          } else if (matches(withMeta)) {
            matchedLeaves++; kept.push(it);
          }
        }
        return kept;
      }
      return { items: prune(items, null), totalLeaves: totalLeaves, matchedLeaves: matchedLeaves, drStart: drStart, drEnd: drEnd };
    }

    function sortItems(items) {
      if (!state.sort) return items;
      var col = state.sort.column, mult = state.sort.direction === 'asc' ? 1 : -1;
      var earlyCache = new Map();
      function earliest(it) {
        if (earlyCache.has(it.id)) return earlyCache.get(it.id);
        var res = null;
        if (it.type === 'milestone') res = parseIso(it.date);
        else if (it.type === 'task') {
          res = parseIso(it.start);
          var ch = it.children || [];
          for (var i = 0; i < ch.length; i++) { var cd = earliest(ch[i]); if (cd !== null && (res === null || cd < res)) res = cd; }
        } else {
          var chg = it.children || [];
          for (var j = 0; j < chg.length; j++) { var cg = earliest(chg[j]); if (cg !== null && (res === null || cg < res)) res = cg; }
        }
        earlyCache.set(it.id, res);
        return res;
      }
      function sortList(list) {
        var mapped = list.map(function (it) {
          var ch = getChildren(it);
          return ch.length > 0 ? Object.assign({}, it, { children: sortList(ch) }) : it;
        });
        if (mapped.length <= 1) return mapped;
        var allGroups = mapped.every(function (it) { return it.type === 'group'; });
        if (allGroups && col !== '__name__' && col !== '__start__' && !mapped.some(function (g) { return !isEmptyVal(getFieldVal(g, col)); })) {
          return mapped;
        }
        var dec = mapped.map(function (it) {
          if (col === '__name__') {
            var s = it.name.trim(), em = isEmptyVal(s);
            return { it: it, em: em, s: s, n: em ? null : parseLeadingNum(s), e: null };
          }
          if (col === '__start__') {
            return { it: it, em: false, s: it.name, n: null, e: earliest(it) };
          }
          var rv = getFieldVal(it, col), em2 = isEmptyVal(rv), s2 = em2 ? '' : rv.trim();
          return { it: it, em: em2, s: s2, n: em2 ? null : parseLeadingNum(s2), e: earliest(it) };
        });
        dec.sort(function (a, b) {
          if (col === '__start__') {
            if (a.e === null && b.e === null) return 0;
            if (a.e === null) return 1;
            if (b.e === null) return -1;
            if (a.e !== b.e) return (a.e - b.e) * mult;
            return COLLATOR.compare(a.it.name, b.it.name);
          }
          if (a.em !== b.em) return a.em ? 1 : -1;
          if (!a.em) {
            if (a.n !== null && b.n !== null && a.n !== b.n) return (a.n - b.n) * mult;
            var cmp = COLLATOR.compare(a.s, b.s) * mult;
            if (cmp !== 0) return cmp;
          }
          if (col === '__name__') return 0;
          if (a.e !== null && b.e !== null && a.e !== b.e) return a.e - b.e;
          return COLLATOR.compare(a.it.name, b.it.name);
        });
        return dec.map(function (d) { return d.it; });
      }
      return sortList(items);
    }

    function fmtCoord(n) { return String(Number(n.toFixed(1))); }
    function roundedPath(rawPts) {
      var pts = [];
      for (var i = 0; i < rawPts.length; i++) {
        var p = rawPts[i], prev = pts[pts.length - 1];
        if (!prev || Math.hypot(p[0]-prev[0], p[1]-prev[1]) > 0.25) pts.push(p);
      }
      if (pts.length < 2) return '';
      var segs = ['M ' + fmtCoord(pts[0][0]) + ' ' + fmtCoord(pts[0][1])];
      for (var j = 1; j < pts.length - 1; j++) {
        var a = pts[j-1], b = pts[j], c = pts[j+1];
        var v1x = b[0]-a[0], v1y = b[1]-a[1], d1 = Math.hypot(v1x, v1y);
        var v2x = c[0]-b[0], v2y = c[1]-b[1], d2 = Math.hypot(v2x, v2y);
        var r = Math.min(6, d1/2, d2/2);
        if (r < 0.5) { segs.push('L ' + fmtCoord(b[0]) + ' ' + fmtCoord(b[1])); continue; }
        segs.push('L ' + fmtCoord(b[0]-(v1x/d1)*r) + ' ' + fmtCoord(b[1]-(v1y/d1)*r));
        segs.push('Q ' + fmtCoord(b[0]) + ' ' + fmtCoord(b[1]) + ' ' + fmtCoord(b[0]+(v2x/d2)*r) + ' ' + fmtCoord(b[1]+(v2y/d2)*r));
      }
      var last = pts[pts.length - 1];
      segs.push('L ' + fmtCoord(last[0]) + ' ' + fmtCoord(last[1]));
      return segs.join(' ');
    }

    function computeLayout() {
      var filtered = filterItems(PROJECT.items);
      var sorted = sortItems(filtered.items);
      var rollupCache = new Map();
      var colorField = state.colorByField;
      var colorMap = null;
      if (colorField) {
        var fi = ALL_FIELDS.find(function (f) { return f.name === colorField; });
        colorMap = buildFieldMapping(colorField, fi ? fi.values : []);
      }
      var iconFieldMap = PROJECT.settings.iconFieldMap || {};

      function resolveColor(it, inh) {
        if (colorField && colorMap) {
          var v = getFieldVal(it, colorField);
          if (v && colorMap[v]) return colorMap[v];
          if (it.type === 'group') return it.color || inh;
          return 'slate';
        }
        return it.color || inh;
      }
      function resolveIcon(it) {
        if (it.icon && it.icon.trim()) return it.icon.trim();
        if (colorField && iconFieldMap[colorField]) {
          var v = getFieldVal(it, colorField);
          if (v && iconFieldMap[colorField][v]) return iconFieldMap[colorField][v];
        }
        for (var i = 0; i < state.visibleColumns.length; i++) {
          var col = state.visibleColumns[i];
          if (!iconFieldMap[col]) continue;
          var cv = getFieldVal(it, col);
          if (cv && iconFieldMap[col][cv]) return iconFieldMap[col][cv];
        }
        return undefined;
      }

      var rows = [];
      function walk(list, depth, inhColor) {
        for (var i = 0; i < list.length; i++) {
          var it = list[i];
          var col = resolveColor(it, inhColor);
          var icon = resolveIcon(it);
          var ch = getChildren(it);
          var hasCh = ch.length > 0;
          var isCol = it.type !== 'milestone' && state.collapsed.has(it.id);
          var cs = null, ce = null, cp = null, isSum = false;
          if (it.type === 'group') {
            isSum = true;
            var r = rollupCache.get(it.id) || computeRollup(ch, rollupCache);
            rollupCache.set(it.id, r);
            cs = r.start; ce = r.end; cp = r.pCnt > 0 ? Math.round(r.pSum / r.pCnt) : null;
          } else if (it.type === 'task') {
            if (hasCh) {
              var rt = rollupCache.get(it.id) || computeRollup(ch, rollupCache);
              rollupCache.set(it.id, rt);
              cs = rt.start ? minIso(it.start, rt.start) : it.start;
              ce = rt.end ? maxIso(it.end, rt.end) : it.end;
              cp = rt.pCnt > 0 ? Math.round(rt.pSum / rt.pCnt) : (it.progress || 0);
              isSum = true;
            } else {
              cs = it.start; ce = it.end; cp = it.progress || 0;
            }
          } else {
            cs = it.date; ce = it.date;
          }
          rows.push({ id: it.id, item: it, depth: depth, hasChildren: hasCh, isCollapsed: isCol, color: col, icon: icon, start: cs, end: ce, progress: cp, isSummary: isSum });
          if (hasCh && !isCol) walk(ch, depth + 1, col);
        }
      }
      walk(sorted, 0, 'indigo');

      var boundsSrc = filtered.items.length > 0 ? filtered.items : PROJECT.items;
      var allRollup = computeRollup(boundsSrc, rollupCache);
      var todayStr = todayIso();
      var todayEp = parseIso(todayStr);
      var rawS = allRollup.start ? parseIso(allRollup.start) : todayEp - 7;
      var rawE = allRollup.end ? parseIso(allRollup.end) : todayEp + 28;
      var z = state.zoom;
      var padB = z === 'day' ? 4 : z === 'week' ? 7 : z === 'month' ? 14 : z === 'quarter' ? 28 : z === 'year' ? 60 : 180;
      var padA = z === 'day' ? 10 : z === 'week' ? 21 : z === 'month' ? 35 : z === 'quarter' ? 60 : z === 'year' ? 120 : 365;
      var minSpan = z === 'day' ? 24 : z === 'week' ? 56 : z === 'month' ? 150 : z === 'quarter' ? 270 : z === 'year' ? 730 : 3650;
      var startDay = rawS - padB;
      var endDay = Math.max(rawE + 1 + padA, startDay + minSpan);

      var hasExplicitEnd = false;
      if (filtered.drStart) startDay = parseIso(filtered.drStart);
      if (filtered.drEnd) { endDay = parseIso(filtered.drEnd) + 1; hasExplicitEnd = true; }
      if (endDay <= startDay) endDay = startDay + 30;

      var dayW = DAY_WIDTH[z] || 19;
      if (!hasExplicitEnd) {
        var minDays = Math.ceil(Math.max(800, state.vpW + 200) / dayW);
        endDay = Math.max(endDay, startDay + minDays);
      }
      var totalDays = Math.max(1, endDay - startDay);
      var timelineWidth = Math.max(240, Math.ceil(totalDays * dayW));
      var rowH = state.dense ? 22 : (state.compact ? 34 : 42);
      var barH = state.dense ? 14 : (state.compact ? 19 : 24);
      var subBarH = state.dense ? 11 : (state.compact ? 15 : 19);
      var msSize = state.dense ? 9 : (state.compact ? 12 : 14);
      var headerH = 52, topHdrH = 24;
      var bodyH = Math.max(rowH * 4, rows.length * rowH);
      var ticks = generateTicks(startDay, endDay, z);
      var weekends = [];
      if (state.showWeekends && (z === 'day' || z === 'week')) {
        var wd = startDay;
        while (wd < endDay) {
          if (isWeekend(wd)) {
            var bs = wd;
            while (wd < endDay && isWeekend(wd)) wd++;
            weekends.push({ startDay: bs, x: (bs - startDay) * dayW, w: (wd - bs) * dayW });
          } else wd++;
        }
      }
      var gridLines = ticks.bot.map(function (t) { return { x: (t.startDay - startDay) * dayW, major: !!t.isMajor }; });
      var todayX = state.showToday && todayEp >= startDay && todayEp < endDay ? ((todayEp - startDay) * dayW + dayW * 0.5) : null;
      var spansYears = epochToParts(startDay).year !== epochToParts(Math.max(startDay, endDay - 1)).year;

      var geoms = [];
      geomById = new Map();
      for (var i = 0; i < rows.length; i++) {
        var row = rows[i], y = i * rowH, cy = y + rowH / 2, g;
        if (row.item.type === 'milestone') {
          var md = parseIso(row.item.date);
          var cx = md !== null ? (md - startDay) * dayW + dayW * 0.5 : 0;
          g = { row: row, idx: i, y: y, h: rowH, cy: cy, kind: md !== null ? 'milestone' : 'empty', barX: cx - msSize/2, barY: cy - msSize/2, barW: msSize, barH: msSize, cx: cx, msSize: msSize, progW: 0, label: row.item.name, labelPlace: UI.barLabels === 'none' ? 'none' : 'right', labelX: cx + msSize * 0.85 + 8, sec: state.showAssignees && row.item.assignee ? row.item.assignee : '' };
        } else if (!row.start || !row.end) {
          g = { row: row, idx: i, y: y, h: rowH, cy: cy, kind: 'empty', barX: 0, barY: cy, barW: 0, barH: 0, progW: 0, label: row.item.name, labelPlace: 'none', labelX: 0, sec: '' };
        } else {
          var sd = parseIso(row.start), ed = parseIso(row.end);
          var bx = (sd - startDay) * dayW, bw = Math.max(8, Math.max(1, ed - sd + 1) * dayW);
          if (row.isSummary) {
            var pct = row.progress || 0;
            g = { row: row, idx: i, y: y, h: rowH, cy: cy, kind: 'summary', barX: bx, barY: cy - 4, barW: bw, barH: 8, progW: 0, label: state.showProgress && pct > 0 ? pct + '%' : '', labelPlace: state.showProgress && pct > 0 ? 'right' : 'none', labelX: bx + bw + 8, sec: '' };
          } else {
            var h = row.depth >= 2 ? subBarH : barH;
            var pctT = Math.max(0, Math.min(100, row.progress || 0));
            var pw = state.showProgress ? (bw * pctT) / 100 : 0;
            var iconAllow = row.icon ? 16 : 0;
            var visLeft = Math.max(0, bx), visRight = Math.min(timelineWidth, bx + bw);
            var effW = bx < 0 ? Math.max(0, visRight - visLeft) : bw;
            var fits = h >= 15 && effW >= estTextW(row.item.name, 11.5) + iconAllow + 20;
            var place = UI.barLabels === 'none' ? 'none' : (UI.barLabels === 'inside' ? (fits ? 'inside' : 'none') : (fits ? 'inside' : 'right'));
            g = { row: row, idx: i, y: y, h: rowH, cy: cy, kind: 'task', barX: bx, barY: cy - h/2, barW: bw, barH: h, progW: pw, label: row.item.name, labelPlace: place, labelX: place === 'inside' ? visLeft + 10 + iconAllow : bx + bw + 10, sec: state.showAssignees && row.item.assignee ? row.item.assignee : '' };
          }
        }
        geoms.push(g);
        geomById.set(row.id, g);
      }

      var edges = [];
      if (state.showDependencies) {
        for (var ei = 0; ei < geoms.length; ei++) {
          var tg = geoms[ei], tit = tg.row.item;
          if (tit.type === 'group' || !tit.dependsOn || tit.dependsOn.length === 0) continue;
          for (var di = 0; di < tit.dependsOn.length; di++) {
            var fg = geomById.get(tit.dependsOn[di]);
            if (!fg || fg.row.id === tg.row.id || fg.kind === 'empty' || tg.kind === 'empty') continue;
            var sx = (fg.kind === 'milestone' ? fg.cx + fg.msSize * 0.72 + 1 : fg.barX + fg.barW) + 1;
            var sy = fg.cy;
            var ex = (tg.kind === 'milestone' ? tg.cx - tg.msSize * 0.72 - 1 : tg.barX) - 1;
            var ey = tg.cy;
            var le = ex - 4.5;
            var wps = le >= sx + 12
              ? [[sx, sy], [Math.min(sx + 16, (sx + le) / 2), sy], [Math.min(sx + 16, (sx + le) / 2), ey], [le, ey]]
              : [[sx, sy], [sx + 11, sy], [sx + 11, ey >= sy ? fg.y + fg.h : fg.y], [le - 11, ey >= sy ? fg.y + fg.h : fg.y], [le - 11, ey], [le, ey]];
            edges.push({
              id: fg.row.id + '->' + tg.row.id, fromId: fg.row.id, toId: tg.row.id,
              sx: sx, sy: sy, ex: ex, ey: ey,
              path: roundedPath(wps),
              arrow: 'M ' + fmtCoord(ex - 5.5) + ' ' + fmtCoord(ey - 3.2) + ' L ' + fmtCoord(ex) + ' ' + fmtCoord(ey) + ' L ' + fmtCoord(ex - 5.5) + ' ' + fmtCoord(ey + 3.2) + ' Z'
            });
          }
        }
      }

      return {
        rows: rows, geoms: geoms, edges: edges, filteredItems: filtered.items,
        totalLeaves: filtered.totalLeaves, matchedLeaves: filtered.matchedLeaves,
        startDay: startDay, endDay: endDay, dayW: dayW,
        headerH: headerH, topHdrH: topHdrH, rowH: rowH,
        timelineWidth: timelineWidth, bodyH: bodyH,
        topTicks: ticks.top, botTicks: ticks.bot,
        weekends: weekends, gridLines: gridLines, todayX: todayX,
        spansYears: spansYears, colorMap: colorMap
      };
    }

    // --- Binary search helpers for 2D virtualization ---
    function sliceTicks(arr, minD, maxD) {
      var n = arr.length; if (!n) return [];
      var lo = 0, hi = n;
      while (lo < hi) { var m = (lo + hi) >>> 1; if (arr[m].endDay <= minD) lo = m + 1; else hi = m; }
      var st = lo; hi = n;
      while (lo < hi) { var m2 = (lo + hi) >>> 1; if (arr[m2].startDay < maxD) lo = m2 + 1; else hi = m2; }
      return arr.slice(st, lo);
    }
    function sliceX(arr, getS, getE, minX, maxX) {
      var n = arr.length; if (!n) return [];
      var lo = 0, hi = n;
      while (lo < hi) { var m = (lo + hi) >>> 1; if (getE(arr[m]) < minX) lo = m + 1; else hi = m; }
      var st = lo; hi = n;
      while (lo < hi) { var m2 = (lo + hi) >>> 1; if (getS(arr[m2]) <= maxX) lo = m2 + 1; else hi = m2; }
      return arr.slice(st, lo);
    }

    // --- DOM References ---
    var sidebarEl = document.getElementById('pg-sidebar');
    var sidebarHdrEl = document.getElementById('pg-sidebar-hdr');
    var sidebarScrollEl = document.getElementById('pg-sidebar-scroll');
    var sidebarSpacerEl = document.getElementById('pg-sidebar-spacer');
    var sidebarRowsEl = document.getElementById('pg-sidebar-rows');
    var axisScrollEl = document.getElementById('pg-axis-scroll');
    var axisSpacerEl = document.getElementById('pg-axis-spacer');
    var bodyScrollEl = document.getElementById('pg-body-scroll');
    var bodySpacerEl = document.getElementById('pg-body-spacer');
    var inspectorEl = document.getElementById('pg-inspector');
    var inspKindEl = document.getElementById('pg-insp-kind');
    var inspBodyEl = document.getElementById('pg-insp-body');
    var legendEl = document.getElementById('pg-legend');
    var tooltipEl = document.getElementById('pg-tooltip');
    var activeChipsEl = document.getElementById('pg-active-chips');
    var countLabelEl = document.getElementById('pg-count-label');
    var scrubTrackEl = document.getElementById('pg-scrub-track');
    var scrubThumbEl = document.getElementById('pg-scrub-thumb');
    var scrubTodayEl = document.getElementById('pg-scrub-today');
    var scrubStartEl = document.getElementById('pg-scrub-start');
    var scrubEndEl = document.getElementById('pg-scrub-end');
    var scrubWinEl = document.getElementById('pg-scrub-window');
    var panLeftBtn = document.getElementById('pg-pan-left');
    var panRightBtn = document.getElementById('pg-pan-right');
    var viewSegEl = document.getElementById('pg-view-seg');
    var ganttRowEl = document.getElementById('pg-gantt-row');
    var ovStripEl = document.getElementById('pg-ov-strip');
    var ovStripSideEl = document.getElementById('pg-ov-strip-side');
    var ovStripKpiEl = document.getElementById('pg-ov-strip-kpi');
    var ovStripScrollEl = document.getElementById('pg-ov-strip-scroll');
    var ovStripSpacerEl = document.getElementById('pg-ov-strip-spacer');
    var ovViewEl = document.getElementById('pg-ov-view');
    var ovSideEl = document.getElementById('pg-ov-side');
    var ovSideHdrEl = document.getElementById('pg-ov-side-hdr');
    var ovSideListEl = document.getElementById('pg-ov-side-list');
    var ovPeaksEl = document.getElementById('pg-ov-peaks');
    var ovKpisEl = document.getElementById('pg-ov-kpis');
    var ovYPlotEl = document.getElementById('pg-ov-yplot');
    var ovAxisEl = document.getElementById('pg-ov-axis');
    var ovAxisSpacerEl = document.getElementById('pg-ov-axis-spacer');
    var ovScrollEl = document.getElementById('pg-ov-scroll');
    var ovSpacerEl = document.getElementById('pg-ov-spacer');
    var ovLegendEl = document.getElementById('pg-ov-legend');
    var didPan = false;
    var overlapData = null;

    if (UI.includeOverlap && viewSegEl) {
      viewSegEl.classList.remove('hidden');
    }

    function setHorizontalScroll(nextLeft) {
      if (!layout) return;
      var maxL = Math.max(0, layout.timelineWidth - state.vpW);
      var clamped = Math.max(0, Math.min(maxL, nextLeft));
      bodyScrollEl.scrollLeft = clamped;
      axisScrollEl.scrollLeft = clamped;
      if (ovStripScrollEl) ovStripScrollEl.scrollLeft = clamped;
      if (ovScrollEl) ovScrollEl.scrollLeft = clamped;
      if (ovAxisEl) ovAxisEl.scrollLeft = clamped;
      state.scrollLeft = clamped;
      renderViewport();
      if (UI.includeOverlap && state.viewMode !== 'gantt') renderOverlapVisuals();
    }

    function updateScrubber(sLeft, vpW) {
      if (!layout || !scrubTrackEl) return;
      var t = THEMES[state.theme] || THEMES.light;
      var maxL = Math.max(0, layout.timelineWidth - vpW);
      var canPan = maxL > 8;
      var thumbPct = Math.min(100, Math.max(4, (vpW / layout.timelineWidth) * 100));
      var leftPct = maxL > 0 ? (sLeft / maxL) * (100 - thumbPct) : 0;
      scrubThumbEl.style.width = thumbPct + '%';
      scrubThumbEl.style.left = leftPct + '%';
      scrubTrackEl.setAttribute('aria-valuemin', '0');
      scrubTrackEl.setAttribute('aria-valuemax', String(Math.round(maxL)));
      scrubTrackEl.setAttribute('aria-valuenow', String(Math.round(sLeft)));
      panLeftBtn.disabled = !canPan || sLeft <= 1;
      panRightBtn.disabled = !canPan || sLeft >= maxL - 1;
      if (layout.todayX !== null) {
        scrubTodayEl.style.display = 'block';
        scrubTodayEl.style.left = Math.max(0, Math.min(100, (layout.todayX / layout.timelineWidth) * 100)) + '%';
        scrubTodayEl.style.background = t.todayLine;
      } else {
        scrubTodayEl.style.display = 'none';
      }
      var visS = Math.floor(layout.startDay + sLeft / layout.dayW);
      var visE = Math.min(layout.endDay - 1, Math.max(visS, Math.floor(layout.startDay + (sLeft + vpW) / layout.dayW)));
      scrubStartEl.textContent = formatShortDate(epochToIso(layout.startDay), layout.spansYears);
      scrubEndEl.textContent = formatShortDate(epochToIso(Math.max(layout.startDay, layout.endDay - 1)), layout.spansYears);
      scrubWinEl.textContent = formatShortDate(epochToIso(visS), layout.spansYears) + ' – ' + formatShortDate(epochToIso(visE), layout.spansYears);
    }

    function renderSidebarHeader() {
      var colCount = state.visibleColumns.length;
      var minW = 240 + colCount * 84 + (colCount > 0 ? 58 : 0);
      var effW = Math.max(state.sidebarWidth, Math.min(680, minW));
      sidebarEl.style.width = effW + 'px';
      sidebarHdrEl.style.height = layout.headerH + 'px';
      function sortArrow(col) {
        if (!state.sort || state.sort.column !== col) return '';
        return state.sort.direction === 'asc' ? ' ↑' : ' ↓';
      }
      var html = '<div style="flex:1;min-width:0;padding:0 12px 8px;display:flex;align-items:center;justify-content:space-between;gap:6px;">' +
        '<button type="button" class="pg-hdr-btn ' + (state.sort && state.sort.column === '__name__' ? 'active' : '') + '" data-sort="__name__">Workstream / Task' + sortArrow('__name__') + '</button>' +
        (colCount === 0 ? '<button type="button" class="pg-hdr-btn ' + (state.sort && state.sort.column === '__start__' ? 'active' : '') + '" data-sort="__start__">Start' + sortArrow('__start__') + '</button>' : '') +
        '</div>';
      for (var i = 0; i < state.visibleColumns.length; i++) {
        var c = state.visibleColumns[i];
        var isAct = (state.sort && state.sort.column === c) || state.colorByField === c;
        html += '<div style="width:84px;flex-shrink:0;padding:0 6px 8px;border-left:1px solid var(--gridLine);"><button type="button" class="pg-hdr-btn ' + (isAct ? 'active' : '') + '" data-sort="' + esc(c) + '" style="width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(c) + sortArrow(c) + '</button></div>';
      }
      if (colCount > 0) {
        html += '<div style="width:58px;flex-shrink:0;padding:0 8px 8px;border-left:1px solid var(--gridLine);display:flex;justify-content:flex-end;"><button type="button" class="pg-hdr-btn ' + (state.sort && state.sort.column === '__start__' ? 'active' : '') + '" data-sort="__start__">Start' + sortArrow('__start__') + '</button></div>';
      }
      sidebarHdrEl.innerHTML = html;
    }

    function renderViewport() {
      if (!layout) return;
      var t = THEMES[state.theme] || THEMES.light;
      var vpW = bodyScrollEl.clientWidth || state.vpW || 1000;
      var vpH = bodyScrollEl.clientHeight || state.vpH || 700;
      state.vpW = vpW; state.vpH = vpH;

      var sTop = Math.min(state.scrollTop, Math.max(0, layout.bodyH - vpH));
      var sLeft = Math.min(state.scrollLeft, Math.max(0, layout.timelineWidth - vpW));
      var startRow = Math.max(0, Math.floor(sTop / layout.rowH) - ROW_OVERSCAN);
      var endRow = Math.min(layout.rows.length, Math.ceil((sTop + vpH) / layout.rowH) + ROW_OVERSCAN);

      var offX = Math.max(0, Math.floor(sLeft - X_OVERSCAN));
      var svgW = Math.max(1, Math.min(layout.timelineWidth - offX, Math.ceil(vpW + X_OVERSCAN * 2)));
      var offY = layout.rows.length > 0 ? startRow * layout.rowH : 0;
      var rawH = layout.rows.length > 0 ? Math.max(layout.rowH, (endRow - startRow) * layout.rowH) : Math.min(layout.bodyH, vpH);
      var svgH = Math.max(1, Math.min(layout.bodyH - offY, rawH));

      // --- Render Virtualized Sidebar Rows ---
      sidebarSpacerEl.style.height = layout.bodyH + 'px';
      if (layout.rows.length === 0) {
        sidebarRowsEl.style.transform = '';
        sidebarRowsEl.innerHTML = '<div style="padding:32px 16px;text-align:center;color:var(--textMuted);">No items match the current filters.</div>';
      } else {
        sidebarRowsEl.style.transform = 'translateY(' + offY + 'px)';
        var sHtml = '';
        for (var i = startRow; i < endRow; i++) {
          var row = layout.rows[i];
          var sw = getSwatch(row.color, state.theme);
          var isSel = state.selectedId === row.id;
          var isHov = state.hoveredId === row.id;
          var isGrp = row.item.type === 'group';
          var isMs = row.item.type === 'milestone';
          var bg = isSel ? t.rowSelectedBg : isHov ? t.rowHoverBg : isGrp ? t.rowAltBg : 'transparent';
          var dateText = isMs ? formatShortDate(row.item.date, layout.spansYears) : (row.start ? formatShortDate(row.start, layout.spansYears) : '—');
          var indent = 10 + row.depth * 16;

          sHtml += '<div class="pg-row" data-id="' + esc(row.id) + '" style="height:' + layout.rowH + 'px;background:' + bg + ';">';
          sHtml += '<div class="pg-row-name-cell" style="padding-left:' + indent + 'px;">';
          for (var d = 0; d < row.depth; d++) {
            sHtml += '<span style="position:absolute;top:0;bottom:0;width:1px;left:' + (17 + d * 16) + 'px;background:var(--gridLine);pointer-events:none;"></span>';
          }
          sHtml += '<button type="button" class="pg-collapse-btn ' + (row.hasChildren || isGrp ? '' : 'empty') + '" data-toggle="' + esc(row.id) + '" aria-label="' + (row.isCollapsed ? 'Expand' : 'Collapse') + '">' + (row.isCollapsed ? '▸' : '▾') + '</button>';
          if (row.icon) {
            if (isGrp) sHtml += '<span style="margin-right:7px;width:20px;height:20px;border-radius:5px;background:' + sw.softBg + ';display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;">' + renderIconHtml(row.icon, 12, sw.bar) + '</span>';
            else sHtml += '<span style="margin-right:6px;display:inline-flex;align-items:center;justify-content:center;width:14px;flex-shrink:0;">' + renderIconHtml(row.icon, 12, sw.bar) + '</span>';
          } else {
            var dotStyle = isMs ? 'width:7px;height:7px;border-radius:1.5px;transform:rotate(45deg);' : isGrp ? 'width:7px;height:7px;border-radius:99px;' : 'width:7px;height:7px;border-radius:2px;';
            sHtml += '<span style="margin-right:7px;width:12px;display:inline-flex;justify-content:center;flex-shrink:0;"><span style="display:block;background:' + sw.bar + ';' + dotStyle + '"></span></span>';
          }
          var textStyle = isGrp ? 'font-size:12.5px;font-weight:650;color:var(--textPrimary);' : row.depth >= 2 ? 'font-size:12px;color:var(--textSecondary);' : 'font-size:12px;font-weight:500;color:var(--textPrimary);';
          sHtml += '<span class="pg-row-text" style="' + textStyle + '" title="' + esc(row.item.name) + '">' + esc(row.item.name) + '</span>';
          if (state.visibleColumns.length === 0) {
            sHtml += '<span class="pg-num" style="margin-left:8px;font-size:10.5px;color:var(--textMuted);flex-shrink:0;">' + esc(dateText) + '</span>';
          }
          sHtml += '</div>';

          for (var c = 0; c < state.visibleColumns.length; c++) {
            var colName = state.visibleColumns[c];
            var cv = getFieldVal(row.item, colName);
            var isDriver = state.colorByField === colName && !isGrp;
            var valIcon = cv && PROJECT.settings.iconFieldMap && PROJECT.settings.iconFieldMap[colName] ? PROJECT.settings.iconFieldMap[colName][cv] : null;
            sHtml += '<div class="pg-meta-cell" title="' + esc(cv || '') + '">';
            if (cv) {
              if (isDriver) sHtml += '<span class="pg-meta-pill" style="background:' + sw.softBg + ';color:' + sw.softText + ';">' + (valIcon ? renderIconHtml(valIcon, 10, sw.softText) : '') + esc(cv) + '</span>';
              else sHtml += '<span style="display:inline-flex;align-items:center;gap:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + (valIcon ? renderIconHtml(valIcon, 10, t.textSecondary) : '') + esc(cv) + '</span>';
            } else {
              sHtml += '<span style="opacity:0.25;">—</span>';
            }
            sHtml += '</div>';
          }
          if (state.visibleColumns.length > 0) {
            sHtml += '<div class="pg-date-cell">' + esc(dateText) + '</div>';
          }
          sHtml += '</div>';
        }
        sidebarRowsEl.innerHTML = sHtml;
      }

      // --- Render Virtualized Time Axis Header SVG ---
      axisSpacerEl.style.width = layout.timelineWidth + 'px';
      axisSpacerEl.style.height = layout.headerH + 'px';
      var visMinD = layout.startDay + offX / layout.dayW;
      var visMaxD = layout.startDay + (offX + svgW) / layout.dayW;
      var vTop = sliceTicks(layout.topTicks, visMinD, visMaxD);
      var vBot = sliceTicks(layout.botTicks, visMinD, visMaxD);
      var ax = ['<svg width="'+svgW+'" height="'+layout.headerH+'" viewBox="'+offX+' 0 '+svgW+' '+layout.headerH+'" style="position:absolute;left:'+offX+'px;top:0;display:block;">'];
      for (var ti = 0; ti < vTop.length; ti++) {
        var tk = vTop[ti], tx = (tk.startDay - layout.startDay) * layout.dayW, tw = (tk.endDay - tk.startDay) * layout.dayW;
        if (tk.startDay > layout.startDay) ax.push('<line x1="'+tx+'" y1="0" x2="'+tx+'" y2="'+layout.topHdrH+'" stroke="'+t.divider+'" stroke-width="1"/>');
        if (tw >= 38) ax.push('<text x="'+(tx+10)+'" y="17" fill="'+t.textSecondary+'" font-size="11.5" font-weight="600" class="pg-num">'+esc(tk.label)+'</text>');
      }
      ax.push('<line x1="'+offX+'" y1="'+layout.topHdrH+'" x2="'+(offX+svgW)+'" y2="'+layout.topHdrH+'" stroke="'+t.gridLine+'" stroke-width="1"/>');
      for (var bi = 0; bi < vBot.length; bi++) {
        var bt = vBot[bi], bx = (bt.startDay - layout.startDay) * layout.dayW, bw = (bt.endDay - bt.startDay) * layout.dayW, bcx = bx + bw/2;
        if (bt.startDay > layout.startDay) ax.push('<line x1="'+bx+'" y1="'+layout.topHdrH+'" x2="'+bx+'" y2="'+layout.headerH+'" stroke="'+t.gridLine+'" stroke-width="1"/>');
        if (bw >= 16) {
          if (bt.subLabel) {
            ax.push('<text x="'+bcx+'" y="'+(layout.topHdrH+12)+'" text-anchor="middle" fill="'+t.textMuted+'" font-size="9.5" font-weight="500">'+esc(bt.subLabel)+'</text>');
            ax.push('<text x="'+bcx+'" y="'+(layout.topHdrH+24)+'" text-anchor="middle" fill="'+t.textSecondary+'" font-size="10.5" font-weight="600" class="pg-num">'+esc(bt.label)+'</text>');
          } else {
            ax.push('<text x="'+bcx+'" y="'+(layout.topHdrH+19)+'" text-anchor="middle" fill="'+t.textMuted+'" font-size="10.5" font-weight="500" class="pg-num">'+esc(bt.label)+'</text>');
          }
        }
      }
      if (layout.todayX !== null && layout.todayX >= offX - 30 && layout.todayX <= offX + svgW + 30) {
        ax.push('<rect x="'+(layout.todayX-22)+'" y="'+(layout.headerH-17)+'" width="44" height="15" rx="7.5" fill="'+t.todayBadgeBg+'"/>');
        ax.push('<text x="'+layout.todayX+'" y="'+(layout.headerH-6.5)+'" text-anchor="middle" fill="'+t.todayBadgeText+'" font-size="9" font-weight="700">TODAY</text>');
      }
      ax.push('</svg>');
      axisSpacerEl.innerHTML = ax.join('');

      // --- Render 2D Virtualized Timeline Body SVG ---
      bodySpacerEl.style.width = layout.timelineWidth + 'px';
      bodySpacerEl.style.height = layout.bodyH + 'px';
      var sharp = !!UI.sharpCorners;
      var bSvg = ['<svg width="'+svgW+'" height="'+svgH+'" viewBox="'+offX+' '+offY+' '+svgW+' '+svgH+'" style="position:absolute;left:'+offX+'px;top:'+offY+'px;display:block;">'];

      // Clip paths only for visible tasks with progress
      bSvg.push('<defs>');
      for (var ci = startRow; ci < endRow; ci++) {
        var cg = layout.geoms[ci];
        if (cg.kind === 'task' && cg.progW > 0) {
          var crx = sharp ? 0 : (cg.row.depth >= 2 ? 5 : 6);
          bSvg.push('<clipPath id="vbar-'+ci+'"><rect x="'+cg.barX+'" y="'+cg.barY+'" width="'+cg.barW+'" height="'+cg.barH+'" rx="'+crx+'" ry="'+crx+'"/></clipPath>');
        }
      }
      bSvg.push('</defs>');

      // Row backgrounds
      for (var ri = startRow; ri < endRow; ri++) {
        var rg = layout.geoms[ri];
        var rFill = state.selectedId === rg.row.id ? t.rowSelectedBg : state.hoveredId === rg.row.id ? t.rowHoverBg : rg.row.item.type === 'group' ? t.rowAltBg : 'transparent';
        bSvg.push('<g data-id="'+esc(rg.row.id)+'" style="cursor:pointer;"><rect x="'+offX+'" y="'+rg.y+'" width="'+svgW+'" height="'+rg.h+'" fill="'+rFill+'"/><line x1="'+offX+'" y1="'+(rg.y+rg.h)+'" x2="'+(offX+svgW)+'" y2="'+(rg.y+rg.h)+'" stroke="'+t.gridLine+'" stroke-width="1"/></g>');
      }

      // Weekend bands & gridlines
      var vWk = sliceX(layout.weekends, function(b){return b.x;}, function(b){return b.x+b.w;}, offX, offX+svgW);
      for (var wi = 0; wi < vWk.length; wi++) {
        bSvg.push('<rect x="'+vWk[wi].x+'" y="'+offY+'" width="'+vWk[wi].w+'" height="'+svgH+'" fill="'+t.weekendBg+'" opacity="0.78" pointer-events="none"/>');
      }
      var vGl = sliceX(layout.gridLines, function(g){return g.x;}, function(g){return g.x;}, offX, offX+svgW);
      for (var gi = 0; gi < vGl.length; gi++) {
        bSvg.push('<line x1="'+vGl[gi].x+'" y1="'+offY+'" x2="'+vGl[gi].x+'" y2="'+(offY+svgH)+'" stroke="'+(vGl[gi].major ? t.gridMajorLine : t.gridLine)+'" stroke-width="1" pointer-events="none"/>');
      }

      // Spatially culled dependency edges
      if (layout.edges.length > 0) {
        var eMinX = offX - 48, eMaxX = offX + svgW + 48, eMinY = offY - 48, eMaxY = offY + svgH + 48;
        bSvg.push('<g pointer-events="none">');
        for (var ei = 0; ei < layout.edges.length; ei++) {
          var ed = layout.edges[ei];
          if (Math.max(ed.sy, ed.ey) < eMinY || Math.min(ed.sy, ed.ey) > eMaxY) continue;
          if (Math.max(ed.sx, ed.ex) < eMinX || Math.min(ed.sx, ed.ex) > eMaxX) continue;
          var act = state.selectedId === ed.fromId || state.selectedId === ed.toId || state.hoveredId === ed.fromId || state.hoveredId === ed.toId;
          var estroke = act ? t.dependencyLineActive : t.dependencyLine;
          bSvg.push('<path d="'+ed.path+'" fill="none" stroke="'+estroke+'" stroke-width="'+(act ? 1.85 : 1.35)+'" stroke-linecap="round" stroke-linejoin="round" opacity="'+(act ? 1 : 0.85)+'"/>');
          bSvg.push('<path d="'+ed.arrow+'" fill="'+estroke+'" opacity="'+(act ? 1 : 0.92)+'"/>');
        }
        bSvg.push('</g>');
      }

      // Bars, Summaries & Milestones
      for (var bi2 = startRow; bi2 < endRow; bi2++) {
        var g = layout.geoms[bi2];
        if (g.kind === 'empty') continue;
        var iL = g.kind === 'milestone' ? g.cx - g.msSize : g.barX;
        var iR = g.kind === 'milestone' ? g.cx + 280 : g.barX + g.barW + 280;
        if (iR < offX || iL > offX + svgW) continue;
        var sw2 = getSwatch(g.row.color, state.theme);
        var sel = state.selectedId === g.row.id;

        if (g.kind === 'summary') {
          var bx2 = g.barX, by2 = g.barY, bw2 = g.barW, bh2 = g.barH;
          bSvg.push('<g data-id="'+esc(g.row.id)+'" style="cursor:pointer;">');
          bSvg.push('<path d="M '+bx2+' '+(by2+3)+' Q '+bx2+' '+by2+' '+(bx2+3)+' '+by2+' H '+(bx2+bw2-3)+' Q '+(bx2+bw2)+' '+by2+' '+(bx2+bw2)+' '+(by2+3)+' V '+(by2+bh2+5)+' L '+(bx2+bw2-5)+' '+(by2+bh2)+' H '+(bx2+5)+' L '+bx2+' '+(by2+bh2+5)+' Z" fill="'+sw2.summaryFill+'" opacity="0.28"/>');
          bSvg.push('<rect x="'+bx2+'" y="'+by2+'" width="'+bw2+'" height="'+bh2+'" rx="'+(sharp?0:3)+'" fill="'+sw2.summaryFill+'" opacity="0.88"/>');
          if (g.labelPlace === 'right' && g.label) {
            bSvg.push('<text x="'+g.labelX+'" y="'+(g.cy+3.5)+'" fill="'+t.textMuted+'" font-size="10.5" font-weight="600" class="pg-num" pointer-events="none">'+esc(g.label)+'</text>');
          }
          bSvg.push('</g>');
        } else if (g.kind === 'task') {
          var rx2 = sharp ? 0 : (g.row.depth >= 2 ? 5 : 6);
          bSvg.push('<g data-id="'+esc(g.row.id)+'" style="cursor:pointer;">');
          if (sel) bSvg.push('<rect x="'+(g.barX-2.5)+'" y="'+(g.barY-2.5)+'" width="'+(g.barW+5)+'" height="'+(g.barH+5)+'" rx="'+(rx2+2)+'" fill="none" stroke="'+t.dependencyLineActive+'" stroke-width="1.75"/>');
          bSvg.push('<rect x="'+g.barX+'" y="'+g.barY+'" width="'+g.barW+'" height="'+g.barH+'" rx="'+rx2+'" ry="'+rx2+'" fill="'+sw2.bar+'" opacity="'+(g.row.depth>=2?0.86:0.96)+'"/>');
          if (g.progW > 0) bSvg.push('<rect x="'+g.barX+'" y="'+g.barY+'" width="'+g.progW+'" height="'+g.barH+'" fill="'+sw2.progress+'" clip-path="url(#vbar-'+bi2+')"/>');
          bSvg.push('<rect x="'+(g.barX+0.5)+'" y="'+(g.barY+0.5)+'" width="'+Math.max(0,g.barW-1)+'" height="'+Math.max(0,g.barH-1)+'" rx="'+rx2+'" ry="'+rx2+'" fill="none" stroke="'+sw2.border+'" stroke-opacity="0.35" stroke-width="1"/>');
          if (g.labelPlace === 'inside') {
            if (g.row.icon) bSvg.push(renderIconSvg(g.row.icon, Math.max(0, g.barX) + 8, g.cy - 6, 12, sw2.textOnBar));
            bSvg.push('<text x="'+g.labelX+'" y="'+(g.cy+4)+'" fill="'+sw2.textOnBar+'" font-size="11.5" font-weight="550" pointer-events="none">'+esc(g.label)+'</text>');
            if (g.sec) bSvg.push('<text x="'+(g.barX+g.barW+10)+'" y="'+(g.cy+3.5)+'" fill="'+t.textMuted+'" font-size="11" pointer-events="none">'+esc(g.sec)+'</text>');
          } else if (g.labelPlace === 'right') {
            var lbl = g.sec ? (g.label + ' · ' + g.sec) : g.label;
            bSvg.push('<text x="'+g.labelX+'" y="'+(g.cy+4)+'" fill="'+t.textPrimary+'" font-size="11.5" font-weight="500" pointer-events="none">'+esc(lbl)+'</text>');
          }
          bSvg.push('</g>');
        } else if (g.kind === 'milestone') {
          var s = g.msSize;
          bSvg.push('<g data-id="'+esc(g.row.id)+'" style="cursor:pointer;">');
          if (sel) bSvg.push('<rect x="'+(g.cx-(s+6)/2)+'" y="'+(g.cy-(s+6)/2)+'" width="'+(s+6)+'" height="'+(s+6)+'" rx="'+(sharp?0:3)+'" fill="none" stroke="'+t.dependencyLineActive+'" stroke-width="1.75" transform="rotate(45 '+g.cx+' '+g.cy+')"/>');
          bSvg.push('<rect x="'+(g.cx-s/2)+'" y="'+(g.cy-s/2)+'" width="'+s+'" height="'+s+'" rx="'+(sharp?0:2.5)+'" fill="'+sw2.bar+'" stroke="'+t.milestoneHalo+'" stroke-width="2" transform="rotate(45 '+g.cx+' '+g.cy+')"/>');
          if (g.labelPlace === 'right') {
            var mlbl = g.sec ? (g.label + ' · ' + g.sec) : g.label;
            bSvg.push('<text x="'+g.labelX+'" y="'+(g.cy+4)+'" fill="'+t.textPrimary+'" font-size="11.5" font-weight="600" pointer-events="none">'+esc(mlbl)+'</text>');
          }
          bSvg.push('</g>');
        }
      }

      if (layout.todayX !== null && layout.todayX >= offX - 10 && layout.todayX <= offX + svgW + 10) {
        bSvg.push('<line x1="'+layout.todayX+'" y1="'+offY+'" x2="'+layout.todayX+'" y2="'+(offY+svgH)+'" stroke="'+t.todayLine+'" stroke-width="1.5" stroke-dasharray="4 3" pointer-events="none"/>');
      }
      bSvg.push('</svg>');
      bodySpacerEl.innerHTML = bSvg.join('');
      updateScrubber(sLeft, vpW);
    }

    function renderLegend() {
      if (!UI.includeLegend || !PROJECT.settings.showLegend) {
        legendEl.classList.add('hidden');
        return;
      }
      var seen = new Set(), items = [];
      var cf = state.colorByField;
      if (cf && layout.colorMap) {
        for (var i = 0; i < layout.rows.length; i++) {
          var it = layout.rows[i].item;
          if (it.type === 'group') continue;
          var v = getFieldVal(it, cf);
          if (!v || seen.has(v)) continue;
          seen.add(v);
          var sw = getSwatch(layout.colorMap[v] || 'slate', state.theme);
          items.push('<span class="pg-legend-item"><span style="width:9px;height:9px;border-radius:2.5px;background:'+sw.bar+';display:inline-block;"></span><span>'+esc(v)+'</span></span>');
          if (items.length >= 16) break;
        }
      } else {
        for (var j = 0; j < layout.rows.length; j++) {
          var rc = layout.rows[j].color;
          if (seen.has(rc)) continue;
          seen.add(rc);
          var sw2 = getSwatch(rc, state.theme);
          items.push('<span class="pg-legend-item"><span style="width:9px;height:9px;border-radius:2.5px;background:'+sw2.bar+';display:inline-block;"></span><span>'+esc(sw2.label)+'</span></span>');
          if (items.length >= 16) break;
        }
      }
      if (items.length === 0) { legendEl.classList.add('hidden'); return; }
      legendEl.classList.remove('hidden');
      legendEl.innerHTML = (cf ? '<strong style="color:var(--textMuted);">' + esc(cf) + ':</strong>' : '') + items.join('') +
        '<span class="pg-legend-item" style="color:var(--textMuted);"><span style="width:7px;height:7px;background:var(--textMuted);transform:rotate(45deg);display:inline-block;"></span><span>Milestone</span></span>';
    }

    function renderInspector() {
      if (!state.selectedId) {
        inspectorEl.classList.add('hidden');
        return;
      }
      var it = itemById.get(state.selectedId);
      if (!it) { inspectorEl.classList.add('hidden'); return; }
      inspectorEl.classList.remove('hidden');
      inspKindEl.textContent = it.type === 'group' ? 'Phase Details' : it.type === 'milestone' ? 'Milestone Details' : 'Task Details';
      var geom = geomById.get(it.id);
      var h = '<div><div class="pg-insp-label">Title</div><div class="pg-insp-box" style="font-weight:600;">' + esc(it.name) + '</div></div>';

      if (it.type === 'milestone') {
        h += '<div><div class="pg-insp-label">Target Date</div><div class="pg-insp-box pg-num">' + esc(it.date) + '</div></div>';
      } else if (it.type === 'task') {
        var dur = (parseIso(it.end) - parseIso(it.start)) + 1;
        h += '<div><div class="pg-insp-label">Schedule</div><div class="pg-insp-box pg-num">' + esc(it.start) + ' → ' + esc(it.end) + ' <span style="opacity:0.65;">(' + Math.max(1, dur) + 'd)</span></div></div>';
        var pct = Math.round((geom && geom.row.progress !== null ? geom.row.progress : it.progress) || 0);
        h += '<div><div class="pg-insp-label">Progress</div><div class="pg-insp-box"><div style="display:flex;justify-content:space-between;margin-bottom:5px;" class="pg-num"><span>Completion</span><strong>' + pct + '%</strong></div><div style="height:6px;border-radius:99px;background:var(--gridLine);overflow:hidden;"><div style="height:100%;width:' + pct + '%;background:var(--accent);"></div></div></div></div>';
      } else if (geom && geom.row.start && geom.row.end) {
        var gdur = (parseIso(geom.row.end) - parseIso(geom.row.start)) + 1;
        h += '<div><div class="pg-insp-label">Rolled-Up Span</div><div class="pg-insp-box pg-num">' + esc(geom.row.start) + ' → ' + esc(geom.row.end) + ' <span style="opacity:0.65;">(' + Math.max(1, gdur) + 'd)</span></div></div>';
      }

      if (it.type !== 'group' && it.assignee) {
        h += '<div><div class="pg-insp-label">Assignee / Owner</div><div class="pg-insp-box">' + esc(it.assignee) + '</div></div>';
      }

      if (it.meta && Object.keys(it.meta).length > 0) {
        h += '<div><div class="pg-insp-label">Metadata</div><div class="pg-insp-box" style="display:flex;flex-direction:column;gap:5px;">';
        var ents = Object.entries(it.meta);
        for (var m = 0; m < ents.length; m++) {
          h += '<div style="display:flex;justify-content:space-between;gap:8px;"><span style="color:var(--textMuted);">' + esc(ents[m][0]) + '</span><span style="font-weight:500;text-align:right;">' + esc(ents[m][1]) + '</span></div>';
        }
        h += '</div></div>';
      }

      if (it.type !== 'group' && it.dependsOn && it.dependsOn.length > 0) {
        h += '<div><div class="pg-insp-label">Depends On (Predecessors)</div><div style="display:flex;flex-wrap:wrap;gap:5px;">';
        for (var p = 0; p < it.dependsOn.length; p++) {
          var pred = itemById.get(it.dependsOn[p]);
          h += '<button type="button" class="pg-dep-link" data-jump="' + esc(it.dependsOn[p]) + '">← ' + esc(pred ? pred.name : it.dependsOn[p]) + '</button>';
        }
        h += '</div></div>';
      }
      var blocked = dependentsOf.get(it.id);
      if (blocked && blocked.length > 0) {
        h += '<div><div class="pg-insp-label">Blocks (Dependents)</div><div style="display:flex;flex-wrap:wrap;gap:5px;">';
        for (var b = 0; b < blocked.length; b++) {
          var depIt = itemById.get(blocked[b]);
          h += '<button type="button" class="pg-dep-link" data-jump="' + esc(blocked[b]) + '">→ ' + esc(depIt ? depIt.name : blocked[b]) + '</button>';
        }
        h += '</div></div>';
      }
      if (it.type !== 'group' && it.notes) {
        h += '<div><div class="pg-insp-label">Notes</div><div class="pg-insp-box" style="white-space:pre-wrap;">' + esc(it.notes) + '</div></div>';
      }
      inspBodyEl.innerHTML = h;
    }

    function renderToolbarMeta() {
      var chips = [];
      if (state.dateRange.start || state.dateRange.end) {
        var rLbl = (state.dateRange.start || '…') + ' → ' + (state.dateRange.end || '…');
        chips.push('<span class="pg-chip">' + esc(rLbl) + '<button type="button" data-clear-range="1" aria-label="Clear date range">×</button></span>');
      }
      for (var k in state.fieldFilters) {
        var vs = state.fieldFilters[k];
        if (vs && vs.length > 0) {
          chips.push('<span class="pg-chip">' + esc(k) + ': ' + esc(vs.join(', ')) + '<button type="button" data-clear-field="' + esc(k) + '">×</button></span>');
        }
      }
      if (state.sort) {
        var sl = state.sort.column === '__name__' ? 'Name' : state.sort.column === '__start__' ? 'Start' : state.sort.column;
        chips.push('<span class="pg-chip">Sort: ' + esc(sl) + (state.sort.direction === 'asc' ? ' ↑' : ' ↓') + '<button type="button" data-clear-sort="1">×</button></span>');
      }
      activeChipsEl.innerHTML = chips.join('');
      var filtered = layout.matchedLeaves !== layout.totalLeaves || state.query.trim() || chips.length > 0;
      countLabelEl.textContent = filtered ? ('Showing ' + layout.matchedLeaves.toLocaleString() + ' of ' + layout.totalLeaves.toLocaleString()) : (layout.totalLeaves.toLocaleString() + ' items');

      var zBtns = document.querySelectorAll('#pg-zoom-seg button');
      for (var i = 0; i < zBtns.length; i++) {
        zBtns[i].classList.toggle('active', zBtns[i].getAttribute('data-zoom') === state.zoom);
      }
      document.getElementById('pg-range-btn').classList.toggle('active', !!(state.dateRange.start || state.dateRange.end));
      document.getElementById('pg-cols-btn').classList.toggle('active', state.visibleColumns.length > 0);
      document.getElementById('pg-filter-btn').classList.toggle('active', Object.keys(state.fieldFilters).length > 0);
      document.getElementById('pg-theme-btn').textContent = state.theme === 'dark' ? 'Light' : 'Dark';
    }

    function renderPopovers() {
      var colsPop = document.getElementById('pg-cols-pop');
      if (ALL_FIELDS.length === 0) {
        colsPop.innerHTML = '<div class="pg-pop-title">Metadata Columns</div><div style="opacity:0.6;font-size:11px;">No metadata columns in this chart.</div>';
      } else {
        var ch = '<div class="pg-pop-title">Metadata Columns</div><div style="max-height:200px;overflow-y:auto;">';
        for (var i = 0; i < ALL_FIELDS.length; i++) {
          var f = ALL_FIELDS[i], chk = state.visibleColumns.indexOf(f.name) !== -1;
          ch += '<label class="pg-check-row"><span>' + esc(f.name) + ' <span style="opacity:0.5;">(' + f.values.length + ')</span></span><input type="checkbox" data-col-toggle="' + esc(f.name) + '" ' + (chk ? 'checked' : '') + ' /></label>';
        }
        colsPop.innerHTML = ch + '</div>';
      }

      var fPop = document.getElementById('pg-filter-pop');
      if (ALL_FIELDS.length === 0) {
        fPop.innerHTML = '<div class="pg-pop-title">Filter</div><div style="opacity:0.6;font-size:11px;">No metadata fields available.</div>';
      } else {
        var activeF = ALL_FIELDS.find(function (f) { return f.name === state.filterTab; }) || ALL_FIELDS[0];
        var fh = '<div style="display:flex;gap:8px;"><div style="width:110px;border-right:1px solid var(--gridLine);padding-right:6px;max-height:220px;overflow-y:auto;">';
        fh += '<div class="pg-pop-title">Field</div>';
        for (var j = 0; j < ALL_FIELDS.length; j++) {
          var fn = ALL_FIELDS[j].name, ac = (state.fieldFilters[fn] || []).length;
          fh += '<button type="button" data-ftab="' + esc(fn) + '" style="width:100%;text-align:left;padding:4px 6px;border:0;border-radius:6px;cursor:pointer;font:inherit;font-size:11.5px;display:flex;justify-content:space-between;background:' + (fn === activeF.name ? 'var(--rowSelectedBg)' : 'transparent') + ';color:' + (fn === activeF.name ? 'var(--accent)' : 'var(--textPrimary)') + ';">' + esc(fn) + (ac ? ' <strong>' + ac + '</strong>' : '') + '</button>';
        }
        fh += '</div><div style="flex:1;min-width:0;max-height:220px;overflow-y:auto;"><div class="pg-pop-title">Values</div>';
        if (activeF.values.length > 25) {
          fh += '<input id="pg-fval-search" class="pg-input" type="search" value="' + esc(state.filterValQuery) + '" placeholder="Narrow ' + activeF.values.length + ' values…" style="width:100%;margin-bottom:6px;" />';
        }
        var chosen = new Set(state.fieldFilters[activeF.name] || []);
        var fq = state.filterValQuery.trim().toLowerCase();
        var shown = 0;
        for (var vi = 0; vi < activeF.values.length && shown < 100; vi++) {
          var val = activeF.values[vi];
          if (fq && val.toLowerCase().indexOf(fq) === -1) continue;
          shown++;
          fh += '<label class="pg-check-row"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(val) + '</span><input type="checkbox" data-fval="' + esc(val) + '" data-ffield="' + esc(activeF.name) + '" ' + (chosen.has(val) ? 'checked' : '') + ' /></label>';
        }
        fh += '</div></div>';
        fPop.innerHTML = fh;
      }
    }

    // --- Overlap / Concurrency Engine (enabled when UI.includeOverlap is true) ---
    function resolveOvGran() {
      if (state.ovGran !== 'auto') return state.ovGran;
      var z = state.zoom;
      if (z === 'day' || z === 'week') return 'day';
      if (z === 'month') return 'week';
      if (z === 'quarter') return 'month';
      if (z === 'year') return 'quarter';
      return 'year';
    }

    function computeYAxis(maxVal, desired) {
      if (maxVal <= 0) return { maxY: 4, ticks: [0, 1, 2, 3, 4] };
      if (maxVal <= 5) {
        var m = Math.max(2, Math.ceil(maxVal));
        var ts = [];
        for (var i = 0; i <= m; i++) ts.push(i);
        return { maxY: m, ticks: ts };
      }
      var raw = maxVal / Math.max(1, desired || 4);
      var mag = Math.pow(10, Math.floor(Math.log10(raw)));
      var norm = raw / mag;
      var step = norm <= 1 ? mag : norm <= 2 ? 2 * mag : norm <= 2.5 ? 2.5 * mag : norm <= 5 ? 5 * mag : 10 * mag;
      step = Math.max(1, Math.ceil(step));
      var maxY = Math.ceil(maxVal / step) * step;
      var ticks = [];
      for (var v = 0; v <= maxY; v += step) ticks.push(v);
      if (ticks[ticks.length - 1] < maxY) ticks.push(maxY);
      return { maxY: maxY, ticks: ticks };
    }

    function computeOverlap() {
      if (!layout || !UI.includeOverlap || state.viewMode === 'gantt') return null;
      var startDay = layout.startDay, endDay = layout.endDay;
      var gran = resolveOvGran();
      var cf = state.colorByField;
      var cMap = layout.colorMap;
      var events = [];

      function walkEv(list, inhColor, topGrp, inhMeta) {
        for (var i = 0; i < list.length; i++) {
          var it = list[i];
          var col = it.color || inhColor;
          var merged = inhMeta || it.meta ? Object.assign({}, inhMeta || {}, it.meta || {}) : null;
          if (it.type === 'group') {
            walkEv(it.children || [], col, topGrp || it.name, merged);
            continue;
          }
          if (it.type === 'task' && it.children && it.children.length > 0) {
            walkEv(it.children, col, topGrp || it.name, merged);
            continue;
          }
          var sIso = it.type === 'milestone' ? it.date : it.start;
          var eIso = it.type === 'milestone' ? it.date : it.end;
          var sd = parseIso(sIso), edInc = parseIso(eIso);
          if (sd === null || edInc === null) continue;
          var ed = Math.max(sd, edInc) + 1;
          if (ed <= startDay || sd >= endDay) continue;
          var itMeta = merged ? Object.assign({}, it, { meta: merged }) : it;
          var grp = topGrp || 'Ungrouped';
          var cat = grp, evCol = col;
          if (cf) {
            var fv = getFieldVal(itMeta, cf);
            cat = fv || 'Unassigned';
            evCol = (fv && cMap && cMap[fv]) ? cMap[fv] : 'slate';
          }
          events.push({
            id: it.id, item: it, name: it.name, type: it.type,
            startIso: sIso, endIso: eIso, startDay: sd, endDay: ed,
            category: cat, color: evCol
          });
        }
      }
      walkEv(layout.filteredItems || [], 'indigo', null, null);

      // Categories (cap to top 8)
      var rawCats = new Map();
      for (var i = 0; i < events.length; i++) {
        var ev = events[i];
        var ex = rawCats.get(ev.category);
        if (ex) ex.count++;
        else rawCats.set(ev.category, { color: ev.color, count: 1 });
      }
      var catEntries = Array.from(rawCats.entries()).sort(function (a, b) { return b[1].count - a[1].count || a[0].localeCompare(b[0]); });
      var categories = [], catIdxMap = new Map();
      if (catEntries.length <= 8) {
        for (var ci = 0; ci < catEntries.length; ci++) {
          categories.push({ key: catEntries[ci][0], label: catEntries[ci][0], color: catEntries[ci][1].color, count: catEntries[ci][1].count });
          catIdxMap.set(catEntries[ci][0], ci);
        }
      } else {
        for (var ci2 = 0; ci2 < 7; ci2++) {
          categories.push({ key: catEntries[ci2][0], label: catEntries[ci2][0], color: catEntries[ci2][1].color, count: catEntries[ci2][1].count });
          catIdxMap.set(catEntries[ci2][0], ci2);
        }
        var otherCnt = 0;
        for (var ci3 = 7; ci3 < catEntries.length; ci3++) {
          otherCnt += catEntries[ci3][1].count;
          catIdxMap.set(catEntries[ci3][0], 7);
        }
        categories.push({ key: '__other__', label: 'Other', color: 'slate', count: otherCnt });
      }
      var numCats = categories.length;

      // Sweep-line segments
      var deltas = [];
      for (var di = 0; di < events.length; di++) {
        var s = Math.max(startDay, events[di].startDay), e = Math.min(endDay, events[di].endDay);
        if (e > s) { deltas.push([s, 1]); deltas.push([e, -1]); }
      }
      deltas.sort(function (a, b) { return a[0] - b[0]; });
      var segs = [], curD = startDay, run = 0, p = 0;
      while (p < deltas.length) {
        var dd = deltas[p][0];
        if (dd > curD) { segs.push({ startDay: curD, endDay: dd, count: run }); curD = dd; }
        while (p < deltas.length && deltas[p][0] === dd) { run += deltas[p][1]; p++; }
      }
      if (curD < endDay) segs.push({ startDay: curD, endDay: endDay, count: run });

      // Per-category sorted start/end arrays
      var cStarts = [], cEnds = [];
      for (var c = 0; c < numCats; c++) { cStarts.push([]); cEnds.push([]); }
      for (var ei = 0; ei < events.length; ei++) {
        var idx = catIdxMap.get(events[ei].category);
        if (idx !== undefined) { cStarts[idx].push(events[ei].startDay); cEnds[idx].push(events[ei].endDay); }
      }
      for (var c2 = 0; c2 < numCats; c2++) {
        cStarts[c2].sort(function (a, b) { return a - b; });
        cEnds[c2].sort(function (a, b) { return a - b; });
      }

      // Generate bucket ranges
      var ranges = [];
      if (gran === 'day') {
        for (var d = startDay; d < endDay; d++) ranges.push([d, d + 1]);
      } else if (gran === 'week') {
        var wc = startOfWeekMonday(startDay);
        while (wc < endDay) {
          var cs = Math.max(startDay, wc), ce = Math.min(endDay, wc + 7);
          if (ce > cs) ranges.push([cs, ce]);
          wc += 7;
        }
      } else if (gran === 'month') {
        var mc = startDay;
        while (mc < endDay) {
          var mp = epochToParts(mc);
          var mn = Math.min(endDay, Math.floor(Date.UTC(mp.year, mp.month + 1, 1) / MS_DAY));
          if (mn <= mc) mn = mc + 1;
          ranges.push([mc, mn]);
          mc = mn;
        }
      } else if (gran === 'quarter') {
        var qc = startDay;
        while (qc < endDay) {
          var qp = epochToParts(qc);
          var qi = Math.floor(qp.month / 3);
          var qn = Math.min(endDay, Math.floor(Date.UTC(qp.year, (qi + 1) * 3, 1) / MS_DAY));
          if (qn <= qc) qn = qc + 1;
          ranges.push([qc, qn]);
          qc = qn;
        }
      } else {
        var yc = startDay;
        while (yc < endDay) {
          var yp = epochToParts(yc);
          var yn = Math.min(endDay, daysFromCivil(yp.year + 1, 1, 1));
          if (yn <= yc) yn = yc + 1;
          ranges.push([yc, yn]);
          yc = yn;
        }
      }

      var segPtr = 0;
      var aSPtr = new Int32Array(numCats), aEPtr = new Int32Array(numCats);
      var pSPtr = new Int32Array(numCats), pEPtr = new Int32Array(numCats);
      var buckets = [], maxPeakB = 0, maxTotalB = 0;

      for (var bi = 0; bi < ranges.length; bi++) {
        var bS = ranges[bi][0], bE = ranges[bi][1], bLen = Math.max(1, bE - bS);
        while (segPtr < segs.length && segs[segPtr].endDay <= bS) segPtr++;
        var peakC = 0, peakDay = bS, areaSum = 0, k = segPtr;
        while (k < segs.length && segs[k].startDay < bE) {
          var sg = segs[k];
          var oS = sg.startDay > bS ? sg.startDay : bS, oE = sg.endDay < bE ? sg.endDay : bE;
          if (oE > oS) {
            areaSum += sg.count * (oE - oS);
            if (sg.count > peakC) { peakC = sg.count; peakDay = oS; }
          }
          if (sg.endDay <= bE) k++; else break;
        }
        if (k > segPtr) {
          segPtr = k - 1;
          while (segPtr + 1 < segs.length && segs[segPtr].endDay <= bE) segPtr++;
        }

        var actCnt = 0, actBrk = [], pkBrk = [];
        for (var cc = 0; cc < numCats; cc++) {
          var stArr = cStarts[cc], enArr = cEnds[cc], n = stArr.length;
          var si = aSPtr[cc]; while (si < n && stArr[si] < bE) si++; aSPtr[cc] = si;
          var ei2 = aEPtr[cc]; while (ei2 < n && enArr[ei2] <= bS) ei2++; aEPtr[cc] = ei2;
          var ca = si - ei2;
          if (ca > 0) { actCnt += ca; actBrk.push({ category: categories[cc].label, color: categories[cc].color, count: ca }); }
          var psi = pSPtr[cc]; while (psi < n && stArr[psi] <= peakDay) psi++; pSPtr[cc] = psi;
          var pei = pEPtr[cc]; while (pei < n && enArr[pei] <= peakDay) pei++; pEPtr[cc] = pei;
          var cp = psi - pei;
          if (cp > 0) pkBrk.push({ category: categories[cc].label, color: categories[cc].color, count: cp });
        }
        if (peakC > maxPeakB) maxPeakB = peakC;
        if (actCnt > maxTotalB) maxTotalB = actCnt;

        var sIsoB = epochToIso(bS), eIsoB = epochToIso(Math.max(bS, bE - 1));
        var bp = epochToParts(bS);
        var lbl = gran === 'day' ? formatShortDate(sIsoB, true)
          : gran === 'week' ? (formatShortDate(sIsoB, layout.spansYears) + ' – ' + formatShortDate(eIsoB, layout.spansYears))
          : gran === 'month' ? (MONTH_S[bp.month] + ' ' + bp.year)
          : gran === 'quarter' ? ('Q' + (Math.floor(bp.month / 3) + 1) + ' ' + bp.year)
          : String(bp.year);

        buckets.push({
          index: bi, startDay: bS, endDay: bE, label: lbl,
          peakConcurrent: peakC, peakDay: peakDay, avgConcurrent: areaSum / bLen,
          activeCount: actCnt, peakBreakdown: pkBrk, activeBreakdown: actBrk
        });
      }

      var gPeak = 0, gPeakDay = null, totArea = 0, ovDays = 0, fAct = null, lAct = null;
      for (var si2 = 0; si2 < segs.length; si2++) {
        var ln = segs[si2].endDay - segs[si2].startDay;
        if (ln <= 0) continue;
        totArea += segs[si2].count * ln;
        if (segs[si2].count > 0) { if (fAct === null) fAct = segs[si2].startDay; lAct = segs[si2].endDay; }
        if (segs[si2].count >= 2) ovDays += ln;
        if (segs[si2].count > gPeak) { gPeak = segs[si2].count; gPeakDay = segs[si2].startDay; }
      }
      var actSpan = (fAct !== null && lAct !== null) ? Math.max(1, lAct - fAct) : Math.max(1, endDay - startDay);

      return {
        granularity: gran, events: events, categories: categories, buckets: buckets,
        categoryLabel: cf || 'Group / Phase',
        summary: {
          peakConcurrent: gPeak,
          peakDateIso: gPeakDay !== null ? epochToIso(gPeakDay) : null,
          avgDaily: events.length > 0 ? totArea / actSpan : 0,
          overlapDays: ovDays,
          totalEvents: events.length,
          maxPeakBucket: maxPeakB,
          maxTotalBucket: maxTotalB
        }
      };
    }

    function getOvBucketVal(b) { return state.ovMetric === 'peak' ? b.peakConcurrent : b.activeCount; }

    function renderOverlapVisuals() {
      if (!UI.includeOverlap || !overlapData || !layout) return;
      var t = THEMES[state.theme] || THEMES.light;
      var primSw = getSwatch('indigo', state.theme);
      var colCount = state.visibleColumns.length;
      var minW = 240 + colCount * 84 + (colCount > 0 ? 58 : 0);
      var effW = Math.max(state.sidebarWidth, Math.min(680, minW));

      if (state.viewMode === 'split') {
        ovStripSideEl.style.width = effW + 'px';
        ovStripKpiEl.innerHTML = 'Peak <strong>' + overlapData.summary.peakConcurrent + '</strong>' +
          (overlapData.summary.peakDateIso ? ' (' + esc(formatShortDate(overlapData.summary.peakDateIso, false)) + ')' : '') +
          ' · Avg <strong>' + overlapData.summary.avgDaily.toFixed(1) + '/d</strong>';
        var vpW = ovStripScrollEl.clientWidth || state.vpW || 1000;
        var sLeft = Math.min(state.scrollLeft, Math.max(0, layout.timelineWidth - vpW));
        var offX = Math.max(0, Math.floor(sLeft - X_OVERSCAN));
        var svgW = Math.max(1, Math.min(layout.timelineWidth - offX, Math.ceil(vpW + X_OVERSCAN * 2)));
        var minD = layout.startDay + offX / layout.dayW, maxD = layout.startDay + (offX + svgW) / layout.dayW;
        var vB = sliceTicks(overlapData.buckets, minD, maxD);
        var rawMax = state.ovMetric === 'peak' ? overlapData.summary.maxPeakBucket : overlapData.summary.maxTotalBucket;
        var yInfo = computeYAxis(rawMax, 3);
        var H = 132, pTop = 14, pBot = 10, pH = H - pTop - pBot, baseY = pTop + pH;
        function vY(v) { return baseY - (v / Math.max(1, yInfo.maxY)) * pH; }

        ovStripSpacerEl.style.width = layout.timelineWidth + 'px';
        var s = ['<svg width="' + svgW + '" height="' + H + '" viewBox="' + offX + ' 0 ' + svgW + ' ' + H + '" style="position:absolute;left:' + offX + 'px;top:0;display:block;">'];
        for (var ti = 0; ti < yInfo.ticks.length; ti++) {
          var ty = vY(yInfo.ticks[ti]);
          s.push('<line x1="' + offX + '" y1="' + ty.toFixed(1) + '" x2="' + (offX + svgW) + '" y2="' + ty.toFixed(1) + '" stroke="' + (yInfo.ticks[ti] === 0 ? t.divider : t.gridLine) + '" stroke-width="1"' + (yInfo.ticks[ti] ? ' stroke-dasharray="2 3"' : '') + '/>');
        }
        for (var bi = 0; bi < vB.length; bi++) {
          var b = vB[bi], val = getOvBucketVal(b);
          if (val <= 0) continue;
          var rx = (b.startDay - layout.startDay) * layout.dayW;
          var rw = (b.endDay - b.startDay) * layout.dayW;
          var gap = rw >= 12 ? 2.5 : rw >= 5 ? 1 : 0.5;
          var bx = rx + gap / 2, bw = Math.max(1.5, rw - gap);
          var slices = state.ovStack && overlapData.categories.length > 0 ? (state.ovMetric === 'peak' ? b.peakBreakdown : b.activeBreakdown) : null;
          if (slices && slices.length) {
            var acc = 0;
            for (var si = 0; si < slices.length; si++) {
              var yb = vY(acc); acc += slices[si].count; var yt = vY(acc);
              var sw = getSwatch(slices[si].color, state.theme);
              s.push('<rect x="' + bx.toFixed(1) + '" y="' + yt.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(1, yb - yt).toFixed(1) + '" fill="' + sw.bar + '" opacity="0.88"/>');
            }
          } else {
            var yt2 = vY(val);
            s.push('<rect x="' + bx.toFixed(1) + '" y="' + yt2.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(1, baseY - yt2).toFixed(1) + '" rx="' + Math.min(2, bw / 3).toFixed(1) + '" fill="' + primSw.bar + '" opacity="0.86"/>');
          }
          s.push('<rect data-ov-idx="' + b.index + '" x="' + rx.toFixed(1) + '" y="0" width="' + Math.max(2, rw).toFixed(1) + '" height="' + H + '" fill="transparent" style="cursor:pointer;"/>');
        }
        if (layout.todayX !== null && layout.todayX >= offX - 10 && layout.todayX <= offX + svgW + 10) {
          s.push('<line x1="' + layout.todayX + '" y1="0" x2="' + layout.todayX + '" y2="' + baseY + '" stroke="' + t.todayLine + '" stroke-width="1.5" stroke-dasharray="4 3" pointer-events="none"/>');
        }
        s.push('</svg>');
        ovStripSpacerEl.innerHTML = s.join('');
        if (Math.abs(ovStripScrollEl.scrollLeft - sLeft) > 1) ovStripScrollEl.scrollLeft = sLeft;
        return;
      }

      if (state.viewMode === 'overlap') {
        ovSideEl.style.width = effW + 'px';
        var topB = overlapData.buckets.filter(function (b) { return getOvBucketVal(b) > 0; }).sort(function (a, b) {
          var va = getOvBucketVal(a), vb = getOvBucketVal(b);
          return vb !== va ? vb - va : (b.avgConcurrent - a.avgConcurrent || a.startDay - b.startDay);
        }).slice(0, 5);
        var activeIdx = (state.ovPinnedIdx !== null && state.ovPinnedIdx < overlapData.buckets.length) ? state.ovPinnedIdx : (topB[0] ? topB[0].index : null);
        var activeB = activeIdx !== null ? overlapData.buckets[activeIdx] : null;

        // KPI bar
        ovKpisEl.innerHTML =
          '<span class="pg-ov-kpi pg-num"><span style="opacity:0.65;">Peak:</span><strong>' + overlapData.summary.peakConcurrent + '</strong>' +
          (overlapData.summary.peakDateIso ? '<span style="opacity:0.6;font-size:10.5px;">(' + esc(formatShortDate(overlapData.summary.peakDateIso, false)) + ')</span>' : '') + '</span>' +
          '<span class="pg-ov-kpi pg-num"><span style="opacity:0.65;">Avg:</span><strong>' + overlapData.summary.avgDaily.toFixed(1) + '/d</strong></span>' +
          '<span class="pg-ov-kpi pg-num"><span style="opacity:0.65;">Overlap days:</span><strong>' + overlapData.summary.overlapDays + '</strong></span>' +
          '<span class="pg-ov-kpi pg-num"><span style="opacity:0.65;">Events:</span><strong>' + overlapData.summary.totalEvents + '</strong></span>';

        // Left sidebar: overlapping events in active bucket
        if (activeB) {
          var evStart = (state.ovMetric === 'peak' && overlapData.granularity !== 'day') ? activeB.peakDay : activeB.startDay;
          var evEnd = (state.ovMetric === 'peak' && overlapData.granularity !== 'day') ? activeB.peakDay + 1 : activeB.endDay;
          var matchedEvs = overlapData.events.filter(function (ev) { return ev.startDay < evEnd && ev.endDay > evStart; })
            .sort(function (a, b) { return a.startDay - b.startDay || a.name.localeCompare(b.name); });
          ovSideHdrEl.innerHTML =
            '<div style="font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:var(--textMuted);margin-bottom:4px;">Overlapping Events</div>' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
            '<strong style="font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(activeB.label) + '</strong>' +
            '<span class="pg-badge pg-num">' + matchedEvs.length + ' ' + (matchedEvs.length === 1 ? 'event' : 'events') + '</span></div>';
          var eh = '';
          for (var mi = 0; mi < Math.min(150, matchedEvs.length); mi++) {
            var mev = matchedEvs[mi], msw = getSwatch(mev.color, state.theme);
            eh += '<button type="button" class="pg-ov-ev' + (state.selectedId === mev.id ? ' selected' : '') + '" data-ov-ev="' + esc(mev.id) + '">' +
              '<span style="width:8px;height:8px;margin-top:4px;border-radius:' + (mev.type === 'milestone' ? '1px;transform:rotate(45deg)' : '99px') + ';background:' + msw.bar + ';flex-shrink:0;"></span>' +
              '<span style="min-width:0;flex:1;"><div style="font-size:12px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(mev.name) + '</div>' +
              '<div class="pg-num" style="font-size:10.5px;color:var(--textMuted);">' + esc(mev.type === 'milestone' ? mev.startIso : (mev.startIso + ' → ' + mev.endIso)) + ' · ' + esc(mev.category) + '</div></span></button>';
          }
          if (!eh) eh = '<div style="padding:24px 12px;text-align:center;color:var(--textMuted);font-size:11.5px;">No overlapping events in this period.</div>';
          ovSideListEl.innerHTML = eh;
        } else {
          ovSideHdrEl.innerHTML = '<div style="font-size:10.5px;font-weight:700;text-transform:uppercase;color:var(--textMuted);">Overlapping Events</div>';
          ovSideListEl.innerHTML = '<div style="padding:24px 12px;text-align:center;color:var(--textMuted);font-size:11.5px;">No events in current view.</div>';
        }

        // Busiest periods footer
        if (topB.length > 0) {
          var ph = '<div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:var(--textMuted);margin-bottom:4px;">Busiest Periods (' + esc(overlapData.granularity) + ')</div>';
          for (var pi = 0; pi < topB.length; pi++) {
            var tb = topB[pi];
            ph += '<button type="button" class="pg-ov-peak-btn' + (activeB && activeB.index === tb.index ? ' active' : '') + '" data-ov-jump="' + tb.index + '">' +
              '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(tb.label) + '</span>' +
              '<strong class="pg-num">' + getOvBucketVal(tb) + '</strong></button>';
          }
          ovPeaksEl.innerHTML = ph;
          ovPeaksEl.style.display = 'block';
        } else {
          ovPeaksEl.style.display = 'none';
        }

        // Chart plot & Y-axis
        var vpW2 = ovScrollEl.clientWidth || state.vpW || 960;
        var vpH2 = Math.max(220, ovScrollEl.clientHeight || 380);
        var sLeft2 = Math.min(state.scrollLeft, Math.max(0, layout.timelineWidth - vpW2));
        var offX2 = Math.max(0, Math.floor(sLeft2 - X_OVERSCAN));
        var svgW2 = Math.max(1, Math.min(layout.timelineWidth - offX2, Math.ceil(vpW2 + X_OVERSCAN * 2)));
        var minD2 = layout.startDay + offX2 / layout.dayW, maxD2 = layout.startDay + (offX2 + svgW2) / layout.dayW;
        var vB2 = sliceTicks(overlapData.buckets, minD2, maxD2);
        var rawMax2 = state.ovMetric === 'peak' ? overlapData.summary.maxPeakBucket : overlapData.summary.maxTotalBucket;
        var yInfo2 = computeYAxis(rawMax2, 5);
        var pT2 = 22, pB2 = 14, pH2 = Math.max(120, vpH2 - pT2 - pB2), baseY2 = pT2 + pH2;
        function vY2(v) { return baseY2 - (v / Math.max(1, yInfo2.maxY)) * pH2; }

        // Render Y-axis SVG
        var ys = ['<svg width="50" height="' + vpH2 + '" style="display:block;">'];
        for (var yi = 0; yi < yInfo2.ticks.length; yi++) {
          var yv = yInfo2.ticks[yi], yy = vY2(yv);
          ys.push('<line x1="45" y1="' + yy.toFixed(1) + '" x2="50" y2="' + yy.toFixed(1) + '" stroke="' + t.divider + '" stroke-width="1"/>');
          ys.push('<text x="41" y="' + (yy + 3.5).toFixed(1) + '" text-anchor="end" fill="' + t.textMuted + '" font-size="10.5" class="pg-num">' + yv + '</text>');
        }
        ys.push('</svg>');
        ovYPlotEl.innerHTML = ys.join('');

        // Render Axis Header SVG
        ovAxisSpacerEl.style.width = layout.timelineWidth + 'px';
        var vTop = sliceTicks(layout.topTicks, minD2, maxD2), vBot = sliceTicks(layout.botTicks, minD2, maxD2);
        var ax = ['<svg width="' + svgW2 + '" height="52" viewBox="' + offX2 + ' 0 ' + svgW2 + ' 52" style="position:absolute;left:' + offX2 + 'px;top:0;display:block;">'];
        for (var ti2 = 0; ti2 < vTop.length; ti2++) {
          var tk = vTop[ti2], tx = (tk.startDay - layout.startDay) * layout.dayW, tw = (tk.endDay - tk.startDay) * layout.dayW;
          if (tk.startDay > layout.startDay) ax.push('<line x1="' + tx + '" y1="0" x2="' + tx + '" y2="24" stroke="' + t.divider + '" stroke-width="1"/>');
          if (tw >= 36) ax.push('<text x="' + (tx + 10) + '" y="17" fill="' + t.textSecondary + '" font-size="11.5" font-weight="600" class="pg-num">' + esc(tk.label) + '</text>');
        }
        ax.push('<line x1="' + offX2 + '" y1="24" x2="' + (offX2 + svgW2) + '" y2="24" stroke="' + t.gridLine + '" stroke-width="1"/>');
        for (var bi3 = 0; bi3 < vBot.length; bi3++) {
          var bt = vBot[bi3], bx3 = (bt.startDay - layout.startDay) * layout.dayW, bw3 = (bt.endDay - bt.startDay) * layout.dayW;
          if (bt.startDay > layout.startDay) ax.push('<line x1="' + bx3 + '" y1="24" x2="' + bx3 + '" y2="52" stroke="' + (bt.isMajor ? t.gridMajorLine : t.gridLine) + '" stroke-width="1"/>');
          if (bw3 >= 20) ax.push('<text x="' + (bx3 + bw3 / 2) + '" y="42" text-anchor="middle" fill="' + t.textMuted + '" font-size="10.5" font-weight="500" class="pg-num">' + esc(bt.subLabel ? (bt.subLabel + ' ' + bt.label) : bt.label) + '</text>');
        }
        ax.push('</svg>');
        ovAxisSpacerEl.innerHTML = ax.join('');

        // Render Main Plot SVG
        ovSpacerEl.style.width = layout.timelineWidth + 'px';
        ovSpacerEl.style.height = vpH2 + 'px';
        var ps = ['<svg width="' + svgW2 + '" height="' + vpH2 + '" viewBox="' + offX2 + ' 0 ' + svgW2 + ' ' + vpH2 + '" style="position:absolute;left:' + offX2 + 'px;top:0;display:block;">'];
        for (var yi2 = 0; yi2 < yInfo2.ticks.length; yi2++) {
          var yv2 = yInfo2.ticks[yi2], yy2 = vY2(yv2);
          ps.push('<line x1="' + offX2 + '" y1="' + yy2.toFixed(1) + '" x2="' + (offX2 + svgW2) + '" y2="' + yy2.toFixed(1) + '" stroke="' + (yv2 === 0 ? t.divider : t.gridLine) + '" stroke-width="1"' + (yv2 ? ' stroke-dasharray="3 3"' : '') + '/>');
        }
        if (activeB && activeB.endDay > minD2 && activeB.startDay < maxD2) {
          ps.push('<rect x="' + ((activeB.startDay - layout.startDay) * layout.dayW).toFixed(1) + '" y="' + pT2 + '" width="' + Math.max(2, (activeB.endDay - activeB.startDay) * layout.dayW).toFixed(1) + '" height="' + pH2 + '" fill="' + primSw.bar + '" fill-opacity="0.1"/>');
        }
        if (state.ovStyle === 'area' && vB2.length > 0 && !state.ovStack) {
          var apts = [];
          for (var ai = 0; ai < vB2.length; ai++) {
            var ab = vB2[ai], ax1 = (ab.startDay - layout.startDay) * layout.dayW, ax2 = (ab.endDay - layout.startDay) * layout.dayW, ay = vY2(getOvBucketVal(ab));
            apts.push(ax1.toFixed(1) + ',' + ay.toFixed(1), ax2.toFixed(1) + ',' + ay.toFixed(1));
          }
          var fx = ((vB2[0].startDay - layout.startDay) * layout.dayW).toFixed(1);
          var lx = ((vB2[vB2.length - 1].endDay - layout.startDay) * layout.dayW).toFixed(1);
          ps.push('<polygon points="' + fx + ',' + baseY2.toFixed(1) + ' ' + apts.join(' ') + ' ' + lx + ',' + baseY2.toFixed(1) + '" fill="' + primSw.bar + '" fill-opacity="0.2"/>');
          ps.push('<polyline points="' + apts.join(' ') + '" fill="none" stroke="' + primSw.bar + '" stroke-width="2"/>');
        } else {
          for (var bi4 = 0; bi4 < vB2.length; bi4++) {
            var b4 = vB2[bi4], val4 = getOvBucketVal(b4);
            if (val4 <= 0) continue;
            var rx4 = (b4.startDay - layout.startDay) * layout.dayW;
            var rw4 = (b4.endDay - b4.startDay) * layout.dayW;
            var gap4 = rw4 >= 14 ? 3 : rw4 >= 6 ? 1.5 : 0.5;
            var bx4 = rx4 + gap4 / 2, bw4 = Math.max(1.5, rw4 - gap4);
            var slices4 = state.ovStack && overlapData.categories.length > 0 ? (state.ovMetric === 'peak' ? b4.peakBreakdown : b4.activeBreakdown) : null;
            var topY4 = vY2(val4);
            if (slices4 && slices4.length) {
              var acc4 = 0;
              for (var si4 = 0; si4 < slices4.length; si4++) {
                var yb4 = vY2(acc4); acc4 += slices4[si4].count; var yt4 = vY2(acc4);
                var sw4 = getSwatch(slices4[si4].color, state.theme);
                ps.push('<rect x="' + bx4.toFixed(1) + '" y="' + yt4.toFixed(1) + '" width="' + bw4.toFixed(1) + '" height="' + Math.max(1, yb4 - yt4).toFixed(1) + '" fill="' + sw4.bar + '" opacity="0.9"/>');
              }
            } else {
              ps.push('<rect x="' + bx4.toFixed(1) + '" y="' + topY4.toFixed(1) + '" width="' + bw4.toFixed(1) + '" height="' + Math.max(1, baseY2 - topY4).toFixed(1) + '" rx="' + Math.min(3, bw4 / 3).toFixed(1) + '" fill="' + primSw.bar + '" opacity="0.88"/>');
            }
            if (bw4 >= 18) {
              ps.push('<text x="' + (bx4 + bw4 / 2).toFixed(1) + '" y="' + Math.max(12, topY4 - 5).toFixed(1) + '" text-anchor="middle" fill="' + t.textSecondary + '" font-size="10" font-weight="600" class="pg-num">' + val4 + '</text>');
            }
          }
        }
        if (layout.todayX !== null && layout.todayX >= offX2 - 10 && layout.todayX <= offX2 + svgW2 + 10) {
          ps.push('<line x1="' + layout.todayX + '" y1="0" x2="' + layout.todayX + '" y2="' + baseY2 + '" stroke="' + t.todayLine + '" stroke-width="1.5" stroke-dasharray="4 3" pointer-events="none"/>');
        }
        for (var hi = 0; hi < vB2.length; hi++) {
          var hb = vB2[hi];
          ps.push('<rect data-ov-idx="' + hb.index + '" x="' + ((hb.startDay - layout.startDay) * layout.dayW).toFixed(1) + '" y="0" width="' + Math.max(2, (hb.endDay - hb.startDay) * layout.dayW).toFixed(1) + '" height="' + vpH2 + '" fill="transparent" style="cursor:pointer;"/>');
        }
        ps.push('</svg>');
        ovSpacerEl.innerHTML = ps.join('');

        // Category stack legend
        if (state.ovStack && overlapData.categories.length > 0) {
          var lh = '<span style="font-size:10px;font-weight:700;text-transform:uppercase;opacity:0.6;">Stacked by ' + esc(overlapData.categoryLabel) + ':</span>';
          for (var li = 0; li < overlapData.categories.length; li++) {
            var catL = overlapData.categories[li], lsw = getSwatch(catL.color, state.theme);
            lh += '<span class="pg-legend-item pg-num"><span style="width:9px;height:9px;border-radius:2px;background:' + lsw.bar + ';display:inline-block;"></span>' + esc(catL.label) + ' (' + catL.count + ')</span>';
          }
          ovLegendEl.innerHTML = lh;
          ovLegendEl.classList.remove('hidden');
        } else {
          ovLegendEl.classList.add('hidden');
        }

        if (Math.abs(ovScrollEl.scrollLeft - sLeft2) > 1) ovScrollEl.scrollLeft = sLeft2;
        if (Math.abs(ovAxisEl.scrollLeft - sLeft2) > 1) ovAxisEl.scrollLeft = sLeft2;
      }
    }

    function applyViewModeDom() {
      if (!UI.includeOverlap) {
        ganttRowEl.classList.remove('hidden');
        ovStripEl.classList.add('hidden');
        ovViewEl.classList.add('hidden');
        return;
      }
      var vBtns = viewSegEl.querySelectorAll('button[data-view]');
      for (var i = 0; i < vBtns.length; i++) {
        vBtns[i].classList.toggle('active', vBtns[i].getAttribute('data-view') === state.viewMode);
      }
      if (state.viewMode === 'overlap') {
        ganttRowEl.classList.add('hidden');
        ovStripEl.classList.add('hidden');
        ovViewEl.classList.remove('hidden');
      } else if (state.viewMode === 'split') {
        ganttRowEl.classList.remove('hidden');
        ovStripEl.classList.remove('hidden');
        ovViewEl.classList.add('hidden');
      } else {
        ganttRowEl.classList.remove('hidden');
        ovStripEl.classList.add('hidden');
        ovViewEl.classList.add('hidden');
      }
    }

    function fullRender() {
      applyThemeVars();
      applyViewModeDom();
      layout = computeLayout();
      overlapData = computeOverlap();
      renderSidebarHeader();
      renderToolbarMeta();
      renderViewport();
      if (UI.includeOverlap && state.viewMode !== 'gantt') renderOverlapVisuals();
      renderLegend();
      renderInspector();
    }

    function jumpToItem(id) {
      // Expand any collapsed ancestors
      var cur = parentOfId.get(id);
      var changed = false;
      while (cur) {
        if (state.collapsed.has(cur)) { state.collapsed.delete(cur); changed = true; }
        cur = parentOfId.get(cur);
      }
      state.selectedId = id;
      if (changed) fullRender();
      var g = geomById.get(id);
      if (!g) return;
      var targetY = Math.max(0, g.y - state.vpH * 0.35);
      var targetX = Math.max(0, (g.kind === 'milestone' ? g.cx : g.barX) - state.vpW * 0.25);
      bodyScrollEl.scrollTop = targetY;
      sidebarScrollEl.scrollTop = targetY;
      bodyScrollEl.scrollLeft = targetX;
      axisScrollEl.scrollLeft = targetX;
      state.scrollTop = targetY;
      state.scrollLeft = targetX;
      renderViewport();
      renderInspector();
    }

    // --- Populate static dropdowns & checkboxes ---
    if (!UI.includeHeader) document.getElementById('pg-topbar').style.display = 'none';
    var colorSel = document.getElementById('pg-color-by');
    var cOpts = '<option value="">Default (Item / Phase)</option>';
    for (var fi = 0; fi < ALL_FIELDS.length; fi++) {
      cOpts += '<option value="' + esc(ALL_FIELDS[fi].name) + '">' + esc(ALL_FIELDS[fi].name) + '</option>';
    }
    colorSel.innerHTML = cOpts;
    colorSel.value = state.colorByField || '';

    document.getElementById('pg-opt-compact').checked = state.compact;
    document.getElementById('pg-opt-deps').checked = state.showDependencies;
    document.getElementById('pg-opt-progress').checked = state.showProgress;
    document.getElementById('pg-opt-weekends').checked = state.showWeekends;
    document.getElementById('pg-opt-assignees').checked = state.showAssignees;
    document.getElementById('pg-range-start').value = state.dateRange.start || '';
    document.getElementById('pg-range-end').value = state.dateRange.end || '';
    document.getElementById('pg-range-hide').checked = state.dateRange.hideOutside !== false;

    // --- Event Wiring ---
    var rafPending = false;
    function scheduleViewportRender() {
      if (rafPending) return;
      rafPending = true;
      var run = function () { rafPending = false; renderViewport(); };
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
      else run();
    }

    var syncSource = '';
    sidebarScrollEl.addEventListener('scroll', function () {
      state.scrollTop = sidebarScrollEl.scrollTop;
      if (syncSource !== 'body') {
        syncSource = 'side';
        bodyScrollEl.scrollTop = state.scrollTop;
        setTimeout(function () { syncSource = ''; }, 0);
      }
      scheduleViewportRender();
    });
    bodyScrollEl.addEventListener('scroll', function () {
      state.scrollTop = bodyScrollEl.scrollTop;
      state.scrollLeft = bodyScrollEl.scrollLeft;
      axisScrollEl.scrollLeft = state.scrollLeft;
      if (UI.includeOverlap && state.viewMode === 'split' && ovStripScrollEl && Math.abs(ovStripScrollEl.scrollLeft - state.scrollLeft) > 1) {
        ovStripScrollEl.scrollLeft = state.scrollLeft;
      }
      if (syncSource !== 'side') {
        syncSource = 'body';
        sidebarScrollEl.scrollTop = state.scrollTop;
        setTimeout(function () { syncSource = ''; }, 0);
      }
      scheduleViewportRender();
      if (UI.includeOverlap && state.viewMode === 'split') renderOverlapVisuals();
    });

    if (UI.includeOverlap && viewSegEl) {
      viewSegEl.addEventListener('click', function (e) {
        var btn = e.target.closest('button[data-view]');
        if (!btn) return;
        state.viewMode = btn.getAttribute('data-view');
        fullRender();
      });
      document.getElementById('pg-ov-expand').addEventListener('click', function () {
        state.viewMode = 'overlap';
        fullRender();
      });
      function syncOvControls() {
        document.getElementById('pg-ov-gran').value = state.ovGran;
        document.getElementById('pg-ov-strip-gran').value = state.ovGran;
        document.getElementById('pg-ov-strip-metric').textContent = state.ovMetric === 'peak' ? 'Peak' : 'Total';
        document.getElementById('pg-ov-strip-stack').classList.toggle('active', state.ovStack);
        document.getElementById('pg-ov-stack-btn').classList.toggle('active', state.ovStack);
        var mBtns = document.querySelectorAll('#pg-ov-metric-seg button[data-metric]');
        for (var i = 0; i < mBtns.length; i++) mBtns[i].classList.toggle('active', mBtns[i].getAttribute('data-metric') === state.ovMetric);
        var sBtns = document.querySelectorAll('#pg-ov-style-seg button[data-style]');
        for (var j = 0; j < sBtns.length; j++) sBtns[j].classList.toggle('active', sBtns[j].getAttribute('data-style') === state.ovStyle);
      }
      document.getElementById('pg-ov-gran').addEventListener('change', function (e) { state.ovGran = e.target.value; state.ovPinnedIdx = null; syncOvControls(); fullRender(); });
      document.getElementById('pg-ov-strip-gran').addEventListener('change', function (e) { state.ovGran = e.target.value; state.ovPinnedIdx = null; syncOvControls(); fullRender(); });
      document.getElementById('pg-ov-strip-metric').addEventListener('click', function () { state.ovMetric = state.ovMetric === 'peak' ? 'total' : 'peak'; syncOvControls(); renderOverlapVisuals(); });
      document.getElementById('pg-ov-strip-stack').addEventListener('click', function () { state.ovStack = !state.ovStack; syncOvControls(); renderOverlapVisuals(); });
      document.getElementById('pg-ov-stack-btn').addEventListener('click', function () { state.ovStack = !state.ovStack; syncOvControls(); renderOverlapVisuals(); });
      document.getElementById('pg-ov-metric-seg').addEventListener('click', function (e) {
        var btn = e.target.closest('button[data-metric]'); if (!btn) return;
        state.ovMetric = btn.getAttribute('data-metric'); syncOvControls(); renderOverlapVisuals();
      });
      document.getElementById('pg-ov-style-seg').addEventListener('click', function (e) {
        var btn = e.target.closest('button[data-style]'); if (!btn) return;
        state.ovStyle = btn.getAttribute('data-style'); syncOvControls(); renderOverlapVisuals();
      });
      ovScrollEl.addEventListener('scroll', function () {
        state.scrollLeft = ovScrollEl.scrollLeft;
        ovAxisEl.scrollLeft = state.scrollLeft;
        renderOverlapVisuals();
      });
      ovStripScrollEl.addEventListener('scroll', function () {
        if (Math.abs(ovStripScrollEl.scrollLeft - state.scrollLeft) > 1) {
          setHorizontalScroll(ovStripScrollEl.scrollLeft);
        }
      });
      ovSpacerEl.addEventListener('click', function (e) {
        var r = e.target.closest('[data-ov-idx]');
        if (!r) return;
        state.ovPinnedIdx = Number(r.getAttribute('data-ov-idx'));
        renderOverlapVisuals();
      });
      ovStripSpacerEl.addEventListener('click', function (e) {
        var r = e.target.closest('[data-ov-idx]');
        if (!r) return;
        state.ovPinnedIdx = Number(r.getAttribute('data-ov-idx'));
        state.viewMode = 'overlap';
        fullRender();
      });
      function showOvTip(e) {
        var r = e.target.closest('[data-ov-idx]');
        if (!r || !overlapData) { tooltipEl.style.display = 'none'; return; }
        var b = overlapData.buckets[Number(r.getAttribute('data-ov-idx'))];
        if (!b) { tooltipEl.style.display = 'none'; return; }
        tooltipEl.innerHTML = '<strong>' + esc(b.label) + '</strong><div class="pg-num" style="opacity:0.8;">Peak: ' + b.peakConcurrent + ' · Avg: ' + b.avgConcurrent.toFixed(1) + ' · Total: ' + b.activeCount + '</div>';
        tooltipEl.style.display = 'block';
        tooltipEl.style.left = Math.min(window.innerWidth - 260, e.clientX + 14) + 'px';
        tooltipEl.style.top = Math.max(8, e.clientY - 52) + 'px';
      }
      ovSpacerEl.addEventListener('mousemove', showOvTip);
      ovSpacerEl.addEventListener('mouseleave', function () { tooltipEl.style.display = 'none'; });
      ovStripSpacerEl.addEventListener('mousemove', showOvTip);
      ovStripSpacerEl.addEventListener('mouseleave', function () { tooltipEl.style.display = 'none'; });
      ovSideListEl.addEventListener('click', function (e) {
        var btn = e.target.closest('button[data-ov-ev]');
        if (!btn) return;
        state.selectedId = btn.getAttribute('data-ov-ev');
        renderOverlapVisuals();
        renderInspector();
      });
      ovPeaksEl.addEventListener('click', function (e) {
        var btn = e.target.closest('button[data-ov-jump]');
        if (!btn || !overlapData) return;
        var idx = Number(btn.getAttribute('data-ov-jump'));
        state.ovPinnedIdx = idx;
        var b = overlapData.buckets[idx];
        if (b) {
          var cx = ((b.startDay + b.endDay) / 2 - layout.startDay) * layout.dayW;
          setHorizontalScroll(cx - (ovScrollEl.clientWidth || state.vpW) / 2);
        } else {
          renderOverlapVisuals();
        }
      });
    }

    document.getElementById('pg-zoom-seg').addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-zoom]');
      if (!btn) return;
      state.zoom = btn.getAttribute('data-zoom');
      fullRender();
    });
    document.getElementById('pg-today-btn').addEventListener('click', function () {
      if (!layout || layout.todayX === null) return;
      var x = Math.max(0, layout.todayX - state.vpW * 0.35);
      bodyScrollEl.scrollLeft = x;
      axisScrollEl.scrollLeft = x;
      state.scrollLeft = x;
      renderViewport();
    });
    document.getElementById('pg-expand-all').addEventListener('click', function () {
      state.collapsed.clear();
      fullRender();
    });
    document.getElementById('pg-collapse-all').addEventListener('click', function () {
      itemById.forEach(function (it) {
        if (it.type === 'group' || (it.type === 'task' && it.children && it.children.length > 0)) {
          state.collapsed.add(it.id);
        }
      });
      fullRender();
    });
    document.getElementById('pg-theme-btn').addEventListener('click', function () {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      swatchCache.clear();
      fullRender();
    });
    document.getElementById('pg-print-btn').addEventListener('click', function () { window.print(); });

    var searchTimer = null;
    document.getElementById('pg-search').addEventListener('input', function (e) {
      var v = e.target.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function () { state.query = v; fullRender(); }, 80);
    });
    colorSel.addEventListener('change', function (e) {
      state.colorByField = e.target.value || null;
      fullRender();
    });

    function closeAllPopovers(exceptId) {
      ['pg-view-pop', 'pg-cols-pop', 'pg-filter-pop', 'pg-range-pop'].forEach(function (id) {
        if (id !== exceptId) document.getElementById(id).classList.add('hidden');
      });
    }
    [['pg-view-btn','pg-view-pop'], ['pg-cols-btn','pg-cols-pop'], ['pg-filter-btn','pg-filter-pop'], ['pg-range-btn','pg-range-pop']].forEach(function (pair) {
      document.getElementById(pair[0]).addEventListener('click', function (e) {
        e.stopPropagation();
        var pop = document.getElementById(pair[1]);
        var willOpen = pop.classList.contains('hidden');
        closeAllPopovers(pair[1]);
        if (willOpen) { renderPopovers(); pop.classList.remove('hidden'); }
        else pop.classList.add('hidden');
      });
    });
    document.addEventListener('click', function (e) {
      if (!e.target.closest('.pg-pop-wrap')) closeAllPopovers('');
    });

    document.getElementById('pg-opt-compact').addEventListener('change', function (e) { state.compact = e.target.checked; if (e.target.checked) state.dense = false; fullRender(); });
    document.getElementById('pg-opt-deps').addEventListener('change', function (e) { state.showDependencies = e.target.checked; fullRender(); });
    document.getElementById('pg-opt-progress').addEventListener('change', function (e) { state.showProgress = e.target.checked; fullRender(); });
    document.getElementById('pg-opt-weekends').addEventListener('change', function (e) { state.showWeekends = e.target.checked; fullRender(); });
    document.getElementById('pg-opt-assignees').addEventListener('change', function (e) { state.showAssignees = e.target.checked; fullRender(); });

    document.getElementById('pg-cols-pop').addEventListener('change', function (e) {
      var col = e.target.getAttribute('data-col-toggle');
      if (!col) return;
      var idx = state.visibleColumns.indexOf(col);
      if (e.target.checked && idx === -1) state.visibleColumns.push(col);
      else if (!e.target.checked && idx !== -1) state.visibleColumns.splice(idx, 1);
      fullRender();
    });

    document.getElementById('pg-filter-pop').addEventListener('click', function (e) {
      var tab = e.target.closest('button[data-ftab]');
      if (tab) {
        state.filterTab = tab.getAttribute('data-ftab');
        state.filterValQuery = '';
        renderPopovers();
      }
    });
    document.getElementById('pg-filter-pop').addEventListener('input', function (e) {
      if (e.target.id === 'pg-fval-search') {
        state.filterValQuery = e.target.value;
        renderPopovers();
        var inp = document.getElementById('pg-fval-search');
        if (inp) { inp.focus(); inp.selectionStart = inp.selectionEnd = inp.value.length; }
      }
    });
    document.getElementById('pg-filter-pop').addEventListener('change', function (e) {
      var f = e.target.getAttribute('data-ffield'), v = e.target.getAttribute('data-fval');
      if (!f || v === null) return;
      var cur = state.fieldFilters[f] || [];
      if (e.target.checked) { if (cur.indexOf(v) === -1) cur.push(v); state.fieldFilters[f] = cur; }
      else { cur = cur.filter(function (x) { return x !== v; }); if (cur.length) state.fieldFilters[f] = cur; else delete state.fieldFilters[f]; }
      fullRender();
    });

    function onRangeChanged(autoFit) {
      var s = document.getElementById('pg-range-start').value || null;
      var en = document.getElementById('pg-range-end').value || null;
      var hide = document.getElementById('pg-range-hide').checked;
      state.dateRange = { start: s, end: en, hideOutside: hide };
      if (autoFit && s && en) {
        var sd = parseIso(s), ed = parseIso(en);
        if (sd !== null && ed !== null && ed >= sd) {
          var sp = ed - sd + 1;
          var px = sp * (DAY_WIDTH[state.zoom] || 19);
          if (px < 280 || px > 16000) state.zoom = pickZoomForSpan(sp);
        }
      }
      bodyScrollEl.scrollLeft = 0; axisScrollEl.scrollLeft = 0; state.scrollLeft = 0;
      fullRender();
    }
    document.getElementById('pg-range-start').addEventListener('change', function () { onRangeChanged(true); });
    document.getElementById('pg-range-end').addEventListener('change', function () { onRangeChanged(true); });
    document.getElementById('pg-range-hide').addEventListener('change', function () { onRangeChanged(false); });
    document.getElementById('pg-range-reset').addEventListener('click', function () {
      document.getElementById('pg-range-start').value = '';
      document.getElementById('pg-range-end').value = '';
      state.dateRange = { start: null, end: null, hideOutside: true };
      fullRender();
    });

    activeChipsEl.addEventListener('click', function (e) {
      if (e.target.getAttribute('data-clear-range')) {
        document.getElementById('pg-range-start').value = '';
        document.getElementById('pg-range-end').value = '';
        state.dateRange = { start: null, end: null, hideOutside: true };
        fullRender();
      } else if (e.target.getAttribute('data-clear-field')) {
        delete state.fieldFilters[e.target.getAttribute('data-clear-field')];
        fullRender();
      } else if (e.target.getAttribute('data-clear-sort')) {
        state.sort = null;
        fullRender();
      }
    });

    sidebarHdrEl.addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-sort]');
      if (!btn) return;
      var col = btn.getAttribute('data-sort');
      if (!state.sort || state.sort.column !== col) state.sort = { column: col, direction: 'asc' };
      else if (state.sort.direction === 'asc') state.sort = { column: col, direction: 'desc' };
      else state.sort = null;
      fullRender();
    });

    sidebarRowsEl.addEventListener('click', function (e) {
      var tog = e.target.closest('button[data-toggle]');
      if (tog) {
        var tid = tog.getAttribute('data-toggle');
        if (state.collapsed.has(tid)) state.collapsed.delete(tid);
        else state.collapsed.add(tid);
        fullRender();
        return;
      }
      var row = e.target.closest('.pg-row[data-id]');
      if (row) {
        state.selectedId = row.getAttribute('data-id');
        renderViewport();
        renderInspector();
      }
    });

    bodySpacerEl.addEventListener('click', function (e) {
      if (didPan) return;
      var g = e.target.closest('g[data-id]');
      state.selectedId = g ? g.getAttribute('data-id') : null;
      renderViewport();
      renderInspector();
    });

    // Click-and-drag panning on timeline body & time axis header
    function startViewerPan(e, allowVert) {
      if (e.button !== 0 && e.button !== 1) return;
      if (e.button === 1) e.preventDefault();
      var ox = e.clientX, oy = e.clientY;
      var osl = bodyScrollEl.scrollLeft, ost = bodyScrollEl.scrollTop;
      var moved = false;
      function mv(ev) {
        var dx = ev.clientX - ox, dy = allowVert ? ev.clientY - oy : 0;
        if (!moved && Math.hypot(dx, dy) >= 3) {
          moved = true; didPan = true;
          document.body.classList.add('pg-panning');
          tooltipEl.style.display = 'none';
        }
        if (!moved) return;
        var maxL = Math.max(0, layout.timelineWidth - state.vpW);
        var nl = Math.max(0, Math.min(maxL, osl - dx));
        bodyScrollEl.scrollLeft = nl;
        axisScrollEl.scrollLeft = nl;
        state.scrollLeft = nl;
        if (allowVert) {
          var nt = Math.max(0, ost - dy);
          bodyScrollEl.scrollTop = nt;
          sidebarScrollEl.scrollTop = nt;
          state.scrollTop = nt;
        }
        scheduleViewportRender();
      }
      function up() {
        window.removeEventListener('pointermove', mv);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
        document.body.classList.remove('pg-panning');
        if (moved) setTimeout(function () { didPan = false; }, 0);
      }
      window.addEventListener('pointermove', mv);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    }
    bodyScrollEl.addEventListener('pointerdown', function (e) { startViewerPan(e, true); });
    axisScrollEl.addEventListener('pointerdown', function (e) { startViewerPan(e, false); });

    // Shift+Wheel on timeline body & plain Wheel on time axis header pan horizontally
    bodyScrollEl.addEventListener('wheel', function (e) {
      if (e.shiftKey && Math.abs(e.deltaY) > 0 && Math.abs(e.deltaX) === 0) {
        e.preventDefault();
        setHorizontalScroll(bodyScrollEl.scrollLeft + e.deltaY);
      }
    }, { passive: false });
    axisScrollEl.addEventListener('wheel', function (e) {
      var d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (d !== 0) {
        e.preventDefault();
        setHorizontalScroll(bodyScrollEl.scrollLeft + d);
      }
    }, { passive: false });

    // Scrubber track click/drag + Pan Left / Pan Right buttons
    panLeftBtn.addEventListener('click', function (e) {
      setHorizontalScroll(e.shiftKey ? 0 : state.scrollLeft - Math.round(state.vpW * 0.65));
    });
    panRightBtn.addEventListener('click', function (e) {
      var maxL = Math.max(0, layout.timelineWidth - state.vpW);
      setHorizontalScroll(e.shiftKey ? maxL : state.scrollLeft + Math.round(state.vpW * 0.65));
    });
    scrubTrackEl.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      if (!layout) return;
      function scrub(cx) {
        var r = scrubTrackEl.getBoundingClientRect();
        if (r.width <= 0) return;
        var ratio = Math.max(0, Math.min(1, (cx - r.left) / r.width));
        setHorizontalScroll(ratio * layout.timelineWidth - state.vpW / 2);
      }
      scrub(e.clientX);
      document.body.classList.add('pg-panning');
      function mv(ev) { scrub(ev.clientX); }
      function up() {
        window.removeEventListener('pointermove', mv);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
        document.body.classList.remove('pg-panning');
      }
      window.addEventListener('pointermove', mv);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    });

    bodySpacerEl.addEventListener('mousemove', function (e) {
      var g = e.target.closest('g[data-id]');
      var id = g ? g.getAttribute('data-id') : null;
      if (id !== state.hoveredId) {
        state.hoveredId = id;
        scheduleViewportRender();
      }
      if (id) {
        var gm = geomById.get(id);
        if (gm && gm.kind !== 'empty') {
          var it = gm.row.item;
          var info = it.type === 'milestone' ? it.date : (gm.row.start + ' → ' + gm.row.end);
          tooltipEl.innerHTML = '<strong>' + esc(it.name) + '</strong><div style="opacity:0.75;" class="pg-num">' + esc(info) + (gm.row.progress !== null && state.showProgress ? (' · ' + gm.row.progress + '%') : '') + '</div>';
          tooltipEl.style.display = 'block';
          tooltipEl.style.left = Math.min(window.innerWidth - 310, e.clientX + 14) + 'px';
          tooltipEl.style.top = Math.max(8, e.clientY - 46) + 'px';
          return;
        }
      }
      tooltipEl.style.display = 'none';
    });
    bodySpacerEl.addEventListener('mouseleave', function () {
      tooltipEl.style.display = 'none';
      if (state.hoveredId !== null) { state.hoveredId = null; scheduleViewportRender(); }
    });

    document.getElementById('pg-insp-close').addEventListener('click', function () {
      state.selectedId = null;
      renderViewport();
      renderInspector();
    });
    inspBodyEl.addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-jump]');
      if (btn) jumpToItem(btn.getAttribute('data-jump'));
    });

    // Resizable sidebar splitter
    document.getElementById('pg-splitter').addEventListener('pointerdown', function (e) {
      e.preventDefault();
      var sx = e.clientX, sw = sidebarEl.getBoundingClientRect().width;
      function mv(ev) {
        state.sidebarWidth = Math.max(220, Math.min(720, sw + (ev.clientX - sx)));
        renderSidebarHeader();
      }
      function up() { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); }
      window.addEventListener('pointermove', mv);
      window.addEventListener('pointerup', up);
    });

    window.addEventListener('keydown', function (e) {
      var tag = document.activeElement && document.activeElement.tagName;
      var typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (e.key === 'Escape') {
        closeAllPopovers('');
        if (state.selectedId) { state.selectedId = null; renderViewport(); renderInspector(); }
      } else if (!typing && e.key === '/') {
        e.preventDefault();
        document.getElementById('pg-search').focus();
      } else if (!typing && (e.key === 't' || e.key === 'T')) {
        document.getElementById('pg-today-btn').click();
      } else if (!typing && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        var step = Math.max(120, Math.round(state.vpW * (e.shiftKey ? 0.85 : 0.25)));
        setHorizontalScroll(state.scrollLeft + (e.key === 'ArrowRight' ? step : -step));
      }
    });

    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(function () { scheduleViewportRender(); }).observe(bodyScrollEl);
    } else {
      window.addEventListener('resize', scheduleViewportRender);
    }

    // Initial render
    fullRender();
    if (layout.todayX !== null && !state.dateRange.start) {
      var initX = Math.max(0, layout.todayX - state.vpW * 0.3);
      bodyScrollEl.scrollLeft = initX;
      axisScrollEl.scrollLeft = initX;
      state.scrollLeft = initX;
      renderViewport();
    }
  })();
  </script>
</body>
</html>`;
}
