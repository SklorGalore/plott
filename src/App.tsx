import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CodeDrawer } from '@/components/CodeDrawer';
import { CsvImportModal } from '@/components/CsvImportModal';
import { ExportModal } from '@/components/ExportModal';
import { FilterColorBar } from '@/components/FilterColorBar';
import { InspectorPanel } from '@/components/InspectorPanel';
import { TaskSidebar } from '@/components/TaskSidebar';
import { TimelineCanvas } from '@/components/TimelineCanvas';
import { TopBar } from '@/components/TopBar';
import { preloadIconsForProject } from '@/core/icons';
import { computeChartLayout } from '@/core/layout';
import { THEME_TOKENS } from '@/core/themes';
import { GanttProvider, useGanttStore } from '@/store/useGanttStore';

function Workspace() {
  const {
    project,
    filter,
    sort,
    selectedId,
    drawer,
    selectItem,
    setDrawer,
    deleteItem,
    undo,
    redo,
  } = useGanttStore();

  const [timelineViewportWidth, setTimelineViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? Math.max(960, window.innerWidth - 310) : 1200,
  );

  const layout = useMemo(
    () =>
      computeChartLayout(project, {
        filter,
        sort,
        // Always fill the full right pane edge-to-edge plus comfortable future drag room
        minTimelineWidth: timelineViewportWidth + 240,
      }),
    [project, filter, sort, timelineViewportWidth],
  );
  const theme = THEME_TOKENS[project.settings.theme];

  // Preload any non-curated Lucide icons referenced in the project
  useEffect(() => {
    void preloadIconsForProject(project);
  }, [project]);

  const colCount = project.settings.visibleColumns?.length ?? 0;
  const minSidebarForCols = 260 + colCount * 84 + (colCount > 0 ? 56 : 0);
  const [sidebarWidth, setSidebarWidth] = useState(310);
  const effectiveSidebarWidth = Math.max(sidebarWidth, Math.min(680, minSidebarForCols));

  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const sidebarScrollRef = useRef<HTMLDivElement>(null);
  const timelineScrollRef = useRef<HTMLDivElement>(null);
  const syncingScrollRef = useRef<'none' | 'sidebar' | 'timeline'>('none');

  // Keep timeline width synced with viewport / window / sidebar resizes
  useEffect(() => {
    const el = timelineScrollRef.current;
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
  }, []);

  // Synchronized vertical scroll between sidebar and timeline
  const handleSidebarScroll = useCallback(() => {
    if (syncingScrollRef.current === 'timeline') return;
    syncingScrollRef.current = 'sidebar';
    if (sidebarScrollRef.current && timelineScrollRef.current) {
      timelineScrollRef.current.scrollTop = sidebarScrollRef.current.scrollTop;
    }
    requestAnimationFrame(() => {
      syncingScrollRef.current = 'none';
    });
  }, []);

  const handleTimelineScroll = useCallback(() => {
    if (syncingScrollRef.current === 'sidebar') return;
    syncingScrollRef.current = 'timeline';
    if (sidebarScrollRef.current && timelineScrollRef.current) {
      sidebarScrollRef.current.scrollTop = timelineScrollRef.current.scrollTop;
    }
    requestAnimationFrame(() => {
      syncingScrollRef.current = 'none';
    });
  }, []);

  // Scroll to Today smoothly
  const scrollToToday = useCallback(() => {
    const el = timelineScrollRef.current;
    if (!el || layout.todayX === null) return;
    const targetLeft = Math.max(0, layout.todayX - el.clientWidth * 0.35);
    el.scrollTo({ left: targetLeft, behavior: 'smooth' });
  }, [layout.todayX]);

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
  }, [drawer, selectedId, undo, redo, setDrawer, selectItem, deleteItem]);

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
      className="h-screen w-screen flex flex-col overflow-hidden"
      style={{ backgroundColor: theme.canvasBg, color: theme.textPrimary }}
    >
      <TopBar onScrollToToday={scrollToToday} />
      <FilterColorBar
        totalLeafCount={layout.totalLeafCount}
        matchedLeafCount={layout.matchedLeafCount}
      />

      <main className="flex-1 min-h-0 flex overflow-hidden relative">
        <TaskSidebar
          layout={layout}
          width={effectiveSidebarWidth}
          scrollRef={sidebarScrollRef}
          onScroll={handleSidebarScroll}
          hoveredId={hoveredId}
          onHoverId={setHoveredId}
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
          hoveredId={hoveredId}
          onHoverId={setHoveredId}
        />

        <InspectorPanel />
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
