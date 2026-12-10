import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  CalendarClock,
  ChevronDown,
  Code2,
  Download,
  FileSpreadsheet,
  GanttChart,
  LayoutTemplate,
  Moon,
  Redo2,
  Rows2,
  SlidersHorizontal,
  Sun,
  Undo2,
} from 'lucide-react';
import { PALETTES } from '@/core/themes';
import { PROJECT_TEMPLATES } from '@/core/templates';
import type { Density, PaletteId, ZoomLevel } from '@/core/types';
import { useGanttStore, type ViewMode } from '@/store/useGanttStore';

interface TopBarProps {
  onScrollToToday: () => void;
}

const ZOOM_OPTIONS: { id: ZoomLevel; label: string }[] = [
  { id: 'day', label: 'Day' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'quarter', label: 'Quarter' },
  { id: 'year', label: 'Year' },
  { id: 'decade', label: 'Decade' },
];

const VIEW_OPTIONS: { id: ViewMode; label: string; title: string }[] = [
  { id: 'gantt', label: 'Gantt', title: 'Gantt schedule view' },
  { id: 'split', label: 'Split', title: 'Gantt chart with synchronized overlap count strip' },
  { id: 'overlap', label: 'Overlap', title: 'Overlapping events count timeline view' },
];

export function TopBar({ onScrollToToday }: TopBarProps) {
  const {
    project,
    drawer,
    viewMode,
    canUndo,
    canRedo,
    updateMeta,
    updateSettings,
    setProject,
    setDrawer,
    setViewMode,
    undo,
    redo,
  } = useGanttStore();

  const { settings } = project;
  const isDark = settings.theme === 'dark';

  const [openMenu, setOpenMenu] = useState<'none' | 'style' | 'templates'>('none');
  const menuContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setOpenMenu('none');
      }
    }
    if (openMenu !== 'none') {
      document.addEventListener('mousedown', handleOutsideClick);
      return () => document.removeEventListener('mousedown', handleOutsideClick);
    }
  }, [openMenu]);

  const surfaceCls = isDark
    ? 'bg-[#0F1218] border-[#1F2530] text-zinc-100'
    : 'bg-white border-zinc-200/90 text-zinc-900';

  const subtleBtnCls = isDark
    ? 'text-zinc-300 hover:text-white hover:bg-white/[0.06] border-transparent'
    : 'text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100 border-transparent';

  const activeBtnCls = isDark
    ? 'bg-indigo-500/20 text-indigo-200 border-indigo-400/30'
    : 'bg-indigo-50 text-indigo-700 border-indigo-200';

  const popoverCls = isDark
    ? 'bg-[#131720] border-[#252D3C] text-zinc-100 shadow-2xl shadow-black/50'
    : 'bg-white border-zinc-200 text-zinc-900 shadow-xl shadow-zinc-900/10';

  return (
    <header
      className={`h-14 shrink-0 border-b px-4 flex items-center justify-between gap-4 select-none z-30 ${surfaceCls}`}
    >
      {/* Left: Brand mark + Inline editable title & subtitle */}
      <div className="flex items-center gap-3 min-w-0 flex-1 max-w-xs xl:max-w-sm">
        <div
          className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
            isDark
              ? 'bg-[#181D27] border border-[#2A3346] shadow-sm'
              : 'bg-zinc-900 shadow-sm'
          }`}
          title="plott"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden="true"
          >
            <rect x="2" y="3.5" width="9" height="3" rx="1.5" fill="#818CF8" />
            <rect x="6" y="8.5" width="12" height="3" rx="1.5" fill="#2DD4BF" />
            <rect x="9" y="13.5" width="7" height="3" rx="1.5" fill="#FB7185" />
          </svg>
        </div>
        <div className="min-w-0 flex-1 flex flex-col">
          <input
            type="text"
            value={project.title}
            onChange={(e) => updateMeta({ title: e.target.value })}
            aria-label="Project title"
            className={`text-sm font-semibold tracking-tight bg-transparent border border-transparent rounded px-1.5 -mx-1.5 py-0.5 truncate focus:outline-none ${
              isDark
                ? 'hover:bg-white/[0.04] focus:border-indigo-500/50 focus:bg-white/[0.05]'
                : 'hover:bg-zinc-100/70 focus:border-indigo-400 focus:bg-white'
            }`}
          />
          <input
            type="text"
            value={project.subtitle ?? ''}
            onChange={(e) => updateMeta({ subtitle: e.target.value })}
            placeholder="Add subtitle…"
            aria-label="Project subtitle"
            className={`text-[11px] bg-transparent border border-transparent rounded px-1.5 -mx-1.5 truncate focus:outline-none ${
              isDark
                ? 'text-zinc-400 placeholder:text-zinc-600 hover:bg-white/[0.04] focus:border-indigo-500/50'
                : 'text-zinc-500 placeholder:text-zinc-400 hover:bg-zinc-100/70 focus:border-indigo-400'
            }`}
          />
        </div>
      </div>

      {/* Center: View Mode switcher + Zoom segmented control + Today jump */}
      <div className="flex items-center gap-1.5">
        <div
          className={`inline-flex items-center p-0.5 rounded-lg border ${
            isDark ? 'bg-[#090B0E] border-[#1F2530]' : 'bg-zinc-100/80 border-zinc-200/80'
          }`}
          role="group"
          aria-label="Timeline view mode"
        >
          {VIEW_OPTIONS.map((v) => {
            const active = viewMode === v.id;
            const Icon =
              v.id === 'gantt' ? GanttChart : v.id === 'split' ? Rows2 : Activity;
            return (
              <button
                key={v.id}
                type="button"
                title={v.title}
                aria-pressed={active}
                onClick={() => setViewMode(v.id)}
                className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  active
                    ? isDark
                      ? 'bg-[#1D2432] text-white shadow-xs'
                      : 'bg-white text-zinc-900 shadow-xs'
                    : isDark
                      ? 'text-zinc-400 hover:text-zinc-200'
                      : 'text-zinc-500 hover:text-zinc-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{v.label}</span>
              </button>
            );
          })}
        </div>

        <div
          className={`hidden md:inline-flex items-center p-0.5 rounded-lg border ${
            isDark ? 'bg-[#090B0E] border-[#1F2530]' : 'bg-zinc-100/80 border-zinc-200/80'
          }`}
          role="group"
          aria-label="Zoom level"
        >
          {ZOOM_OPTIONS.map((z) => {
            const active = settings.zoom === z.id;
            return (
              <button
                key={z.id}
                type="button"
                onClick={() => updateSettings({ zoom: z.id })}
                className={`px-2 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  active
                    ? isDark
                      ? 'bg-[#1D2432] text-white shadow-xs'
                      : 'bg-white text-zinc-900 shadow-xs'
                    : isDark
                      ? 'text-zinc-400 hover:text-zinc-200'
                      : 'text-zinc-500 hover:text-zinc-900'
                }`}
              >
                {z.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onScrollToToday}
          title="Jump to Today"
          className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${subtleBtnCls}`}
        >
          <CalendarClock className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">Today</span>
        </button>
      </div>

      {/* Right: Undo/Redo, Templates, Style, Theme, YAML/JSON, Export */}
      <div ref={menuContainerRef} className="flex items-center gap-1 relative">
        <div className="hidden sm:flex items-center mr-1">
          <button
            type="button"
            onClick={undo}
            disabled={!canUndo}
            title="Undo (⌘Z)"
            className={`p-1.5 rounded-lg border transition-colors ${
              canUndo ? `${subtleBtnCls} cursor-pointer` : 'opacity-30 cursor-not-allowed border-transparent'
            }`}
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={!canRedo}
            title="Redo (⌘⇧Z)"
            className={`p-1.5 rounded-lg border transition-colors ${
              canRedo ? `${subtleBtnCls} cursor-pointer` : 'opacity-30 cursor-not-allowed border-transparent'
            }`}
          >
            <Redo2 className="w-4 h-4" />
          </button>
        </div>

        {/* Templates menu */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setOpenMenu(openMenu === 'templates' ? 'none' : 'templates')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
              openMenu === 'templates' ? activeBtnCls : subtleBtnCls
            }`}
          >
            <LayoutTemplate className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Templates</span>
            <ChevronDown className="w-3 h-3 opacity-60" />
          </button>

          {openMenu === 'templates' && (
            <div
              className={`absolute right-0 mt-2 w-72 rounded-xl border p-1.5 z-50 ${popoverCls}`}
            >
              <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider opacity-50">
                Starter Templates
              </div>
              {PROJECT_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => {
                    const fresh = tpl.create();
                    // Preserve user's active light/dark mode preference
                    fresh.settings.theme = settings.theme;
                    setProject(fresh, true);
                    setOpenMenu('none');
                  }}
                  className={`w-full text-left px-2.5 py-2 rounded-lg transition-colors cursor-pointer ${
                    isDark ? 'hover:bg-white/[0.06]' : 'hover:bg-zinc-100'
                  }`}
                >
                  <div className="text-xs font-semibold">{tpl.name}</div>
                  <div className="text-[11px] opacity-65 mt-0.5 leading-snug">
                    {tpl.description}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Appearance / Style popover */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setOpenMenu(openMenu === 'style' ? 'none' : 'style')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
              openMenu === 'style' ? activeBtnCls : subtleBtnCls
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Style</span>
          </button>

          {openMenu === 'style' && (
            <div
              className={`absolute right-0 mt-2 w-76 rounded-xl border p-3.5 z-50 space-y-4 ${popoverCls}`}
            >
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider opacity-55 mb-2">
                  Color Palette
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {(Object.keys(PALETTES) as PaletteId[]).map((pid) => {
                    const p = PALETTES[pid];
                    const active = settings.palette === pid;
                    return (
                      <button
                        key={pid}
                        type="button"
                        onClick={() => updateSettings({ palette: pid })}
                        className={`text-left p-2 rounded-lg border transition-colors cursor-pointer ${
                          active
                            ? isDark
                              ? 'border-indigo-400/70 bg-indigo-500/15'
                              : 'border-indigo-500 bg-indigo-50/70'
                            : isDark
                              ? 'border-[#252D3C] hover:bg-white/[0.04]'
                              : 'border-zinc-200 hover:bg-zinc-50'
                        }`}
                      >
                        <div className="text-xs font-medium">{p.name}</div>
                        <div className="flex items-center gap-1 mt-1.5">
                          {(['indigo', 'teal', 'amber', 'rose', 'violet'] as const).map(
                            (tok) => (
                              <span
                                key={tok}
                                className="w-3.5 h-2 rounded-full"
                                style={{ backgroundColor: p.colors[tok].bar }}
                              />
                            ),
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider opacity-55 mb-2">
                  Row Density
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['comfortable', 'compact', 'dense'] as Density[]).map((d) => {
                    const active = settings.density === d;
                    return (
                      <button
                        key={d}
                        type="button"
                        onClick={() => updateSettings({ density: d })}
                        className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border capitalize transition-colors cursor-pointer ${
                          active
                            ? isDark
                              ? 'border-indigo-400/70 bg-indigo-500/15 text-indigo-200'
                              : 'border-indigo-500 bg-indigo-50 text-indigo-700'
                            : isDark
                              ? 'border-[#252D3C] text-zinc-300 hover:bg-white/[0.04]'
                              : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50'
                        }`}
                      >
                        {d}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2 pt-1 border-t border-current/10">
                <div className="text-[11px] font-semibold uppercase tracking-wider opacity-55">
                  Display Elements
                </div>
                {(
                  [
                    ['showWeekends', 'Weekend shading'],
                    ['showToday', 'Today vertical line'],
                    ['showDependencies', 'Dependency arrows'],
                    ['showProgress', 'Progress fills'],
                    ['showAssignees', 'Assignees / tags'],
                    ['showLegend', 'Color legend (in export)'],
                  ] as const
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex items-center justify-between text-xs cursor-pointer py-0.5"
                  >
                    <span className="opacity-85">{label}</span>
                    <input
                      type="checkbox"
                      checked={settings[key]}
                      onChange={(e) => updateSettings({ [key]: e.target.checked })}
                      className="accent-indigo-600 w-3.5 h-3.5 rounded cursor-pointer"
                    />
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Light / Dark toggle */}
        <button
          type="button"
          onClick={() => updateSettings({ theme: isDark ? 'light' : 'dark' })}
          title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${subtleBtnCls}`}
        >
          {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        {/* Import CSV Modal Toggle */}
        <button
          type="button"
          onClick={() => setDrawer(drawer === 'csv' ? 'none' : 'csv')}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
            drawer === 'csv' ? activeBtnCls : subtleBtnCls
          }`}
          title="Import tasks and dependencies from CSV"
        >
          <FileSpreadsheet className="w-3.5 h-3.5" />
          <span className="hidden lg:inline">Import CSV</span>
        </button>

        {/* Code / YAML-JSON Drawer Toggle */}
        <button
          type="button"
          onClick={() => setDrawer(drawer === 'code' ? 'none' : 'code')}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
            drawer === 'code' ? activeBtnCls : subtleBtnCls
          }`}
          title="Edit or import/export YAML & JSON"
        >
          <Code2 className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">YAML / JSON</span>
        </button>

        {/* Export CTA */}
        <button
          type="button"
          onClick={() => setDrawer(drawer === 'export' ? 'none' : 'export')}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ml-1 ${
            isDark
              ? 'bg-indigo-500 hover:bg-indigo-400 text-white shadow-sm shadow-indigo-950/50'
              : 'bg-zinc-900 hover:bg-zinc-800 text-white shadow-xs'
          }`}
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export</span>
        </button>
      </div>
    </header>
  );
}
