import { memo, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { SvgCharm } from '@/components/CharmIcon';
import {
  addDays,
  diffDays,
  epochDayToIso,
  formatDateRange,
  formatShortDate,
  formatShortDateWithYear,
  type AxisTick,
} from '@/core/dates';
import {
  computeDependencyEdge,
  getEdgeAnchors,
  type ChartLayout,
  type DependencyEdge,
  type RowGeometry,
} from '@/core/layout';
import {
  buildPivotTargetFromTick,
  type PeriodPivotTarget,
} from '@/core/pivot';
import { getSwatch, THEME_TOKENS } from '@/core/themes';
import { wouldCreateCycleWithMap } from '@/core/tree';
import { useGanttStore } from '@/store/useGanttStore';
import {
  useHoverId,
  useVerticalScrollTop,
  type HorizontalScrollStore,
  type HoverStore,
  type VerticalScrollStore,
} from '@/store/useHoverStore';

interface TimelineCanvasProps {
  layout: ChartLayout;
  scrollRef: RefObject<HTMLDivElement | null>;
  onScroll: () => void;
  hoverStore: HoverStore;
  scrollStore: VerticalScrollStore;
  hScrollStore?: HorizontalScrollStore;
  pivotTarget?: PeriodPivotTarget | null;
  onPivotPeriod?: (target: PeriodPivotTarget) => void;
}

const ROW_OVERSCAN = 8;
const X_OVERSCAN_PX = 360;

function sliceTicksByDayRange(
  ticks: AxisTick[],
  minDay: number,
  maxDay: number,
): AxisTick[] {
  const n = ticks.length;
  if (n === 0) return [];
  // Lower bound: first tick with endDay > minDay
  let lo = 0;
  let hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (ticks[mid].endDay <= minDay) lo = mid + 1;
    else hi = mid;
  }
  const start = lo;
  // Upper bound: first tick with startDay >= maxDay
  hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (ticks[mid].startDay < maxDay) lo = mid + 1;
    else hi = mid;
  }
  return ticks.slice(start, lo);
}

function sliceSortedByX<T>(
  items: T[],
  getStart: (t: T) => number,
  getEnd: (t: T) => number,
  minX: number,
  maxX: number,
): T[] {
  const n = items.length;
  if (n === 0) return [];
  let lo = 0;
  let hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (getEnd(items[mid]) < minX) lo = mid + 1;
    else hi = mid;
  }
  const start = lo;
  hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (getStart(items[mid]) <= maxX) lo = mid + 1;
    else hi = mid;
  }
  return items.slice(start, lo);
}

type DragMode = 'move-task' | 'resize-start' | 'resize-end' | 'move-milestone';

interface DragSession {
  itemId: string;
  mode: DragMode;
  originClientX: number;
  origStart: string;
  origEnd: string;
  deltaDays: number;
  pointerX: number;
  pointerY: number;
}

interface LinkSession {
  fromId: string;
  startX: number;
  startY: number;
  cursorX: number;
  cursorY: number;
  targetId: string | null;
}

