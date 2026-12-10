import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { CodeDrawer } from '@/components/CodeDrawer';
import { CsvImportModal } from '@/components/CsvImportModal';
import { ExportModal } from '@/components/ExportModal';
import { FilterColorBar } from '@/components/FilterColorBar';
import { InspectorPanel } from '@/components/InspectorPanel';
import { OverlapStrip } from '@/components/OverlapStrip';
import { OverlapTimelineView } from '@/components/OverlapTimelineView';
import { PeriodPivotDrawer } from '@/components/PeriodPivotDrawer';
import { TaskSidebar } from '@/components/TaskSidebar';
import { TimelineCanvas } from '@/components/TimelineCanvas';
import { TopBar } from '@/components/TopBar';
import { preloadIconsForProject } from '@/core/icons';
import { computeChartLayout } from '@/core/layout';
import { computeOverlapAnalysis } from '@/core/overlap';
import type { PeriodPivotTarget } from '@/core/pivot';
import { THEME_TOKENS } from '@/core/themes';
import { GanttProvider, useGanttStore } from '@/store/useGanttStore';
import {
  createHorizontalScrollStore,
  createHoverStore,
  createVerticalScrollStore,
} from '@/store/useHoverStore';

function Workspace() {
  const {
    project,
    metadataFields,
    storageWarning,
    filter,
    sort,
    selectedId,
    drawer,
    viewMode,
    overlapOptions,
    selectItem,
    setDrawer,
    deleteItem,
    undo,
    redo,
  } = useGanttStore();

  const [timelineViewportWidth, setTimelineViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? Math.max(960, window.innerWidth - 310) : 1200,
  );
  const [pivotTarget, setPivotTarget] = useState<PeriodPivotTarget | null>(null);

  // Defer rapid search query typing so input stays responsive on 4,000+ entries
  const deferredQuery = useDeferredValue(filter.query);
  const deferredFilter = useMemo(
    () =>
      deferredQuery === filter.query ? filter : { ...filter, query: deferredQuery },
    [filter, deferredQuery],
  );

  const layout = useMemo(
    () =>
      computeChartLayout(project, {
        filter: deferredFilter,
        sort,
        metadataFields,
        // Always fill the full right pane edge-to-edge plus comfortable future drag room
        minTimelineWidth: timelineViewportWidth + 240,
      }),
    [project, deferredFilter, sort, metadataFields, timelineViewportWidth],
  );

  // Lazily compute overlap/concurrency analysis only when Split or Overlap view is active
  const overlapAnalysis = useMemo(() => {
    if (viewMode === 'gantt') return null;
    return computeOverlapAnalysis(project, {
      startDay: layout.startDay,
      endDay: layout.endDay,
      zoom: project.settings.zoom,
      granularity: overlapOptions.granularity,
      includeMilestones: overlapOptions.includeMilestones,
      filter: deferredFilter,
      metadataFields,
    });
  }, [
    viewMode,
    project,
    layout.startDay,
    layout.endDay,
    overlapOptions.granularity,
    overlapOptions.includeMilestones,
    deferredFilter,
    metadataFields,
  ]);

  const theme = THEME_TOKENS[project.settings.theme];

  // Sync root color-scheme so native controls (date picker icons, popups, scrollbars) match theme
  useEffect(() => {
    document.documentElement.style.colorScheme = project.settings.theme;
  }, [project.settings.theme]);

  // Preload any non-curated Lucide icons referenced in the project
  useEffect(() => {
    void preloadIconsForProject(project);
  }, [project]);

  const colCount = project.settings.visibleColumns?.length ?? 0;
  const minSidebarForCols = 260 + colCount * 84 + (colCount > 0 ? 56 : 0);
  const [sidebarWidth, setSidebarWidth] = useState(310);
  const effectiveSidebarWidth = Math.max(sidebarWidth, Math.min(680, minSidebarForCols));

  // Isolated external stores so row hover & scroll NEVER re-render Workspace
  const hoverStore = useMemo(() => createHoverStore(), []);
  const scrollStore = useMemo(() => createVerticalScrollStore(), []);
  const hScrollStore = useMemo(() => createHorizontalScrollStore(), []);

  const sidebarScrollRef = useRef<HTMLDivElement>(null);
  const timelineScrollRef = useRef<HTMLDivElement>(null);
  const overlapScrollRef = useRef<HTMLDivElement>(null);
  const syncingScrollRef = useRef<'none' | 'sidebar' | 'timeline'>('none');

  // Keep timeline width synced with viewport / window / sidebar resizes
  useEffect(() => {
    const el = viewMode === 'overlap' ? overlapScrollRef.current : timelineScrollRef.current;
    if (!el) return;
    const measure = () => {
      if (el.clientWidth > 0) setTimelineViewportWidth(el.clientWidth);
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const obs = new ResizeObserver(measure);
      obs.observe(el);
      return () => obs.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [viewMode]);

  // Synchronized vertical scroll between sidebar and timeline
  const handleSidebarScroll = useCallback(() => {
    const top = sidebarScrollRef.current?.scrollTop ?? 0;
    scrollStore.set(top);
    if (syncingScrollRef.current === 'timeline') return;
    syncingScrollRef.current = 'sidebar';
    if (timelineScrollRef.current && timelineScrollRef.current.scrollTop !== top) {
      timelineScrollRef.current.scrollTop = top;
    }
    requestAnimationFrame(() => {
      syncingScrollRef.current = 'none';
    });
  }, [scrollStore]);

  const handleTimelineScroll = useCallback(() => {
    const top = timelineScrollRef.current?.scrollTop ?? 0;
    scrollStore.set(top);
    if (syncingScrollRef.current === 'sidebar') return;
    syncingScrollRef.current = 'timeline';
    if (sidebarScrollRef.current && sidebarScrollRef.current.scrollTop !== top) {
      sidebarScrollRef.current.scrollTop = top;
    }
    requestAnimationFrame(() => {
      syncingScrollRef.current = 'none';
    });
  }, [scrollStore]);

  // Scroll to Today smoothly
  const scrollToToday = useCallback(() => {
    const el = viewMode === 'overlap' ? overlapScrollRef.current : timelineScrollRef.current;
    if (!el || layout.todayX === null) return;
    const targetLeft = Math.max(0, layout.todayX - el.clientWidth * 0.35);
    el.scrollTo({ left: targetLeft, behavior: 'smooth' });
  }, [layout.todayX, viewMode]);

  // Reset horizontal scroll to the start of a newly applied custom date range
  const rangeStart = filter.dateRange?.start ?? null;
  const rangeEnd = filter.dateRange?.end ?? null;
  useEffect(() => {
    if (!rangeStart && !rangeEnd) return;
    if (timelineScrollRef.current) {
      timelineScrollRef.current.scrollLeft = 0;
    }
    if (overlapScrollRef.current) {
      overlapScrollRef.current.scrollLeft = 0;
    }
    hScrollStore.set(0);
  }, [rangeStart, rangeEnd, hScrollStore]);

  // Center near Today on first mount
  const didInitialScrollRef = useRef(false);
  useEffect(() => {
    if (didInitialScrollRef.current) return;
    const el = timelineScrollRef.current;
    if (el && layout.todayX !== null) {
      didInitialScrollRef.current = true;
      el.scrollLeft = Math.max(0, layout.todayX - el.clientWidth * 0.3);
    }
  }, [layout.todayX]);

  // Global keyboard shortcuts (Undo/Redo, Escape, Delete)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (isTyping) return;
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }

      if (e.key === 'Escape') {
        if (drawer !== 'none') setDrawer('none');
        else if (pivotTarget) setPivotTarget(null);
        else if (selectedId) selectItem(null);
        return;
      }

      if ((e.key === 'Backspace' || e.key === 'Delete') && !isTyping && selectedId) {
        e.preventDefault();
        deleteItem(selectedId);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawer, pivotTarget, selectedId, undo, redo, setDrawer, selectItem, deleteItem]);

  // Sidebar drag splitter
  const startSidebarResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = effectiveSidebarWidth;

    const onMove = (ev: PointerEvent) => {
      const next = Math.max(220, Math.min(760, startW + (ev.clientX - startX)));
      setSidebarWidth(next);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div
      data-theme={project.settings.theme}
      className="h-screen w-screen flex flex-col overflow-hidden"
      style={{
        backgroundColor: theme.canvasBg,
        color: theme.textPrimary,
        colorScheme: project.settings.theme,
      }}
    >
      <TopBar onScrollToToday={scrollToToday} />
      {storageWarning && (
        <div className="px-4 py-1.5 text-[11px] bg-amber-500/15 border-b border-amber-500/30 text-amber-700 dark:text-amber-200 flex items-center justify-between gap-2 shrink-0">
          <span>Auto-save warning: {storageWarning}</span>
        </div>
      )}
      <FilterColorBar
        totalLeafCount={layout.totalLeafCount}
        matchedLeafCount={layout.matchedLeafCount}
      />

      <main className="flex-1 min-h-0 flex overflow-hidden relative">
        {viewMode === 'overlap' && overlapAnalysis ? (
          <OverlapTimelineView
            layout={layout}
            analysis={overlapAnalysis}
            sidebarWidth={effectiveSidebarWidth}
            onStartSidebarResize={startSidebarResize}
            scrollRef={overlapScrollRef}
          />
        ) : (
          <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
            <div className="flex-1 min-h-0 flex overflow-hidden">
              <TaskSidebar
                layout={layout}
                width={effectiveSidebarWidth}
                scrollRef={sidebarScrollRef}
                onScroll={handleSidebarScroll}
                hoverStore={hoverStore}
                scrollStore={scrollStore}
              />

              {/* Resizable splitter handle */}
              <div
                onPointerDown={startSidebarResize}
                title="Drag to resize sidebar"
                className="w-1 -ml-0.5 cursor-col-resize hover:bg-indigo-500/40 active:bg-indigo-500/60 transition-colors z-10 shrink-0"
              />

              <TimelineCanvas
                layout={layout}
                scrollRef={timelineScrollRef}
                onScroll={handleTimelineScroll}
                hoverStore={hoverStore}
                scrollStore={scrollStore}
                hScrollStore={viewMode === 'split' ? hScrollStore : undefined}
                pivotTarget={pivotTarget}
                onPivotPeriod={setPivotTarget}
              />
            </div>

            {viewMode === 'split' && overlapAnalysis && (
              <OverlapStrip
                layout={layout}
                analysis={overlapAnalysis}
                sidebarWidth={effectiveSidebarWidth}
                hScrollStore={hScrollStore}
                onHorizontalScrollChange={(nextLeft) => hScrollStore.set(nextLeft)}
              />
            )}
          </div>
        )}

        {pivotTarget ? (
          <PeriodPivotDrawer
            target={pivotTarget}
            onChangeTarget={setPivotTarget}
          />
        ) : (
          <InspectorPanel />
        )}
      </main>

      <CodeDrawer />
      <CsvImportModal />
      <ExportModal />
    </div>
  );
}

export default function App() {
  return (
    <GanttProvider>
      <Workspace />
    </GanttProvider>
  );
}