export const TimelineCanvas = memo(function TimelineCanvas({
  layout,
  scrollRef,
  onScroll,
  hoverStore,
  scrollStore,
  hScrollStore,
  pivotTarget,
  onPivotPeriod,
}: TimelineCanvasProps) {
  const { project, itemMap, selectedId, selectItem, updateItem, addDependency } = useGanttStore();
  const hoveredId = useHoverId(hoverStore);
  const scrollTop = useVerticalScrollTop(scrollStore);

  const { settings } = project;
  const theme = THEME_TOKENS[settings.theme];
  const isDark = settings.theme === 'dark';

  const headerScrollRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const scrubberTrackRef = useRef<HTMLDivElement>(null);

  const [viewport, setViewport] = useState({ width: 1200, height: 800 });
  const [scrollLeft, setScrollLeft] = useState(0);
  const [isPanning, setIsPanning] = useState(false);
  const [spacePressed, setSpacePressed] = useState(false);
  const spacePressedRef = useRef(false);
  const didPanRef = useRef(false);
  const pendingScrollLeftRef = useRef(0);
  const scrollLeftRafRef = useRef<number | null>(null);

  const setHorizontalScroll = useCallback(
    (nextLeft: number) => {
      const el = scrollRef.current;
      const maxLeft = Math.max(0, layout.timelineWidth - viewport.width);
      const clamped = Math.max(0, Math.min(maxLeft, nextLeft));
      if (el) {
        el.scrollLeft = clamped;
      }
      if (headerScrollRef.current) {
        headerScrollRef.current.scrollLeft = clamped;
      }
      pendingScrollLeftRef.current = clamped;
      hScrollStore?.set(clamped);
      setScrollLeft(clamped);
    },
    [scrollRef, layout.timelineWidth, viewport.width, hScrollStore],
  );

  // Space-to-pan hand tool & Left/Right arrow horizontal panning
  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null): boolean => {
      const el = target as HTMLElement | null;
      return Boolean(
        el &&
          (el.tagName === 'INPUT' ||
            el.tagName === 'TEXTAREA' ||
            el.tagName === 'SELECT' ||
            el.isContentEditable),
      );
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      if (e.code === 'Space' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        if (!spacePressedRef.current) {
          spacePressedRef.current = true;
          setSpacePressed(true);
        }
        return;
      }
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const el = scrollRef.current;
        if (!el) return;
        e.preventDefault();
        const step = Math.max(120, Math.round(viewport.width * (e.shiftKey ? 0.85 : 0.25)));
        const delta = e.key === 'ArrowRight' ? step : -step;
        setHorizontalScroll(el.scrollLeft + delta);
      }
    };

    const releaseSpace = () => {
      if (spacePressedRef.current) {
        spacePressedRef.current = false;
        setSpacePressed(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', releaseSpace);
    window.addEventListener('blur', releaseSpace);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', releaseSpace);
      window.removeEventListener('blur', releaseSpace);
    };
  }, [scrollRef, viewport.width, setHorizontalScroll]);

  // Non-passive wheel listeners: Shift+Wheel on body AND plain Wheel on time axis header pan horizontally
  useEffect(() => {
    const bodyEl = scrollRef.current;
    const headerEl = headerScrollRef.current;

    const onBodyWheel = (e: WheelEvent) => {
      if (!bodyEl) return;
      if (e.shiftKey && Math.abs(e.deltaY) > 0 && Math.abs(e.deltaX) === 0) {
        e.preventDefault();
        setHorizontalScroll(bodyEl.scrollLeft + e.deltaY);
      }
    };

    const onHeaderWheel = (e: WheelEvent) => {
      if (!bodyEl) return;
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (delta !== 0) {
        e.preventDefault();
        setHorizontalScroll(bodyEl.scrollLeft + delta);
      }
    };

    bodyEl?.addEventListener('wheel', onBodyWheel, { passive: false });
    headerEl?.addEventListener('wheel', onHeaderWheel, { passive: false });
    return () => {
      bodyEl?.removeEventListener('wheel', onBodyWheel);
      headerEl?.removeEventListener('wheel', onHeaderWheel);
    };
  }, [scrollRef, setHorizontalScroll]);

  const startCanvasPan = (e: React.PointerEvent, allowVertical: boolean) => {
    const el = scrollRef.current;
    if (!el) return;
    if (e.button === 1) e.preventDefault();
    const originX = e.clientX;
    const originY = e.clientY;
    const originScrollLeft = el.scrollLeft;
    const originScrollTop = el.scrollTop;
    let moved = false;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - originX;
      const dy = allowVertical ? ev.clientY - originY : 0;
      if (!moved && Math.hypot(dx, dy) >= 3) {
        moved = true;
        didPanRef.current = true;
        setIsPanning(true);
      }
      if (!moved) return;
      const maxLeft = Math.max(0, layout.timelineWidth - viewport.width);
      const nextLeft = Math.max(0, Math.min(maxLeft, originScrollLeft - dx));
      el.scrollLeft = nextLeft;
      if (headerScrollRef.current) headerScrollRef.current.scrollLeft = nextLeft;
      pendingScrollLeftRef.current = nextLeft;
      hScrollStore?.set(nextLeft);
      setScrollLeft(nextLeft);

      if (allowVertical) {
        const nextTop = Math.max(0, originScrollTop - dy);
        el.scrollTop = nextTop;
        onScroll();
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setIsPanning(false);
      if (moved) {
        window.setTimeout(() => {
          didPanRef.current = false;
        }, 0);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleScrubberPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const track = scrubberTrackRef.current;
    if (!track) return;
    e.preventDefault();
    const maxLeft = Math.max(0, layout.timelineWidth - viewport.width);
    if (maxLeft <= 0) return;

    const scrubToClientX = (clientX: number) => {
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const targetCenterPx = ratio * layout.timelineWidth;
      setHorizontalScroll(targetCenterPx - viewport.width / 2);
    };

    scrubToClientX(e.clientX);
    setIsPanning(true);

    const onMove = (ev: PointerEvent) => scrubToClientX(ev.clientX);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setIsPanning(false);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth || 1200;
      const h = el.clientHeight || 800;
      setViewport((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
      if (el.scrollLeft !== pendingScrollLeftRef.current) {
        pendingScrollLeftRef.current = el.scrollLeft;
        hScrollStore?.set(el.scrollLeft);
        setScrollLeft(el.scrollLeft);
      }
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const obs = new ResizeObserver(measure);
      obs.observe(el);
      return () => obs.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [scrollRef, hScrollStore]);

  // Mirror external horizontal scroll changes (e.g., from Split mode OverlapStrip)
  useEffect(() => {
    if (!hScrollStore) return;
    return hScrollStore.subscribe(() => {
      const nextLeft = hScrollStore.get();
      if (Math.abs(nextLeft - pendingScrollLeftRef.current) < 0.5) return;
      const el = scrollRef.current;
      if (el) el.scrollLeft = nextLeft;
      if (headerScrollRef.current) headerScrollRef.current.scrollLeft = nextLeft;
      pendingScrollLeftRef.current = nextLeft;
      setScrollLeft(nextLeft);
    });
  }, [hScrollStore, scrollRef]);

  useEffect(
    () => () => {
      if (scrollLeftRafRef.current !== null) {
        cancelAnimationFrame(scrollLeftRafRef.current);
      }
    },
    [],
  );

  const [drag, setDrag] = useState<DragSession | null>(null);
  const dragRef = useRef<DragSession | null>(null);
  dragRef.current = drag;

  const [linkSession, setLinkSession] = useState<LinkSession | null>(null);
  const linkRef = useRef<LinkSession | null>(null);
  linkRef.current = linkSession;

  const handleBodyScroll = () => {
    const el = scrollRef.current;
    if (el) {
      const nextLeft = el.scrollLeft;
      if (headerScrollRef.current) {
        headerScrollRef.current.scrollLeft = nextLeft;
      }
      pendingScrollLeftRef.current = nextLeft;
      hScrollStore?.set(nextLeft);
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        if (scrollLeftRafRef.current === null) {
          scrollLeftRafRef.current = window.requestAnimationFrame(() => {
            scrollLeftRafRef.current = null;
            setScrollLeft(pendingScrollLeftRef.current);
          });
        }
      } else {
        setScrollLeft(nextLeft);
      }
    }
    onScroll();
  };

  // Compute 2D virtual viewport window (keeps <svg> tiny even on 50-year / 4,000+ row charts)
  const clampedScrollTop = Math.min(
    scrollTop,
    Math.max(0, layout.bodyHeight - viewport.height),
  );
  const clampedScrollLeft = Math.min(
    scrollLeft,
    Math.max(0, layout.timelineWidth - viewport.width),
  );

  const startRow = Math.max(
    0,
    Math.floor(clampedScrollTop / layout.rowHeight) - ROW_OVERSCAN,
  );
  const endRow = Math.min(
    layout.rowGeometries.length,
    Math.ceil((clampedScrollTop + viewport.height) / layout.rowHeight) + ROW_OVERSCAN,
  );

  const svgOffsetX = Math.max(0, Math.floor(clampedScrollLeft - X_OVERSCAN_PX));
  const svgW = Math.max(
    1,
    Math.min(layout.timelineWidth - svgOffsetX, Math.ceil(viewport.width + X_OVERSCAN_PX * 2)),
  );
  const svgOffsetY =
    layout.rowGeometries.length > 0 ? Math.max(0, startRow * layout.rowHeight) : 0;
  const rawSvgH =
    layout.rowGeometries.length > 0
      ? Math.max(layout.rowHeight, (endRow - startRow) * layout.rowHeight)
      : Math.min(layout.bodyHeight, viewport.height);
  const svgH = Math.max(1, Math.min(layout.bodyHeight - svgOffsetY, rawSvgH));

  const svgOffsetRef = useRef({ x: svgOffsetX, y: svgOffsetY });
  svgOffsetRef.current = { x: svgOffsetX, y: svgOffsetY };

  const visMinX = svgOffsetX;
  const visMaxX = svgOffsetX + svgW;
  const visMinY = svgOffsetY;
  const visMaxY = svgOffsetY + svgH;
  const visMinDay = layout.startDay + visMinX / layout.dayWidth;
  const visMaxDay = layout.startDay + visMaxX / layout.dayWidth;

  const visibleGeometries = useMemo(
    () => layout.rowGeometries.slice(startRow, endRow),
    [layout.rowGeometries, startRow, endRow],
  );

  const visibleTopTicks = useMemo(
    () => sliceTicksByDayRange(layout.topTicks, visMinDay, visMaxDay),
    [layout.topTicks, visMinDay, visMaxDay],
  );

  const visibleBottomTicks = useMemo(
    () => sliceTicksByDayRange(layout.bottomTicks, visMinDay, visMaxDay),
    [layout.bottomTicks, visMinDay, visMaxDay],
  );

  const visibleWeekendBands = useMemo(
    () =>
      sliceSortedByX(
        layout.weekendBands,
        (b) => b.x,
        (b) => b.x + b.width,
        visMinX,
        visMaxX,
      ),
    [layout.weekendBands, visMinX, visMaxX],
  );

  const visibleGridLines = useMemo(
    () => sliceSortedByX(layout.gridLines, (g) => g.x, (g) => g.x, visMinX, visMaxX),
    [layout.gridLines, visMinX, visMaxX],
  );

  // Memoize geometry lookup once per layout change (not per pointermove!)
  const geomById = useMemo(() => {
    const map = new Map<string, RowGeometry>();
    for (const g of layout.rowGeometries) map.set(g.row.id, g);
    return map;
  }, [layout.rowGeometries]);

  // Dragging bars / resizing / moving milestones
  useEffect(() => {
    if (!drag) return;

    const handlePointerMove = (e: PointerEvent) => {
      const current = dragRef.current;
      if (!current) return;
      const dx = e.clientX - current.originClientX;
      let deltaDays = Math.round(dx / layout.dayWidth);

      if (current.mode === 'resize-start') {
        const maxDelta = diffDays(current.origStart, current.origEnd);
        deltaDays = Math.min(deltaDays, maxDelta);
      } else if (current.mode === 'resize-end') {
        const minDelta = -diffDays(current.origStart, current.origEnd);
        deltaDays = Math.max(deltaDays, minDelta);
      }

      setDrag({
        ...current,
        deltaDays,
        pointerX: e.clientX,
        pointerY: e.clientY,
      });
    };

    const handlePointerUp = () => {
      const current = dragRef.current;
      if (current && current.deltaDays !== 0) {
        updateItem(current.itemId, (item) => {
          if (item.type === 'milestone' && current.mode === 'move-milestone') {
            return { ...item, date: addDays(current.origStart, current.deltaDays) };
          }
          if (item.type === 'task') {
            if (current.mode === 'move-task') {
              return {
                ...item,
                start: addDays(current.origStart, current.deltaDays),
                end: addDays(current.origEnd, current.deltaDays),
              };
            }
            if (current.mode === 'resize-start') {
              return {
                ...item,
                start: addDays(current.origStart, current.deltaDays),
              };
            }
            if (current.mode === 'resize-end') {
              return {
                ...item,
                end: addDays(current.origEnd, current.deltaDays),
              };
            }
          }
          return item;
        });
      }
      setDrag(null);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [drag !== null, layout.dayWidth, updateItem]);

  // Interactive drag-to-connect dependency linking
  useEffect(() => {
    if (!linkSession) return;

    const toSvgCoords = (clientX: number, clientY: number) => {
      const rect = svgRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: clientX - rect.left + svgOffsetRef.current.x,
        y: clientY - rect.top + svgOffsetRef.current.y,
      };
    };

    const handlePointerMove = (e: PointerEvent) => {
      const current = linkRef.current;
      if (!current) return;
      const pt = toSvgCoords(e.clientX, e.clientY);

      // Find hovered row under pointer Y that is a valid non-cyclic target (O(V+E) using cached itemMap)
      let targetId: string | null = null;
      const rowIdx = Math.floor(pt.y / layout.rowHeight);
      const geom = layout.rowGeometries[rowIdx];
      if (
        geom &&
        geom.row.item.type !== 'group' &&
        geom.row.id !== current.fromId &&
        !wouldCreateCycleWithMap(itemMap, current.fromId, geom.row.id)
      ) {
        targetId = geom.row.id;
      }

      setLinkSession({
        ...current,
        cursorX: pt.x,
        cursorY: pt.y,
        targetId,
      });
    };

    const handlePointerUp = () => {
      const current = linkRef.current;
      if (current?.targetId) {
        addDependency(current.fromId, current.targetId);
        selectItem(current.targetId);
      }
      setLinkSession(null);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [linkSession !== null, layout.rowHeight, layout.rowGeometries, itemMap, addDependency, selectItem]);

  const startDrag = (
    e: React.PointerEvent,
    geom: RowGeometry,
    mode: DragMode,
  ) => {
    e.stopPropagation();
    e.preventDefault();
    selectItem(geom.row.id);

    const origStart =
      geom.row.item.type === 'milestone'
        ? geom.row.item.date
        : geom.row.item.type === 'task'
          ? geom.row.item.start
          : '';
    const origEnd =
      geom.row.item.type === 'milestone'
        ? geom.row.item.date
        : geom.row.item.type === 'task'
          ? geom.row.item.end
          : '';
    if (!origStart) return;

    setDrag({
      itemId: geom.row.id,
      mode,
      originClientX: e.clientX,
      origStart,
      origEnd,
      deltaDays: 0,
      pointerX: e.clientX,
      pointerY: e.clientY,
    });
  };

  const startLink = (e: React.PointerEvent, geom: RowGeometry) => {
    e.stopPropagation();
    e.preventDefault();
    const anchor = getEdgeAnchors(geom);
    if (!anchor) return;
    setLinkSession({
      fromId: geom.row.id,
      startX: anchor.rightX + 2,
      startY: anchor.y,
      cursorX: anchor.rightX + 2,
      cursorY: anchor.y,
      targetId: null,
    });
  };

  // Cull dependency edges to the 2D viewport first, then recompute only dragged edges live
  const visibleEdges = useMemo<DependencyEdge[]>(() => {
    if (!settings.showDependencies || layout.dependencyEdges.length === 0) return [];
    const pad = 48;
    const minX = visMinX - pad;
    const maxX = visMaxX + pad;
    const minY = visMinY - pad;
    const maxY = visMaxY + pad;

    const result: DependencyEdge[] = [];
    for (const edge of layout.dependencyEdges) {
      const eMinY = edge.startY < edge.endY ? edge.startY : edge.endY;
      const eMaxY = edge.startY > edge.endY ? edge.startY : edge.endY;
      if (eMaxY < minY || eMinY > maxY) continue;
      const eMinX = edge.startX < edge.endX ? edge.startX : edge.endX;
      const eMaxX = edge.startX > edge.endX ? edge.startX : edge.endX;
      if (eMaxX < minX || eMinX > maxX) continue;
      result.push(edge);
    }
    return result;
  }, [settings.showDependencies, layout.dependencyEdges, visMinX, visMaxX, visMinY, visMaxY]);

  const liveEdges = useMemo<DependencyEdge[]>(() => {
    if (!settings.showDependencies) return [];
    if (!drag || drag.deltaDays === 0) return visibleEdges;

    const getDeltaFor = (id: string): { offsetX: number; widthDelta: number } => {
      if (drag.itemId !== id) return { offsetX: 0, widthDelta: 0 };
      const px = drag.deltaDays * layout.dayWidth;
      if (drag.mode === 'move-task' || drag.mode === 'move-milestone') {
        return { offsetX: px, widthDelta: 0 };
      }
      if (drag.mode === 'resize-start') {
        return { offsetX: px, widthDelta: -px };
      }
      return { offsetX: 0, widthDelta: px };
    };

    const result: DependencyEdge[] = [];
    for (const edge of visibleEdges) {
      if (edge.fromId !== drag.itemId && edge.toId !== drag.itemId) {
        result.push(edge);
        continue;
      }
      const fromGeom = geomById.get(edge.fromId);
      const toGeom = geomById.get(edge.toId);
      if (!fromGeom || !toGeom) continue;
      const fd = getDeltaFor(edge.fromId);
      const td = getDeltaFor(edge.toId);
      const recomputed = computeDependencyEdge(
        fromGeom,
        toGeom,
        fd.offsetX,
        fd.widthDelta,
        td.offsetX,
        td.widthDelta,
      );
      if (recomputed) result.push(recomputed);
    }
    return result;
  }, [settings.showDependencies, drag, visibleEdges, geomById, layout.dayWidth]);

  // Compute live preview tooltip text when dragging
  let dragTooltip: string | null = null;
  if (drag) {
    if (drag.mode === 'move-milestone') {
      dragTooltip = formatShortDate(addDays(drag.origStart, drag.deltaDays));
    } else if (drag.mode === 'move-task') {
      dragTooltip = formatDateRange(
        addDays(drag.origStart, drag.deltaDays),
        addDays(drag.origEnd, drag.deltaDays),
      );
    } else if (drag.mode === 'resize-start') {
      dragTooltip = formatDateRange(
        addDays(drag.origStart, drag.deltaDays),
        drag.origEnd,
      );
    } else if (drag.mode === 'resize-end') {
      dragTooltip = formatDateRange(
        drag.origStart,
        addDays(drag.origEnd, drag.deltaDays),
      );
    }
  }

  return (
    <div
      className="flex-1 flex flex-col min-w-0 overflow-hidden select-none relative"
      style={{ backgroundColor: theme.cardBg }}
    >
      {/* Sticky Time Axis Header (horizontally virtualized + drag/wheel to pan) */}
      <div
        ref={headerScrollRef}
        onPointerDown={(e) => {
          if (e.button === 0 || e.button === 1) startCanvasPan(e, false);
        }}
        title="Drag or scroll wheel to pan · Right-click any period to pivot items"
        className={`shrink-0 overflow-hidden border-b ${isPanning ? 'cursor-grabbing' : 'cursor-grab'}`}
        style={{
          height: layout.headerHeight,
          backgroundColor: theme.headerBg,
          borderColor: theme.divider,
        }}
      >
        <div
          style={{
            width: layout.timelineWidth,
            height: layout.headerHeight,
            position: 'relative',
          }}
        >
          <svg
            width={svgW}
            height={layout.headerHeight}
            viewBox={`${svgOffsetX} 0 ${svgW} ${layout.headerHeight}`}
            style={{ position: 'absolute', left: svgOffsetX, top: 0 }}
            className="block"
          >
            {/* Top Tier (Month / Year / Decade) — right-click to pivot */}
            {visibleTopTicks.map((tick) => {
              const x = (tick.startDay - layout.startDay) * layout.dayWidth;
              const w = (tick.endDay - tick.startDay) * layout.dayWidth;
              const isPivoted =
                pivotTarget &&
                pivotTarget.startDay === tick.startDay &&
                pivotTarget.endDay === tick.endDay;
              return (
                <g
                  key={`top-${tick.startDay}`}
                  data-axis-tier="top"
                  data-axis-label={tick.label}
                  onContextMenu={(e) => {
                    if (!onPivotPeriod) return;
                    e.preventDefault();
                    e.stopPropagation();
                    onPivotPeriod(buildPivotTargetFromTick(tick, 'top', settings.zoom));
                  }}
                >
                  <rect
                    x={x}
                    y={0}
                    width={Math.max(1, w)}
                    height={layout.topHeaderHeight}
                    fill={
                      isPivoted
                        ? isDark
                          ? 'rgba(129, 140, 248, 0.22)'
                          : 'rgba(79, 70, 229, 0.12)'
                        : 'transparent'
                    }
                  >
                    <title>{`Right-click to pivot ${tick.label}`}</title>
                  </rect>
                  {tick.startDay > layout.startDay && (
                    <line
                      x1={x}
                      y1={0}
                      x2={x}
                      y2={layout.topHeaderHeight}
                      stroke={theme.divider}
                      strokeWidth={1}
                      className="pointer-events-none"
                    />
                  )}
                  {w >= 38 && (
                    <text
                      x={x + 10}
                      y={17}
                      fill={isPivoted ? theme.dependencyLineActive : theme.textSecondary}
                      fontSize={11.5}
                      fontWeight={600}
                      className="tabular-nums pointer-events-none"
                    >
                      {tick.label}
                    </text>
                  )}
                </g>
              );
            })}

            <line
              x1={svgOffsetX}
              y1={layout.topHeaderHeight}
              x2={svgOffsetX + svgW}
              y2={layout.topHeaderHeight}
              stroke={theme.gridLine}
              strokeWidth={1}
              className="pointer-events-none"
            />

            {/* Bottom Tier (Day / Week / Month / Quarter / Year / 5Y) — right-click to pivot */}
            {visibleBottomTicks.map((tick) => {
              const x = (tick.startDay - layout.startDay) * layout.dayWidth;
              const w = (tick.endDay - tick.startDay) * layout.dayWidth;
              const cx = x + w / 2;
              const isPivoted =
                pivotTarget &&
                pivotTarget.startDay === tick.startDay &&
                pivotTarget.endDay === tick.endDay;
              return (
                <g
                  key={`bot-${tick.startDay}`}
                  data-axis-tier="bottom"
                  data-axis-label={tick.label}
                  onContextMenu={(e) => {
                    if (!onPivotPeriod) return;
                    e.preventDefault();
                    e.stopPropagation();
                    onPivotPeriod(buildPivotTargetFromTick(tick, 'bottom', settings.zoom));
                  }}
                >
                  <rect
                    x={x}
                    y={layout.topHeaderHeight}
                    width={Math.max(1, w)}
                    height={layout.headerHeight - layout.topHeaderHeight}
                    fill={
                      isPivoted
                        ? isDark
                          ? 'rgba(129, 140, 248, 0.22)'
                          : 'rgba(79, 70, 229, 0.12)'
                        : 'transparent'
                    }
                  >
                    <title>{`Right-click to pivot ${tick.label}`}</title>
                  </rect>
                  {tick.startDay > layout.startDay && (
                    <line
                      x1={x}
                      y1={layout.topHeaderHeight}
                      x2={x}
                      y2={layout.headerHeight}
                      stroke={theme.gridLine}
                      strokeWidth={1}
                      className="pointer-events-none"
                    />
                  )}
                  {w >= 16 &&
                    (tick.subLabel ? (
                      <>
                        <text
                          x={cx}
                          y={layout.topHeaderHeight + 12}
                          textAnchor="middle"
                          fill={isPivoted ? theme.dependencyLineActive : theme.textMuted}
                          fontSize={9.5}
                          fontWeight={500}
                          className="pointer-events-none"
                        >
                          {tick.subLabel}
                        </text>
                        <text
                          x={cx}
                          y={layout.topHeaderHeight + 24}
                          textAnchor="middle"
                          fill={isPivoted ? theme.dependencyLineActive : theme.textSecondary}
                          fontSize={10.5}
                          fontWeight={600}
                          className="tabular-nums pointer-events-none"
                        >
                          {tick.label}
                        </text>
                      </>
                    ) : (
                      <text
                        x={cx}
                        y={layout.topHeaderHeight + 19}
                        textAnchor="middle"
                        fill={isPivoted ? theme.dependencyLineActive : theme.textMuted}
                        fontSize={10.5}
                        fontWeight={isPivoted ? 650 : 500}
                        className="tabular-nums pointer-events-none"
                      >
                        {tick.label}
                      </text>
                    ))}
                </g>
              );
            })}

            {/* Today Pill in Header */}
            {layout.todayX !== null &&
              layout.todayX >= visMinX - 30 &&
              layout.todayX <= visMaxX + 30 && (
                <g>
                  <rect
                    x={layout.todayX - 22}
                    y={layout.headerHeight - 17}
                    width={44}
                    height={15}
                    rx={7.5}
                    fill={theme.todayBadgeBg}
                  />
                  <text
                    x={layout.todayX}
                    y={layout.headerHeight - 6.5}
                    textAnchor="middle"
                    fill={theme.todayBadgeText}
                    fontSize={9}
                    fontWeight={700}
                  >
                    TODAY
                  </text>
                </g>
              )}
          </svg>
        </div>
      </div>

      {/* Scrollable Timeline Canvas (2D virtualized viewport-sized SVG + grab-to-pan) */}
      <div
        ref={scrollRef}
        onScroll={handleBodyScroll}
        onPointerDownCapture={(e) => {
          if (e.button === 1 || (e.button === 0 && spacePressedRef.current)) {
            e.stopPropagation();
            startCanvasPan(e, true);
          }
        }}
        onPointerDown={(e) => {
          if (e.button === 0) {
            startCanvasPan(e, true);
          }
        }}
        onClick={() => {
          if (didPanRef.current) return;
          selectItem(null);
        }}
        className={`flex-1 overflow-auto relative ${
          isPanning ? 'cursor-grabbing' : spacePressed ? 'cursor-grab' : ''
        }`}
      >
        <div
          style={{
            width: layout.timelineWidth,
            height: layout.bodyHeight,
            position: 'relative',
          }}
        >
          <svg
            ref={svgRef}
            width={svgW}
            height={svgH}
            viewBox={`${svgOffsetX} ${svgOffsetY} ${svgW} ${svgH}`}
            style={{ position: 'absolute', left: svgOffsetX, top: svgOffsetY }}
            className="block"
          >
            <defs>
              {visibleGeometries.map((geom) => {
                if (geom.kind !== 'task') return null;
                const progressPct = Math.max(0, Math.min(100, geom.row.computedProgress ?? 0));
                if (!settings.showProgress || progressPct <= 0) return null;
                let bx = geom.barX;
                let bw = geom.barWidth;
                if (drag && drag.itemId === geom.row.id) {
                  const shiftPx = drag.deltaDays * layout.dayWidth;
                  if (drag.mode === 'move-task') bx += shiftPx;
                  else if (drag.mode === 'resize-start') {
                    bx += shiftPx;
                    bw = Math.max(layout.dayWidth, bw - shiftPx);
                  } else if (drag.mode === 'resize-end') {
                    bw = Math.max(layout.dayWidth, bw + shiftPx);
                  }
                }
                const rx = geom.row.depth >= 2 ? 5 : 6;
                return (
                  <clipPath key={`clip-${geom.row.id}`} id={`live-bar-${geom.row.id}`}>
                    <rect x={bx} y={geom.barY} width={bw} height={geom.barHeight} rx={rx} ry={rx} />
                  </clipPath>
                );
              })}
            </defs>

            {/* Row backgrounds & horizontal hairlines (visible rows only) */}
            {visibleGeometries.map((geom) => {
              const isSelected = selectedId === geom.row.id;
              const isHovered = hoveredId === geom.row.id;
              const isLinkTarget = linkSession?.targetId === geom.row.id;
              const isGroup = geom.row.item.type === 'group';
              let fill = 'transparent';
              if (isLinkTarget) fill = isDark ? 'rgba(99, 102, 241, 0.22)' : 'rgba(99, 102, 241, 0.12)';
              else if (isSelected) fill = theme.rowSelectedBg;
              else if (isHovered) fill = theme.rowHoverBg;
              else if (isGroup) fill = theme.rowAltBg;

              return (
                <g
                  key={`rowbg-${geom.row.id}`}
                  onMouseEnter={() => hoverStore.set(geom.row.id)}
                  onMouseLeave={() => hoverStore.set(null)}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (didPanRef.current) return;
                    selectItem(geom.row.id);
                  }}
                >
                  <rect
                    x={svgOffsetX}
                    y={geom.y}
                    width={svgW}
                    height={geom.height}
                    fill={fill}
                  />
                  <line
                    x1={svgOffsetX}
                    y1={geom.y + geom.height}
                    x2={svgOffsetX + svgW}
                    y2={geom.y + geom.height}
                    stroke={theme.gridLine}
                    strokeWidth={1}
                  />
                </g>
              );
            })}

            {/* Weekend bands (visible horizontal window only) */}
            {visibleWeekendBands.map((band) => (
              <rect
                key={`wk-${band.startDay}`}
                x={band.x}
                y={svgOffsetY}
                width={band.width}
                height={svgH}
                fill={theme.weekendBg}
                opacity={0.78}
                className="pointer-events-none"
              />
            ))}

            {/* Highlighted vertical band for active right-clicked Period Pivot */}
            {pivotTarget &&
              pivotTarget.endDay > visMinDay &&
              pivotTarget.startDay < visMaxDay && (
                <rect
                  x={(pivotTarget.startDay - layout.startDay) * layout.dayWidth}
                  y={svgOffsetY}
                  width={Math.max(
                    2,
                    (pivotTarget.endDay - pivotTarget.startDay) * layout.dayWidth,
                  )}
                  height={svgH}
                  fill={isDark ? 'rgba(129, 140, 248, 0.12)' : 'rgba(79, 70, 229, 0.08)'}
                  stroke={isDark ? 'rgba(129, 140, 248, 0.35)' : 'rgba(79, 70, 229, 0.28)'}
                  strokeWidth={1}
                  className="pointer-events-none"
                />
              )}

            {/* Vertical grid lines (visible horizontal window only) */}
            {visibleGridLines.map((gl, idx) => (
              <line
                key={`gl-${gl.x}-${idx}`}
                x1={gl.x}
                y1={svgOffsetY}
                x2={gl.x}
                y2={svgOffsetY + svgH}
                stroke={gl.isMajor ? theme.gridMajorLine : theme.gridLine}
                strokeWidth={1}
                className="pointer-events-none"
              />
            ))}

            {/* Dependency connector arrows (spatially culled to 2D viewport) */}
            {liveEdges.length > 0 && (
              <g className="pointer-events-none">
                {liveEdges.map((edge) => {
                  const isActive =
                    selectedId === edge.fromId ||
                    selectedId === edge.toId ||
                    hoveredId === edge.fromId ||
                    hoveredId === edge.toId;
                  const stroke = isActive ? theme.dependencyLineActive : theme.dependencyLine;
                  return (
                    <g key={edge.id}>
                      <path
                        d={edge.path}
                        fill="none"
                        stroke={stroke}
                        strokeWidth={isActive ? 1.85 : 1.35}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        opacity={isActive ? 1 : 0.85}
                      />
                      <path
                        d={edge.arrowPath}
                        fill={stroke}
                        opacity={isActive ? 1 : 0.92}
                      />
                    </g>
                  );
                })}
              </g>
            )}

            {/* Bars, Summaries & Milestones (visible rows & horizontal extent) */}
            {visibleGeometries.map((geom) => {
              const isSelected = selectedId === geom.row.id;
              const isHovered = hoveredId === geom.row.id;
              const isDraggingThis = drag?.itemId === geom.row.id;

              // Skip horizontally offscreen bars unless dragged/selected (allow room for right-side labels)
              if (!isDraggingThis && !isSelected && geom.kind !== 'empty') {
                const itemLeft =
                  geom.kind === 'milestone' ? geom.milestoneCx - geom.milestoneSize : geom.barX;
                const itemRight =
                  geom.kind === 'milestone'
                    ? geom.milestoneCx + 280
                    : geom.barX + geom.barWidth + 280;
                if (itemRight < visMinX || itemLeft > visMaxX) {
                  return null;
                }
              }

              const swatch = getSwatch(
                settings.palette,
                geom.row.resolvedColor,
                settings.theme,
              );
              const showConnectorDot = (isHovered || isSelected) && !drag && !linkSession;

              if (geom.kind === 'summary') {
                const bx = geom.barX;
                const by = geom.barY;
                const bw = geom.barWidth;
                const bh = geom.barHeight;
                const capH = 5;
                return (
                  <g
                    key={`item-${geom.row.id}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      selectItem(geom.row.id);
                    }}
                    onMouseEnter={() => hoverStore.set(geom.row.id)}
                    onMouseLeave={() => hoverStore.set(null)}
                    className="cursor-pointer"
                  >
                    <path
                      d={`M ${bx} ${by + 3} Q ${bx} ${by} ${bx + 3} ${by} H ${bx + bw - 3} Q ${bx + bw} ${by} ${bx + bw} ${by + 3} V ${by + bh + capH} L ${bx + bw - 5} ${by + bh} H ${bx + 5} L ${bx} ${by + bh + capH} Z`}
                      fill={swatch.summaryFill}
                      opacity={0.28}
                    />
                    <rect
                      x={bx}
                      y={by}
                      width={bw}
                      height={bh}
                      rx={3}
                      fill={swatch.summaryFill}
                      opacity={0.88}
                    />
                    {geom.labelPlacement === 'right' && geom.labelText && (
                      <text
                        x={geom.labelX}
                        y={geom.centerY + 3.5}
                        fill={theme.textMuted}
                        fontSize={10.5}
                        fontWeight={600}
                        className="tabular-nums pointer-events-none"
                      >
                        {geom.labelText}
                      </text>
                    )}
                  </g>
                );
              }

              if (geom.kind === 'task') {
                let bx = geom.barX;
                let bw = geom.barWidth;
                if (isDraggingThis && drag) {
                  const shiftPx = drag.deltaDays * layout.dayWidth;
                  if (drag.mode === 'move-task') {
                    bx += shiftPx;
                  } else if (drag.mode === 'resize-start') {
                    bx += shiftPx;
                    bw = Math.max(layout.dayWidth, bw - shiftPx);
                  } else if (drag.mode === 'resize-end') {
                    bw = Math.max(layout.dayWidth, bw + shiftPx);
                  }
                }

                const isDense = layout.rowHeight <= 24;
                const rx = geom.barHeight <= 14 ? 3.5 : geom.row.depth >= 2 ? 5 : 6;
                const barFontSize = isDense ? 10.5 : 11.5;
                const barTextBaselineOffset = isDense ? 3.5 : 4;
                const progressPct = Math.max(0, Math.min(100, geom.row.computedProgress ?? 0));
                const progressW = settings.showProgress ? (bw * progressPct) / 100 : 0;
                const visibleBx = Math.max(0, bx);
                const visibleBw = bx < 0 ? Math.max(0, bx + bw - visibleBx) : bw;
                const labelInside = geom.labelPlacement === 'inside' && visibleBw >= 70;
                const iconShift = geom.row.resolvedIcon ? 16 : 0;
                const labelX = labelInside ? visibleBx + 10 + iconShift : bx + bw + 12;

                return (
                  <g
                    key={`item-${geom.row.id}`}
                    onMouseEnter={() => hoverStore.set(geom.row.id)}
                    onMouseLeave={() => hoverStore.set(null)}
                  >
                    {/* Selection halo */}
                    {isSelected && (
                      <rect
                        x={bx - 2.5}
                        y={geom.barY - 2.5}
                        width={bw + 5}
                        height={geom.barHeight + 5}
                        rx={rx + 2}
                        fill="none"
                        stroke={isDark ? '#818CF8' : '#4F46E5'}
                        strokeWidth={1.75}
                        opacity={0.85}
                      />
                    )}

                    {/* Draggable main pill */}
                    <g
                      onPointerDown={(e) => startDrag(e, geom, 'move-task')}
                      onClick={(e) => {
                        e.stopPropagation();
                        selectItem(geom.row.id);
                      }}
                      className={isDraggingThis ? 'cursor-grabbing' : 'cursor-grab'}
                    >
                      <rect
                        x={bx}
                        y={geom.barY}
                        width={bw}
                        height={geom.barHeight}
                        rx={rx}
                        ry={rx}
                        fill={swatch.bar}
                        opacity={geom.row.depth >= 2 ? 0.86 : 0.96}
                      />
                      {progressW > 0 && (
                        <rect
                          x={bx}
                          y={geom.barY}
                          width={progressW}
                          height={geom.barHeight}
                          fill={swatch.progress}
                          clipPath={`url(#live-bar-${geom.row.id})`}
                        />
                      )}
                      <rect
                        x={bx + 0.5}
                        y={geom.barY + 0.5}
                        width={Math.max(0, bw - 1)}
                        height={Math.max(0, geom.barHeight - 1)}
                        rx={rx}
                        ry={rx}
                        fill="none"
                        stroke={swatch.border}
                        strokeOpacity={0.35}
                        strokeWidth={1}
                      />
                    </g>

                    {/* Left resize handle */}
                    <rect
                      x={bx - 3}
                      y={geom.barY}
                      width={9}
                      height={geom.barHeight}
                      fill="transparent"
                      className="cursor-ew-resize"
                      onPointerDown={(e) => startDrag(e, geom, 'resize-start')}
                    />

                    {/* Right resize handle */}
                    <rect
                      x={bx + bw - 6}
                      y={geom.barY}
                      width={8}
                      height={geom.barHeight}
                      fill="transparent"
                      className="cursor-ew-resize"
                      onPointerDown={(e) => startDrag(e, geom, 'resize-end')}
                    />

                    {/* Right-edge dependency connector handle (visible on hover/selection) */}
                    {showConnectorDot && (
                      <circle
                        cx={bx + bw + 5}
                        cy={geom.centerY}
                        r={4.5}
                        fill={theme.cardBg}
                        stroke={theme.dependencyLineActive}
                        strokeWidth={1.75}
                        className="cursor-crosshair"
                        onPointerDown={(e) => startLink(e, geom)}
                      >
                        <title>Drag to another task or milestone to link dependency</title>
                      </circle>
                    )}

                    {/* Smart Label + optional bar charm */}
                    {labelInside ? (
                      <>
                        {geom.row.resolvedIcon && (
                          <SvgCharm
                            icon={geom.row.resolvedIcon}
                            x={visibleBx + 8}
                            y={geom.centerY - 6}
                            size={12}
                            color={swatch.textOnBar}
                          />
                        )}
                        <text
                          x={labelX}
                          y={geom.centerY + barTextBaselineOffset}
                          fill={swatch.textOnBar}
                          fontSize={barFontSize}
                          fontWeight={550}
                          className="pointer-events-none"
                        >
                          {geom.labelText}
                        </text>
                        {geom.secondaryLabel && (
                          <text
                            x={bx + bw + 12}
                            y={geom.centerY + 3.5}
                            fill={theme.textMuted}
                            fontSize={isDense ? 10 : 11}
                            fontWeight={450}
                            className="pointer-events-none"
                          >
                            {geom.secondaryLabel}
                          </text>
                        )}
                      </>
                    ) : (
                      <>
                        {geom.row.resolvedIcon && bw >= 24 && (
                          <SvgCharm
                            icon={geom.row.resolvedIcon}
                            x={bx + bw / 2 - (isDense ? 5 : 6)}
                            y={geom.centerY - (isDense ? 5 : 6)}
                            size={isDense ? 10 : 12}
                            color={swatch.textOnBar}
                          />
                        )}
                        <text
                          x={labelX}
                          y={geom.centerY + barTextBaselineOffset}
                          fill={theme.textPrimary}
                          fontSize={barFontSize}
                          fontWeight={500}
                          className="pointer-events-none"
                        >
                          {geom.secondaryLabel
                            ? `${geom.labelText} · ${geom.secondaryLabel}`
                            : geom.labelText}
                        </text>
                      </>
                    )}
                  </g>
                );
              }

              if (geom.kind === 'milestone') {
                const shiftPx =
                  isDraggingThis && drag ? drag.deltaDays * layout.dayWidth : 0;
                const cx = geom.milestoneCx + shiftPx;
                const cy = geom.centerY;
                const s = geom.milestoneSize;

                return (
                  <g
                    key={`item-${geom.row.id}`}
                    onMouseEnter={() => hoverStore.set(geom.row.id)}
                    onMouseLeave={() => hoverStore.set(null)}
                  >
                    <g
                      onPointerDown={(e) => startDrag(e, geom, 'move-milestone')}
                      onClick={(e) => {
                        e.stopPropagation();
                        selectItem(geom.row.id);
                      }}
                      className={isDraggingThis ? 'cursor-grabbing' : 'cursor-grab'}
                    >
                      {isSelected && (
                        <rect
                          x={cx - (s + 6) / 2}
                          y={cy - (s + 6) / 2}
                          width={s + 6}
                          height={s + 6}
                          rx={3.5}
                          fill="none"
                          stroke={isDark ? '#818CF8' : '#4F46E5'}
                          strokeWidth={1.75}
                          transform={`rotate(45 ${cx} ${cy})`}
                        />
                      )}
                      <rect
                        x={cx - s / 2}
                        y={cy - s / 2}
                        width={s}
                        height={s}
                        rx={2.5}
                        fill={swatch.bar}
                        stroke={theme.milestoneHalo}
                        strokeWidth={2}
                        transform={`rotate(45 ${cx} ${cy})`}
                      />
                    </g>

                    {showConnectorDot && (
                      <circle
                        cx={cx + s * 0.72 + 5}
                        cy={cy}
                        r={4}
                        fill={theme.cardBg}
                        stroke={theme.dependencyLineActive}
                        strokeWidth={1.75}
                        className="cursor-crosshair"
                        onPointerDown={(e) => startLink(e, geom)}
                      >
                        <title>Drag to another task or milestone to link dependency</title>
                      </circle>
                    )}

                    <text
                      x={cx + s * 0.85 + 9}
                      y={cy + 4}
                      fill={theme.textPrimary}
                      fontSize={11.5}
                      fontWeight={600}
                      className="pointer-events-none"
                    >
                      {geom.secondaryLabel
                        ? `${geom.labelText} · ${geom.secondaryLabel}`
                        : geom.labelText}
                    </text>
                  </g>
                );
              }

              return null;
            })}

            {/* Live dashed preview line while connecting two items */}
            {linkSession && (
              <g className="pointer-events-none">
                <line
                  x1={linkSession.startX}
                  y1={linkSession.startY}
                  x2={linkSession.cursorX}
                  y2={linkSession.cursorY}
                  stroke={theme.dependencyLineActive}
                  strokeWidth={2}
                  strokeDasharray="4 3"
                />
                <circle
                  cx={linkSession.cursorX}
                  cy={linkSession.cursorY}
                  r={4}
                  fill={theme.dependencyLineActive}
                />
              </g>
            )}

            {/* Today vertical indicator */}
            {layout.todayX !== null &&
              layout.todayX >= visMinX - 10 &&
              layout.todayX <= visMaxX + 10 && (
                <line
                  x1={layout.todayX}
                  y1={svgOffsetY}
                  x2={layout.todayX}
                  y2={svgOffsetY + svgH}
                  stroke={theme.todayLine}
                  strokeWidth={1.5}
                  strokeDasharray="4 3"
                  className="pointer-events-none"
                />
              )}
          </svg>
        </div>
      </div>

      {/* Bottom Timeline Pan Scrubber Bar (aligned with TaskSidebar footer) */}
      {(() => {
        const maxScrollLeft = Math.max(0, layout.timelineWidth - viewport.width);
        const canPan = maxScrollLeft > 8;
        const thumbWidthPct = Math.min(100, Math.max(4, (viewport.width / layout.timelineWidth) * 100));
        const thumbLeftPct =
          maxScrollLeft > 0 ? (clampedScrollLeft / maxScrollLeft) * (100 - thumbWidthPct) : 0;
        const todayPct =
          layout.todayX !== null
            ? Math.max(0, Math.min(100, (layout.todayX / layout.timelineWidth) * 100))
            : null;
        const visStartDay = Math.floor(layout.startDay + clampedScrollLeft / layout.dayWidth);
        const visEndDay = Math.min(
          layout.endDay - 1,
          Math.max(
            visStartDay,
            Math.floor(layout.startDay + (clampedScrollLeft + viewport.width) / layout.dayWidth),
          ),
        );
        const fmtBound = layout.spansMultipleYears ? formatShortDateWithYear : formatShortDate;
        const visWindowLabel = `${fmtBound(epochDayToIso(visStartDay))} – ${fmtBound(epochDayToIso(visEndDay))}`;

        return (
          <div
            className="shrink-0 h-11 px-3 border-t flex items-center gap-2.5"
            style={{
              backgroundColor: theme.headerBg,
              borderColor: theme.divider,
            }}
          >
            <button
              type="button"
              disabled={!canPan || clampedScrollLeft <= 1}
              aria-label="Pan timeline left"
              title="Pan left (Shift+click to jump to start)"
              onClick={(e) =>
                setHorizontalScroll(
                  e.shiftKey ? 0 : clampedScrollLeft - Math.round(viewport.width * 0.65),
                )
              }
              className={`p-1 rounded-md border transition-colors shrink-0 ${
                !canPan || clampedScrollLeft <= 1
                  ? 'opacity-30 cursor-not-allowed border-transparent'
                  : isDark
                    ? 'border-[#252D3C] hover:bg-white/[0.07] text-zinc-300 cursor-pointer'
                    : 'border-zinc-200 hover:bg-zinc-200/70 text-zinc-700 cursor-pointer'
              }`}
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>

            <span
              className="text-[10.5px] tabular-nums shrink-0 opacity-65 hidden sm:inline"
              style={{ color: theme.textMuted }}
            >
              {fmtBound(epochDayToIso(layout.startDay))}
            </span>

            {/* Interactive full-span scrubber track */}
            <div
              ref={scrubberTrackRef}
              role="slider"
              aria-label="Timeline horizontal pan scrubber"
              aria-valuemin={0}
              aria-valuemax={Math.round(maxScrollLeft)}
              aria-valuenow={Math.round(clampedScrollLeft)}
              onPointerDown={handleScrubberPointerDown}
              title="Click or drag to pan across the full timeline (or drag canvas / Shift+scroll / ← →)"
              className={`flex-1 h-4 rounded-full relative overflow-hidden ${
                canPan ? 'cursor-pointer' : 'opacity-50'
              }`}
              style={{
                backgroundColor: isDark ? '#090B0E' : '#E5E7EB',
              }}
            >
              {todayPct !== null && (
                <span
                  className="absolute top-0 bottom-0 w-0.5 pointer-events-none z-10"
                  style={{
                    left: `${todayPct}%`,
                    backgroundColor: theme.todayLine,
                    opacity: 0.75,
                  }}
                />
              )}
              <div
                className={`absolute top-0.5 bottom-0.5 rounded-full transition-colors ${
                  isPanning ? 'cursor-grabbing' : canPan ? 'cursor-grab' : ''
                }`}
                style={{
                  left: `${thumbLeftPct}%`,
                  width: `${thumbWidthPct}%`,
                  minWidth: 28,
                  backgroundColor: isDark
                    ? isPanning
                      ? '#818CF8'
                      : '#475569'
                    : isPanning
                      ? '#4F46E5'
                      : '#94A3B8',
                }}
              />
            </div>

            <span
              className="text-[10.5px] tabular-nums shrink-0 opacity-65 hidden sm:inline"
              style={{ color: theme.textMuted }}
            >
              {fmtBound(epochDayToIso(Math.max(layout.startDay, layout.endDay - 1)))}
            </span>

            <button
              type="button"
              disabled={!canPan || clampedScrollLeft >= maxScrollLeft - 1}
              aria-label="Pan timeline right"
              title="Pan right (Shift+click to jump to end)"
              onClick={(e) =>
                setHorizontalScroll(
                  e.shiftKey ? maxScrollLeft : clampedScrollLeft + Math.round(viewport.width * 0.65),
                )
              }
              className={`p-1 rounded-md border transition-colors shrink-0 ${
                !canPan || clampedScrollLeft >= maxScrollLeft - 1
                  ? 'opacity-30 cursor-not-allowed border-transparent'
                  : isDark
                    ? 'border-[#252D3C] hover:bg-white/[0.07] text-zinc-300 cursor-pointer'
                    : 'border-zinc-200 hover:bg-zinc-200/70 text-zinc-700 cursor-pointer'
              }`}
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>

            <span
              className="text-[10.5px] font-medium tabular-nums shrink-0 hidden md:inline px-2 py-0.5 rounded-md border"
              style={{
                borderColor: theme.gridLine,
                backgroundColor: theme.cardBg,
                color: theme.textSecondary,
              }}
            >
              {visWindowLabel}
            </span>
          </div>
        );
      })()}

      {/* Floating drag HUD pill */}
      {drag && dragTooltip && (
        <div
          className={`fixed z-50 pointer-events-none px-2.5 py-1 rounded-full text-[11px] font-semibold tabular-nums shadow-lg border ${
            isDark
              ? 'bg-[#181D27] border-[#2E3749] text-zinc-100'
              : 'bg-zinc-900 border-zinc-800 text-white'
          }`}
          style={{
            left: drag.pointerX + 14,
            top: drag.pointerY - 34,
          }}
        >
          {dragTooltip}
        </div>
      )}
    </div>
  );
});
