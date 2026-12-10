import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import {
  Activity,
  AlertTriangle,
  AreaChart,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Download,
  Image as ImageIcon,
  Layers,
  Target,
} from 'lucide-react';
import { CharmIcon } from '@/components/CharmIcon';
import {
  epochDayToIso,
  formatDateRange,
  formatMediumDate,
  formatShortDate,
  formatShortDateWithYear,
  type AxisTick,
} from '@/core/dates';
import { downloadSvgAsPng, downloadTextFile } from '@/core/export';
import type { ChartLayout } from '@/core/layout';
import {
  computeYAxisTicks,
  getEventsInPeriod,
  getTopOverlapBuckets,
  renderOverlapSvg,
  type OverlapAnalysis,
  type OverlapBucket,
  type OverlapGranularity,
  type OverlapMetric,
} from '@/core/overlap';
import { getSwatch, THEME_TOKENS } from '@/core/themes';
import { useGanttStore } from '@/store/useGanttStore';

interface OverlapTimelineViewProps {
  layout: ChartLayout;
  analysis: OverlapAnalysis;
  sidebarWidth: number;
  onStartSidebarResize: (e: React.PointerEvent) => void;
  scrollRef: RefObject<HTMLDivElement | null>;
}

const X_OVERSCAN_PX = 360;
const Y_AXIS_WIDTH = 52;
const PLOT_PADDING_TOP = 24;
const PLOT_PADDING_BOTTOM = 14;
const INITIAL_EVENT_CAP = 150;

function sliceTicksByDayRange(
  ticks: AxisTick[],
  minDay: number,
  maxDay: number,
): AxisTick[] {
  const n = ticks.length;
  if (n === 0) return [];
  let lo = 0;
  let hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (ticks[mid].endDay <= minDay) lo = mid + 1;
    else hi = mid;
  }
  const start = lo;
  hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (ticks[mid].startDay < maxDay) lo = mid + 1;
    else hi = mid;
  }
  return ticks.slice(start, lo);
}

function sliceBucketsByDayRange(
  buckets: OverlapBucket[],
  minDay: number,
  maxDay: number,
): OverlapBucket[] {
  const n = buckets.length;
  if (n === 0) return [];
  let lo = 0;
  let hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (buckets[mid].endDay <= minDay) lo = mid + 1;
    else hi = mid;
  }
  const start = lo;
  hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (buckets[mid].startDay < maxDay) lo = mid + 1;
    else hi = mid;
  }
  return buckets.slice(start, lo);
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

function slugifyTitle(title: string): string {
  const clean = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || 'timeline';
}

const GRANULARITY_OPTIONS: { id: OverlapGranularity; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'day', label: 'Day' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'quarter', label: 'Quarter' },
  { id: 'year', label: 'Year' },
];

export const OverlapTimelineView = memo(function OverlapTimelineView({
  layout,
  analysis,
  sidebarWidth,
  onStartSidebarResize,
  scrollRef,
}: OverlapTimelineViewProps) {
  const {
    project,
    selectedId,
    selectItem,
    overlapOptions,
    updateOverlapOptions,
  } = useGanttStore();

  const { settings } = project;
  const theme = THEME_TOKENS[settings.theme];
  const isDark = settings.theme === 'dark';

  const {
    granularity,
    metric,
    chartStyle,
    stacked,
    includeMilestones,
    threshold,
  } = overlapOptions;

  const headerScrollRef = useRef<HTMLDivElement>(null);
  const scrubberTrackRef = useRef<HTMLDivElement>(null);
  const chartContainerRef = useRef<HTMLDivElement>(null);

  const [viewport, setViewport] = useState({ width: 960, height: 420 });
  const [scrollLeft, setScrollLeft] = useState(0);
  const [isPanning, setIsPanning] = useState(false);
  const [pinnedBucketIdx, setPinnedBucketIdx] = useState<number | null>(null);
  const [hoveredBucketIdx, setHoveredBucketIdx] = useState<number | null>(null);
  const [hoverPos, setHoverPos] = useState<{ x: number; y: number } | null>(null);
  const [showAllPeriodEvents, setShowAllPeriodEvents] = useState(false);
  const [pngBusy, setPngBusy] = useState(false);

  const pendingScrollLeftRef = useRef(0);
  const scrollLeftRafRef = useRef<number | null>(null);

  // Clear pinned bucket if bucket array shrinks or granularity changes
  useEffect(() => {
    setPinnedBucketIdx(null);
    setShowAllPeriodEvents(false);
  }, [analysis.granularity, analysis.startDay, analysis.endDay, metric]);

  const setHorizontalScroll = useCallback(
    (nextLeft: number) => {
      const el = scrollRef.current;
      const maxLeft = Math.max(0, layout.timelineWidth - viewport.width);
      const clamped = Math.max(0, Math.min(maxLeft, nextLeft));
      if (el) el.scrollLeft = clamped;
      if (headerScrollRef.current) headerScrollRef.current.scrollLeft = clamped;
      pendingScrollLeftRef.current = clamped;
      setScrollLeft(clamped);
    },
    [scrollRef, layout.timelineWidth, viewport.width],
  );

  // Measure chart viewport width & height
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth || 960;
      const h = el.clientHeight || 420;
      setViewport((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
      if (el.scrollLeft !== pendingScrollLeftRef.current) {
        pendingScrollLeftRef.current = el.scrollLeft;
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
  }, [scrollRef]);

  useEffect(
    () => () => {
      if (scrollLeftRafRef.current !== null) {
        cancelAnimationFrame(scrollLeftRafRef.current);
      }
    },
    [],
  );

  // Keyboard arrow horizontal panning
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const el = scrollRef.current;
        if (!el) return;
        e.preventDefault();
        const step = Math.max(120, Math.round(viewport.width * (e.shiftKey ? 0.85 : 0.25)));
        setHorizontalScroll(el.scrollLeft + (e.key === 'ArrowRight' ? step : -step));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [scrollRef, viewport.width, setHorizontalScroll]);

  // Shift+Wheel on chart body OR plain wheel on axis header pans horizontally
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

  const handleBodyScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const nextLeft = el.scrollLeft;
    if (headerScrollRef.current) headerScrollRef.current.scrollLeft = nextLeft;
    pendingScrollLeftRef.current = nextLeft;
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
  };

  const startHeaderPan = (e: React.PointerEvent) => {
    const el = scrollRef.current;
    if (!el) return;
    const originX = e.clientX;
    const originScrollLeft = el.scrollLeft;
    setIsPanning(true);

    const onMove = (ev: PointerEvent) => {
      setHorizontalScroll(originScrollLeft - (ev.clientX - originX));
    };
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

  const handleScrubberPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const track = scrubberTrackRef.current;
    if (!track) return;
    e.preventDefault();
    const maxLeft = Math.max(0, layout.timelineWidth - viewport.width);
    if (maxLeft <= 0) return;

    const scrubTo = (clientX: number) => {
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      setHorizontalScroll(ratio * layout.timelineWidth - viewport.width / 2);
    };

    scrubTo(e.clientX);
    setIsPanning(true);

    const onMove = (ev: PointerEvent) => scrubTo(ev.clientX);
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

  const getBucketValue = useCallback(
    (b: OverlapBucket) => (metric === 'peak' ? b.peakConcurrent : b.activeCount),
    [metric],
  );

  // Peak bucket for current metric
  const topBuckets = useMemo(
    () => getTopOverlapBuckets(analysis.buckets, metric, 5),
    [analysis.buckets, metric],
  );

  const defaultBucketIdx = topBuckets.length > 0 ? topBuckets[0].index : null;
  const activeBucketIdx =
    pinnedBucketIdx !== null && pinnedBucketIdx < analysis.buckets.length
      ? pinnedBucketIdx
      : defaultBucketIdx;
  const activeBucket =
    activeBucketIdx !== null ? (analysis.buckets[activeBucketIdx] ?? null) : null;
  const hoveredBucket =
    hoveredBucketIdx !== null ? (analysis.buckets[hoveredBucketIdx] ?? null) : null;

  // Compute events overlapping the active/inspected period
  const periodEvents = useMemo(() => {
    if (!activeBucket) return [];
    if (metric === 'peak' && analysis.granularity !== 'day') {
      // Show events active on the peak day inside the bucket, or all events in period
      return getEventsInPeriod(
        analysis.events,
        activeBucket.peakDay,
        activeBucket.peakDay + 1,
      );
    }
    return getEventsInPeriod(
      analysis.events,
      activeBucket.startDay,
      activeBucket.endDay,
    );
  }, [activeBucket, analysis.events, analysis.granularity, metric]);

  const jumpToBucket = useCallback(
    (bucket: OverlapBucket) => {
      setPinnedBucketIdx(bucket.index);
      setShowAllPeriodEvents(false);
      const centerDay = (bucket.startDay + bucket.endDay) / 2;
      const centerX = (centerDay - layout.startDay) * layout.dayWidth;
      setHorizontalScroll(centerX - viewport.width / 2);
    },
    [layout.startDay, layout.dayWidth, viewport.width, setHorizontalScroll],
  );

  // Horizontal virtualization window
  const clampedScrollLeft = Math.min(
    scrollLeft,
    Math.max(0, layout.timelineWidth - viewport.width),
  );
  const svgOffsetX = Math.max(0, Math.floor(clampedScrollLeft - X_OVERSCAN_PX));
  const svgW = Math.max(
    1,
    Math.min(layout.timelineWidth - svgOffsetX, Math.ceil(viewport.width + X_OVERSCAN_PX * 2)),
  );
  const visMinX = svgOffsetX;
  const visMaxX = svgOffsetX + svgW;
  const visMinDay = layout.startDay + visMinX / layout.dayWidth;
  const visMaxDay = layout.startDay + visMaxX / layout.dayWidth;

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
  const visibleBuckets = useMemo(
    () => sliceBucketsByDayRange(analysis.buckets, visMinDay, visMaxDay),
    [analysis.buckets, visMinDay, visMaxDay],
  );

  // Y-axis scaling
  const rawMaxVal = Math.max(
    metric === 'peak' ? analysis.summary.maxPeakBucket : analysis.summary.maxTotalBucket,
    threshold ?? 0,
  );
  const { maxY, ticks: yTicks } = useMemo(() => computeYAxisTicks(rawMaxVal, 5), [rawMaxVal]);

  const svgPlotHeight = Math.max(220, viewport.height);
  const innerPlotH = Math.max(120, svgPlotHeight - PLOT_PADDING_TOP - PLOT_PADDING_BOTTOM);
  const baselineY = PLOT_PADDING_TOP + innerPlotH;
  const valToY = useCallback(
    (v: number) => baselineY - (v / Math.max(1, maxY)) * innerPlotH,
    [baselineY, maxY, innerPlotH],
  );

  const primarySwatch = getSwatch(settings.palette, 'indigo', settings.theme);
  const alertSwatch = getSwatch(settings.palette, 'rose', settings.theme);

  // Build step-area geometry for visible buckets when chartStyle === 'area'
  const areaGeometry = useMemo(() => {
    if (chartStyle !== 'area' || visibleBuckets.length === 0) return null;

    if (!stacked || analysis.categories.length === 0) {
      const pts: string[] = [];
      for (const b of visibleBuckets) {
        const x1 = (b.startDay - layout.startDay) * layout.dayWidth;
        const x2 = (b.endDay - layout.startDay) * layout.dayWidth;
        const y = valToY(getBucketValue(b));
        pts.push(`${x1.toFixed(1)},${y.toFixed(1)}`);
        pts.push(`${x2.toFixed(1)},${y.toFixed(1)}`);
      }
      const firstX = (visibleBuckets[0].startDay - layout.startDay) * layout.dayWidth;
      const lastX =
        (visibleBuckets[visibleBuckets.length - 1].endDay - layout.startDay) * layout.dayWidth;
      return {
        mode: 'single' as const,
        linePoints: pts.join(' '),
        areaPoints: `${firstX.toFixed(1)},${baselineY.toFixed(1)} ${pts.join(' ')} ${lastX.toFixed(1)},${baselineY.toFixed(1)}`,
      };
    }

    // Stacked step-area bands (one polygon per category, bottom to top)
    const numCats = analysis.categories.length;
    const catIdxByLabel = new Map<string, number>();
    for (let c = 0; c < numCats; c++) {
      catIdxByLabel.set(analysis.categories[c].label, c);
    }

    const cumulativeBottom = new Float64Array(visibleBuckets.length);
    const layers: Array<{ key: string; fill: string; polygon: string; topLine: string }> = [];

    for (let c = 0; c < numCats; c++) {
      const cat = analysis.categories[c];
      const topPts: string[] = [];
      const bottomPts: string[] = [];
      let hasAny = false;

      for (let i = 0; i < visibleBuckets.length; i++) {
        const b = visibleBuckets[i];
        const slices = metric === 'peak' ? b.peakBreakdown : b.activeBreakdown;
        let count = 0;
        for (const sl of slices) {
          if (catIdxByLabel.get(sl.category) === c) {
            count = sl.count;
            break;
          }
        }
        if (count > 0) hasAny = true;
        const prevCum = cumulativeBottom[i];
        const nextCum = prevCum + count;
        cumulativeBottom[i] = nextCum;

        const x1 = (b.startDay - layout.startDay) * layout.dayWidth;
        const x2 = (b.endDay - layout.startDay) * layout.dayWidth;
        const yTop = valToY(nextCum);
        const yBot = valToY(prevCum);

        topPts.push(`${x1.toFixed(1)},${yTop.toFixed(1)}`);
        topPts.push(`${x2.toFixed(1)},${yTop.toFixed(1)}`);
        bottomPts.push(`${x1.toFixed(1)},${yBot.toFixed(1)}`);
        bottomPts.push(`${x2.toFixed(1)},${yBot.toFixed(1)}`);
      }

      if (hasAny) {
        const sw = getSwatch(settings.palette, cat.color, settings.theme);
        layers.push({
          key: cat.key,
          fill: sw.bar,
          topLine: topPts.join(' '),
          polygon: `${topPts.join(' ')} ${bottomPts.reverse().join(' ')}`,
        });
      }
    }

    return {
      mode: 'stacked' as const,
      layers,
    };
  }, [
    chartStyle,
    visibleBuckets,
    stacked,
    analysis.categories,
    layout.startDay,
    layout.dayWidth,
    valToY,
    getBucketValue,
    baselineY,
    metric,
    settings.palette,
    settings.theme,
  ]);

  const buildOverlapSvg = useCallback(
    () =>
      renderOverlapSvg(project, analysis, {
        metric,
        chartStyle,
        stacked,
        threshold,
        themeTokens: theme,
        getBarColor: (c) => getSwatch(settings.palette, c, settings.theme).bar,
        primaryBarColor: primarySwatch.bar,
        alertBarColor: alertSwatch.bar,
        todayXRatio:
          layout.todayX !== null && layout.timelineWidth > 0
            ? layout.todayX / layout.timelineWidth
            : null,
      }),
    [
      project,
      analysis,
      metric,
      chartStyle,
      stacked,
      threshold,
      theme,
      settings.palette,
      settings.theme,
      primarySwatch.bar,
      alertSwatch.bar,
      layout.todayX,
      layout.timelineWidth,
    ],
  );

  const handleDownloadSvg = () => {
    downloadTextFile(
      buildOverlapSvg(),
      `${slugifyTitle(project.title)}-overlap.svg`,
      'image/svg+xml;charset=utf-8',
    );
  };

  const handleDownloadPng = async () => {
    if (pngBusy) return;
    setPngBusy(true);
    try {
      await downloadSvgAsPng(
        buildOverlapSvg(),
        `${slugifyTitle(project.title)}-overlap@2x.png`,
        2,
      );
    } finally {
      setPngBusy(false);
    }
  };

  const btnCls = isDark
    ? 'border-[#252D3C] bg-[#0F1218] text-zinc-300 hover:text-white hover:bg-white/[0.06]'
    : 'border-zinc-200 bg-white text-zinc-600 hover:text-zinc-950 hover:bg-zinc-50';

  const activeBtnCls = isDark
    ? 'border-indigo-400/50 bg-indigo-500/20 text-indigo-200'
    : 'border-indigo-300 bg-indigo-50 text-indigo-700';

  const thresholdExceededCount = useMemo(() => {
    if (threshold === null || threshold <= 0) return 0;
    let count = 0;
    for (const b of analysis.buckets) {
      if (getBucketValue(b) > threshold) count++;
    }
    return count;
  }, [analysis.buckets, threshold, getBucketValue]);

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

  const displayedEvents = showAllPeriodEvents
    ? periodEvents
    : periodEvents.slice(0, INITIAL_EVENT_CAP);
  const hiddenEventCount = periodEvents.length - displayedEvents.length;

  return (
    <div
      className="flex-1 min-h-0 flex overflow-hidden relative select-none"
      style={{ backgroundColor: theme.cardBg, color: theme.textPrimary }}
      aria-label="Overlap timeline view"
    >
      {/* Left Sidebar: Selected Period Overlapping Events & Peak Periods */}
      <aside
        className="shrink-0 flex flex-col border-r overflow-hidden"
        style={{
          width: sidebarWidth,
          backgroundColor: theme.sidebarBg,
          borderColor: theme.divider,
        }}
      >
        {/* Sidebar Header */}
        <div
          className="px-3.5 py-2.5 border-b shrink-0 space-y-2"
          style={{
            backgroundColor: theme.headerBg,
            borderColor: theme.divider,
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <Activity className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
              <span className="text-[11px] font-semibold uppercase tracking-wider opacity-75 truncate">
                Overlapping Events
              </span>
            </div>
            {topBuckets[0] && activeBucket && activeBucket.index !== topBuckets[0].index && (
              <button
                type="button"
                onClick={() => jumpToBucket(topBuckets[0])}
                className="text-[10.5px] font-medium text-indigo-500 hover:underline cursor-pointer shrink-0"
              >
                Jump to peak
              </button>
            )}
          </div>

          {activeBucket ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate">{activeBucket.label}</div>
                  {metric === 'peak' && analysis.granularity !== 'day' && (
                    <div className="text-[10.5px] opacity-60 tabular-nums">
                      Peak day: {formatMediumDate(epochDayToIso(activeBucket.peakDay))}
                    </div>
                  )}
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums shrink-0 ${
                    threshold !== null && getBucketValue(activeBucket) > threshold
                      ? isDark
                        ? 'bg-rose-500/20 text-rose-300 border border-rose-500/35'
                        : 'bg-rose-50 text-rose-700 border border-rose-200'
                      : isDark
                        ? 'bg-indigo-500/20 text-indigo-200 border border-indigo-400/30'
                        : 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                  }`}
                >
                  {periodEvents.length} {periodEvents.length === 1 ? 'event' : 'events'}
                </span>
              </div>

              {/* Breakdown chips for active bucket */}
              {(metric === 'peak'
                ? activeBucket.peakBreakdown
                : activeBucket.activeBreakdown
              ).length > 1 && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {(metric === 'peak'
                    ? activeBucket.peakBreakdown
                    : activeBucket.activeBreakdown
                  ).map((sl) => {
                    const sw = getSwatch(settings.palette, sl.color, settings.theme);
                    return (
                      <span
                        key={sl.category}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium border tabular-nums"
                        style={{
                          borderColor: theme.divider,
                          backgroundColor: theme.cardBg,
                          color: theme.textSecondary,
                        }}
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: sw.bar }}
                        />
                        <span className="max-w-24 truncate">{sl.category}</span>
                        <span className="font-semibold opacity-90">{sl.count}</span>
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="text-xs opacity-60">No events in current time range.</div>
          )}
        </div>

        {/* Scrollable Event List for Selected Period */}
        <div className="flex-1 min-h-0 overflow-y-auto divide-y" style={{ borderColor: theme.gridLine }}>
          {displayedEvents.length === 0 ? (
            <div className="p-6 text-center text-xs opacity-55">
              {analysis.summary.totalEvents === 0
                ? 'No matching events in this view. Adjust filters or add tasks.'
                : 'No overlapping events during this period. Click any bar on the timeline to inspect its events.'}
            </div>
          ) : (
            <>
              {displayedEvents.map((ev) => {
                const sw = getSwatch(settings.palette, ev.color, settings.theme);
                const isSelected = selectedId === ev.id;
                return (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => selectItem(ev.id)}
                    className="w-full text-left px-3.5 py-2 transition-colors cursor-pointer flex items-start gap-2.5"
                    style={{
                      backgroundColor: isSelected ? theme.rowSelectedBg : undefined,
                      borderColor: theme.gridLine,
                    }}
                  >
                    <div className="mt-0.5 shrink-0 flex items-center justify-center w-4 h-4">
                      {ev.icon ? (
                        <CharmIcon icon={ev.icon} size={13} color={sw.bar} />
                      ) : ev.type === 'milestone' ? (
                        <span
                          className="w-2.5 h-2.5 rotate-45 inline-block rounded-[1px]"
                          style={{ backgroundColor: sw.bar }}
                        />
                      ) : (
                        <span
                          className="w-2.5 h-2.5 rounded-full inline-block"
                          style={{ backgroundColor: sw.bar }}
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium truncate leading-snug">
                        {ev.name}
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
                        {ev.category && (
                          <>
                            <span>·</span>
                            <span className="truncate">{ev.category}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
              {hiddenEventCount > 0 && (
                <div className="p-2.5 text-center">
                  <button
                    type="button"
                    onClick={() => setShowAllPeriodEvents(true)}
                    className="text-xs font-medium text-indigo-500 hover:underline cursor-pointer"
                  >
                    Show {hiddenEventCount.toLocaleString()} more overlapping events
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* Bottom Top Peak Periods Quick-Jump List */}
        {topBuckets.length > 0 && (
          <div
            className="shrink-0 border-t px-3.5 py-2.5 space-y-1.5"
            style={{
              backgroundColor: theme.headerBg,
              borderColor: theme.divider,
            }}
          >
            <div className="text-[10px] font-semibold uppercase tracking-wider opacity-55">
              Busiest Periods ({analysis.granularity})
            </div>
            <div className="space-y-0.5">
              {topBuckets.map((b) => {
                const v = getBucketValue(b);
                const isActive = activeBucket?.index === b.index;
                const overLimit = threshold !== null && v > threshold;
                return (
                  <button
                    key={b.index}
                    type="button"
                    onClick={() => jumpToBucket(b)}
                    className={`w-full flex items-center justify-between gap-2 px-2 py-1 rounded-md text-[11px] transition-colors cursor-pointer ${
                      isActive
                        ? isDark
                          ? 'bg-indigo-500/20 text-indigo-200 font-semibold'
                          : 'bg-indigo-50 text-indigo-700 font-semibold'
                        : isDark
                          ? 'hover:bg-white/[0.05] text-zinc-300'
                          : 'hover:bg-zinc-100 text-zinc-700'
                    }`}
                  >
                    <span className="truncate">{b.label}</span>
                    <span
                      className={`tabular-nums font-semibold shrink-0 ${
                        overLimit ? 'text-rose-500' : ''
                      }`}
                    >
                      {v}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </aside>

      {/* Resizable sidebar splitter */}
      <div
        onPointerDown={onStartSidebarResize}
        title="Drag to resize sidebar"
        className="w-1 -ml-0.5 cursor-col-resize hover:bg-indigo-500/40 active:bg-indigo-500/60 transition-colors z-10 shrink-0"
      />

      {/* Right Main Pane: Controls + Y-Axis + Virtualized Overlap Chart + Scrubber */}
      <div className="flex-1 min-w-0 flex flex-col overflow-hidden relative">
        {/* Controls & KPI Toolbar */}
        <div
          className="shrink-0 border-b px-4 py-2 flex flex-wrap items-center justify-between gap-2"
          style={{
            backgroundColor: theme.headerBg,
            borderColor: theme.divider,
          }}
        >
          {/* KPIs */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!topBuckets[0]}
              onClick={() => topBuckets[0] && jumpToBucket(topBuckets[0])}
              title="Jump to peak overlap period"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs transition-colors ${
                topBuckets[0] ? `${btnCls} cursor-pointer` : 'opacity-50 border-transparent'
              }`}
            >
              <Target className="w-3.5 h-3.5 text-indigo-500" />
              <span className="opacity-65">Peak:</span>
              <span className="font-bold tabular-nums">{analysis.summary.peakConcurrent}</span>
              {analysis.summary.peakDateIso && (
                <span className="text-[11px] opacity-60 tabular-nums hidden sm:inline">
                  ({formatShortDate(analysis.summary.peakDateIso)})
                </span>
              )}
            </button>

            <div
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs tabular-nums"
              style={{ borderColor: theme.divider, backgroundColor: theme.cardBg }}
            >
              <span className="opacity-65">Avg:</span>
              <span className="font-semibold">
                {analysis.summary.avgDailyConcurrent.toFixed(1)}/d
              </span>
            </div>

            <div
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs tabular-nums"
              style={{ borderColor: theme.divider, backgroundColor: theme.cardBg }}
              title="Days with 2 or more overlapping events"
            >
              <span className="opacity-65">Overlap days:</span>
              <span className="font-semibold">{analysis.summary.overlapDays}</span>
            </div>

            {thresholdExceededCount > 0 && (
              <div
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-medium tabular-nums ${
                  isDark
                    ? 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                    : 'bg-rose-50 border-rose-200 text-rose-700'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>
                  {thresholdExceededCount} over limit
                </span>
              </div>
            )}
          </div>

          {/* Chart Configuration Controls */}
          <div className="flex flex-wrap items-center gap-1.5">
            {/* Period / Bucket Granularity */}
            <div className="inline-flex items-center gap-1">
              <label
                htmlFor="pg-overlap-granularity"
                className="text-[11px] opacity-65 font-medium"
              >
                Period
              </label>
              <select
                id="pg-overlap-granularity"
                aria-label="Overlap time period"
                value={granularity}
                onChange={(e) =>
                  updateOverlapOptions({ granularity: e.target.value as OverlapGranularity })
                }
                className={`rounded-lg border px-2 py-1 text-xs font-medium cursor-pointer focus:outline-none ${btnCls}`}
              >
                {GRANULARITY_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.id === 'auto'
                      ? `Auto (${analysis.granularity})`
                      : opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Metric toggle (Peak concurrent vs Total in period) */}
            <div
              className={`inline-flex items-center p-0.5 rounded-lg border ${
                isDark ? 'bg-[#090B0E] border-[#252D3C]' : 'bg-zinc-100/80 border-zinc-200'
              }`}
              role="group"
              aria-label="Overlap metric"
            >
              {(
                [
                  ['peak', 'Peak Concurrent', 'Highest simultaneous events on any day in the period'],
                  ['total', 'Total in Period', 'Total distinct events active at any point in the period'],
                ] as [OverlapMetric, string, string][]
              ).map(([m, label, tip]) => {
                const active = metric === m;
                return (
                  <button
                    key={m}
                    type="button"
                    title={tip}
                    onClick={() => updateOverlapOptions({ metric: m })}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                      active
                        ? isDark
                          ? 'bg-[#1D2432] text-white shadow-xs'
                          : 'bg-white text-zinc-900 shadow-xs'
                        : isDark
                          ? 'text-zinc-400 hover:text-zinc-200'
                          : 'text-zinc-500 hover:text-zinc-900'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {/* Chart Style: Bars vs Area */}
            <div
              className={`inline-flex items-center p-0.5 rounded-lg border ${
                isDark ? 'bg-[#090B0E] border-[#252D3C]' : 'bg-zinc-100/80 border-zinc-200'
              }`}
              role="group"
              aria-label="Chart style"
            >
              <button
                type="button"
                aria-label="Bar chart"
                title="Bar chart"
                onClick={() => updateOverlapOptions({ chartStyle: 'bars' })}
                className={`p-1 rounded-md transition-colors cursor-pointer ${
                  chartStyle === 'bars'
                    ? isDark
                      ? 'bg-[#1D2432] text-white shadow-xs'
                      : 'bg-white text-zinc-900 shadow-xs'
                    : isDark
                      ? 'text-zinc-400 hover:text-zinc-200'
                      : 'text-zinc-500 hover:text-zinc-900'
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Area chart"
                title="Step area chart"
                onClick={() => updateOverlapOptions({ chartStyle: 'area' })}
                className={`p-1 rounded-md transition-colors cursor-pointer ${
                  chartStyle === 'area'
                    ? isDark
                      ? 'bg-[#1D2432] text-white shadow-xs'
                      : 'bg-white text-zinc-900 shadow-xs'
                    : isDark
                      ? 'text-zinc-400 hover:text-zinc-200'
                      : 'text-zinc-500 hover:text-zinc-900'
                }`}
              >
                <AreaChart className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Stack by category toggle */}
            <button
              type="button"
              onClick={() => updateOverlapOptions({ stacked: !stacked })}
              title={`Stack counts by ${analysis.categoryFieldLabel}`}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer ${
                stacked ? activeBtnCls : btnCls
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Stack</span>
            </button>

            {/* Include milestones checkbox */}
            <label
              className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[11px] font-medium cursor-pointer ${btnCls}`}
              title="Include single-day milestones in overlap counts"
            >
              <input
                type="checkbox"
                checked={includeMilestones}
                onChange={(e) =>
                  updateOverlapOptions({ includeMilestones: e.target.checked })
                }
                className="accent-indigo-600 w-3 h-3 cursor-pointer"
              />
              <span>Milestones</span>
            </label>

            {/* Optional Threshold / Capacity Limit */}
            <div className="inline-flex items-center gap-1">
              <label
                htmlFor="pg-overlap-threshold"
                className="text-[11px] opacity-65 font-medium"
              >
                Limit
              </label>
              <input
                id="pg-overlap-threshold"
                type="number"
                min={1}
                step={1}
                aria-label="Overlap threshold"
                placeholder="—"
                value={threshold ?? ''}
                onChange={(e) => {
                  const raw = e.target.value.trim();
                  if (!raw) {
                    updateOverlapOptions({ threshold: null });
                    return;
                  }
                  const n = Math.floor(Number(raw));
                  updateOverlapOptions({ threshold: Number.isFinite(n) && n > 0 ? n : null });
                }}
                className={`w-14 rounded-lg border px-2 py-1 text-xs tabular-nums focus:outline-none ${
                  isDark
                    ? 'bg-[#090B0E] border-[#252D3C] text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-400'
                    : 'bg-white border-zinc-200 text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500'
                }`}
              />
            </div>

            {/* Export Overlap Chart SVG & PNG */}
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={handleDownloadSvg}
                title="Download overlap chart as SVG"
                aria-label="Download overlap SVG"
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer ${btnCls}`}
              >
                <Download className="w-3.5 h-3.5" />
                <span>SVG</span>
              </button>
              <button
                type="button"
                disabled={pngBusy}
                onClick={() => void handleDownloadPng()}
                title="Download overlap chart as high-res PNG (2x)"
                aria-label="Download overlap PNG"
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
                  pngBusy ? 'opacity-50 cursor-wait' : `${btnCls} cursor-pointer`
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>{pngBusy ? '…' : 'PNG'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Main Chart Grid: Fixed Y-Axis + Horizontally Scrollable Timeline */}
        <div ref={chartContainerRef} className="flex-1 min-h-0 flex overflow-hidden relative">
          {/* Fixed Left Y-Axis Column */}
          <div
            className="shrink-0 flex flex-col border-r"
            style={{
              width: Y_AXIS_WIDTH,
              backgroundColor: theme.headerBg,
              borderColor: theme.divider,
            }}
          >
            {/* Corner cell aligned with 2-tier Time Axis Header */}
            <div
              className="shrink-0 border-b flex items-end justify-end px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider opacity-55"
              style={{
                height: layout.headerHeight,
                borderColor: theme.divider,
              }}
            >
              Count
            </div>

            {/* Y-Axis SVG ticks */}
            <div className="flex-1 min-h-0 overflow-hidden">
              <svg width={Y_AXIS_WIDTH} height={svgPlotHeight} className="block">
                {yTicks.map((t) => {
                  const y = valToY(t);
                  return (
                    <g key={`y-${t}`}>
                      <line
                        x1={Y_AXIS_WIDTH - 5}
                        y1={y}
                        x2={Y_AXIS_WIDTH}
                        y2={y}
                        stroke={theme.divider}
                        strokeWidth={1}
                      />
                      <text
                        x={Y_AXIS_WIDTH - 9}
                        y={y + 3.5}
                        textAnchor="end"
                        fill={theme.textMuted}
                        fontSize={10.5}
                        className="tabular-nums"
                      >
                        {t}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>

          {/* Right Scrollable Timeline Column */}
          <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
            {/* Sticky Time Axis Header */}
            <div
              ref={headerScrollRef}
              onPointerDown={(e) => {
                if (e.button === 0 || e.button === 1) startHeaderPan(e);
              }}
              title="Drag or scroll wheel here to pan timeline"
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
                  {visibleTopTicks.map((tick) => {
                    const x = (tick.startDay - layout.startDay) * layout.dayWidth;
                    const w = (tick.endDay - tick.startDay) * layout.dayWidth;
                    return (
                      <g key={`top-${tick.startDay}`}>
                        {tick.startDay > layout.startDay && (
                          <line
                            x1={x}
                            y1={0}
                            x2={x}
                            y2={layout.topHeaderHeight}
                            stroke={theme.divider}
                            strokeWidth={1}
                          />
                        )}
                        {w >= 38 && (
                          <text
                            x={x + 10}
                            y={17}
                            fill={theme.textSecondary}
                            fontSize={11.5}
                            fontWeight={600}
                            className="tabular-nums"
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
                  />

                  {visibleBottomTicks.map((tick) => {
                    const x = (tick.startDay - layout.startDay) * layout.dayWidth;
                    const w = (tick.endDay - tick.startDay) * layout.dayWidth;
                    const cx = x + w / 2;
                    return (
                      <g key={`bot-${tick.startDay}`}>
                        {tick.startDay > layout.startDay && (
                          <line
                            x1={x}
                            y1={layout.topHeaderHeight}
                            x2={x}
                            y2={layout.headerHeight}
                            stroke={tick.isMajor ? theme.gridMajorLine : theme.gridLine}
                            strokeWidth={1}
                          />
                        )}
                        {w >= 20 && (
                          <text
                            x={cx}
                            y={layout.topHeaderHeight + 18}
                            textAnchor="middle"
                            fill={theme.textMuted}
                            fontSize={10.5}
                            fontWeight={500}
                            className="tabular-nums"
                          >
                            {tick.subLabel ? `${tick.subLabel} ${tick.label}` : tick.label}
                          </text>
                        )}
                      </g>
                    );
                  })}

                  {layout.todayX !== null &&
                    layout.todayX >= visMinX - 40 &&
                    layout.todayX <= visMaxX + 40 && (
                      <g>
                        <rect
                          x={layout.todayX - 20}
                          y={layout.topHeaderHeight + 5}
                          width={40}
                          height={17}
                          rx={8.5}
                          fill={theme.todayBadgeBg}
                        />
                        <text
                          x={layout.todayX}
                          y={layout.topHeaderHeight + 17}
                          textAnchor="middle"
                          fill={theme.todayBadgeText}
                          fontSize={9.5}
                          fontWeight={700}
                        >
                          TODAY
                        </text>
                      </g>
                    )}
                </svg>
              </div>
            </div>

            {/* Horizontally Scrollable Plot Area */}
            <div
              ref={scrollRef}
              onScroll={handleBodyScroll}
              onMouseLeave={() => {
                setHoveredBucketIdx(null);
                setHoverPos(null);
              }}
              className="flex-1 min-h-0 overflow-x-auto overflow-y-hidden relative"
            >
              <div
                style={{
                  width: layout.timelineWidth,
                  height: svgPlotHeight,
                  position: 'relative',
                }}
              >
                <svg
                  width={svgW}
                  height={svgPlotHeight}
                  viewBox={`${svgOffsetX} 0 ${svgW} ${svgPlotHeight}`}
                  style={{ position: 'absolute', left: svgOffsetX, top: 0 }}
                  className="block"
                >
                  {/* Weekend shading bands */}
                  {visibleWeekendBands.map((band) => (
                    <rect
                      key={`wknd-${band.startDay}`}
                      x={band.x}
                      y={0}
                      width={band.width}
                      height={svgPlotHeight}
                      fill={theme.weekendBg}
                    />
                  ))}

                  {/* Vertical time gridlines */}
                  {visibleGridLines.map((gl, idx) => (
                    <line
                      key={`vg-${idx}-${gl.x}`}
                      x1={gl.x}
                      y1={0}
                      x2={gl.x}
                      y2={baselineY}
                      stroke={gl.isMajor ? theme.gridMajorLine : theme.gridLine}
                      strokeWidth={1}
                    />
                  ))}

                  {/* Horizontal Y-axis gridlines */}
                  {yTicks.map((t) => {
                    const y = valToY(t);
                    return (
                      <line
                        key={`hg-${t}`}
                        x1={svgOffsetX}
                        y1={y}
                        x2={svgOffsetX + svgW}
                        y2={y}
                        stroke={t === 0 ? theme.divider : theme.gridLine}
                        strokeWidth={t === 0 ? 1.25 : 1}
                        strokeDasharray={t === 0 ? undefined : '3 3'}
                      />
                    );
                  })}

                  {/* Active / Hovered bucket column highlights */}
                  {activeBucket &&
                    activeBucket.endDay > visMinDay &&
                    activeBucket.startDay < visMaxDay && (
                      <rect
                        x={(activeBucket.startDay - layout.startDay) * layout.dayWidth}
                        y={PLOT_PADDING_TOP}
                        width={Math.max(
                          2,
                          (activeBucket.endDay - activeBucket.startDay) * layout.dayWidth,
                        )}
                        height={innerPlotH}
                        fill={primarySwatch.bar}
                        fillOpacity={isDark ? 0.14 : 0.08}
                        stroke={primarySwatch.bar}
                        strokeOpacity={0.35}
                        strokeWidth={1}
                      />
                    )}

                  {hoveredBucket &&
                    hoveredBucket.index !== activeBucket?.index &&
                    hoveredBucket.endDay > visMinDay &&
                    hoveredBucket.startDay < visMaxDay && (
                      <rect
                        x={(hoveredBucket.startDay - layout.startDay) * layout.dayWidth}
                        y={PLOT_PADDING_TOP}
                        width={Math.max(
                          2,
                          (hoveredBucket.endDay - hoveredBucket.startDay) * layout.dayWidth,
                        )}
                        height={innerPlotH}
                        fill={theme.textPrimary}
                        fillOpacity={isDark ? 0.06 : 0.04}
                      />
                    )}

                  {/* Data Layer: Area Chart OR Histogram Bars */}
                  {chartStyle === 'area' && areaGeometry ? (
                    areaGeometry.mode === 'single' ? (
                      <g className="pointer-events-none">
                        <polygon
                          points={areaGeometry.areaPoints}
                          fill={primarySwatch.bar}
                          fillOpacity={isDark ? 0.24 : 0.16}
                        />
                        <polyline
                          points={areaGeometry.linePoints}
                          fill="none"
                          stroke={primarySwatch.bar}
                          strokeWidth={2}
                          strokeLinejoin="round"
                        />
                      </g>
                    ) : (
                      <g className="pointer-events-none">
                        {areaGeometry.layers.map((layer) => (
                          <g key={`layer-${layer.key}`}>
                            <polygon
                              points={layer.polygon}
                              fill={layer.fill}
                              fillOpacity={isDark ? 0.55 : 0.5}
                            />
                            <polyline
                              points={layer.topLine}
                              fill="none"
                              stroke={layer.fill}
                              strokeWidth={1.25}
                            />
                          </g>
                        ))}
                      </g>
                    )
                  ) : (
                    <g className="pointer-events-none">
                      {visibleBuckets.map((b) => {
                        const v = getBucketValue(b);
                        if (v <= 0) return null;
                        const rawX = (b.startDay - layout.startDay) * layout.dayWidth;
                        const rawW = (b.endDay - b.startDay) * layout.dayWidth;
                        const gap = rawW >= 14 ? 3 : rawW >= 6 ? 1.5 : 0.5;
                        const bx = rawX + gap / 2;
                        const bw = Math.max(1.5, rawW - gap);
                        const overLimit = threshold !== null && v > threshold;
                        const isFocused =
                          activeBucket?.index === b.index || hoveredBucket?.index === b.index;

                        const slices =
                          stacked && analysis.categories.length > 0
                            ? metric === 'peak'
                              ? b.peakBreakdown
                              : b.activeBreakdown
                            : null;

                        const topY = valToY(v);

                        return (
                          <g key={`bar-${b.index}`}>
                            {slices && slices.length > 0 ? (
                              (() => {
                                let acc = 0;
                                return slices.map((sl, si) => {
                                  const yBot = valToY(acc);
                                  acc += sl.count;
                                  const yTop = valToY(acc);
                                  const segH = Math.max(1, yBot - yTop);
                                  const sw = getSwatch(
                                    settings.palette,
                                    sl.color,
                                    settings.theme,
                                  );
                                  return (
                                    <rect
                                      key={`${b.index}-${si}-${sl.category}`}
                                      x={bx}
                                      y={yTop}
                                      width={bw}
                                      height={segH}
                                      rx={si === slices.length - 1 ? Math.min(2.5, bw / 4) : 0}
                                      fill={sw.bar}
                                      fillOpacity={isFocused ? 1 : 0.88}
                                    />
                                  );
                                });
                              })()
                            ) : (
                              <rect
                                x={bx}
                                y={topY}
                                width={bw}
                                height={Math.max(1, baselineY - topY)}
                                rx={Math.min(3, bw / 3)}
                                fill={overLimit ? alertSwatch.bar : primarySwatch.bar}
                                fillOpacity={isFocused ? 1 : 0.85}
                              />
                            )}

                            {/* Over-limit cap indicator when stacked */}
                            {stacked && overLimit && (
                              <rect
                                x={bx}
                                y={topY - 2.5}
                                width={bw}
                                height={2.5}
                                rx={1}
                                fill={alertSwatch.bar}
                              />
                            )}

                            {/* Crisp integer count label above bar when spacious */}
                            {bw >= 18 && (
                              <text
                                x={bx + bw / 2}
                                y={Math.max(12, topY - 5)}
                                textAnchor="middle"
                                fill={overLimit ? alertSwatch.bar : theme.textSecondary}
                                fontSize={10}
                                fontWeight={isFocused ? 700 : 600}
                                className="tabular-nums"
                              >
                                {v}
                              </text>
                            )}
                          </g>
                        );
                      })}
                    </g>
                  )}

                  {/* Threshold horizontal alert line */}
                  {threshold !== null && threshold > 0 && threshold <= maxY && (
                    <g className="pointer-events-none">
                      <line
                        x1={svgOffsetX}
                        y1={valToY(threshold)}
                        x2={svgOffsetX + svgW}
                        y2={valToY(threshold)}
                        stroke={alertSwatch.bar}
                        strokeWidth={1.5}
                        strokeDasharray="6 4"
                      />
                      <rect
                        x={svgOffsetX + 8}
                        y={valToY(threshold) - 18}
                        width={60}
                        height={15}
                        rx={4}
                        fill={alertSwatch.bar}
                      />
                      <text
                        x={svgOffsetX + 38}
                        y={valToY(threshold) - 7.5}
                        textAnchor="middle"
                        fill="#FFFFFF"
                        fontSize={9.5}
                        fontWeight={700}
                        className="tabular-nums"
                      >
                        Limit: {threshold}
                      </text>
                    </g>
                  )}

                  {/* Today vertical line */}
                  {layout.todayX !== null &&
                    layout.todayX >= visMinX - 10 &&
                    layout.todayX <= visMaxX + 10 && (
                      <line
                        x1={layout.todayX}
                        y1={0}
                        x2={layout.todayX}
                        y2={baselineY}
                        stroke={theme.todayLine}
                        strokeWidth={1.5}
                        strokeDasharray="4 3"
                        className="pointer-events-none"
                      />
                    )}

                  {/* Interactive per-bucket hit zones */}
                  {visibleBuckets.map((b) => {
                    const x = (b.startDay - layout.startDay) * layout.dayWidth;
                    const w = Math.max(2, (b.endDay - b.startDay) * layout.dayWidth);
                    const v = getBucketValue(b);
                    return (
                      <rect
                        key={`hit-${b.index}`}
                        x={x}
                        y={0}
                        width={w}
                        height={svgPlotHeight}
                        fill="transparent"
                        className="cursor-pointer"
                        role="button"
                        aria-label={`${b.label}: ${v} overlapping ${v === 1 ? 'event' : 'events'}`}
                        onMouseEnter={(e) => {
                          setHoveredBucketIdx(b.index);
                          setHoverPos({ x: e.clientX, y: e.clientY });
                        }}
                        onMouseMove={(e) => {
                          setHoverPos({ x: e.clientX, y: e.clientY });
                        }}
                        onClick={() => {
                          setPinnedBucketIdx(b.index);
                          setShowAllPeriodEvents(false);
                        }}
                      />
                    );
                  })}
                </svg>
              </div>
            </div>
          </div>
        </div>

        {/* Category Stack Legend Strip */}
        {stacked && analysis.categories.length > 0 && (
          <div
            className="shrink-0 border-t px-4 py-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]"
            style={{
              backgroundColor: theme.headerBg,
              borderColor: theme.gridLine,
              color: theme.textSecondary,
            }}
          >
            <span className="text-[10px] font-semibold uppercase tracking-wider opacity-55">
              Stacked by {analysis.categoryFieldLabel}:
            </span>
            {analysis.categories.map((cat) => {
              const sw = getSwatch(settings.palette, cat.color, settings.theme);
              return (
                <span key={cat.key} className="inline-flex items-center gap-1.5 tabular-nums">
                  <span
                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: sw.bar }}
                  />
                  <span className="max-w-36 truncate">{cat.label}</span>
                  <span className="opacity-50">({cat.eventCount})</span>
                </span>
              );
            })}
          </div>
        )}

        {/* Bottom Timeline Pan Scrubber Bar */}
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

          <div
            ref={scrubberTrackRef}
            role="slider"
            aria-label="Timeline horizontal pan scrubber"
            aria-valuemin={0}
            aria-valuemax={Math.round(maxScrollLeft)}
            aria-valuenow={Math.round(clampedScrollLeft)}
            onPointerDown={handleScrubberPointerDown}
            title="Click or drag to pan across the full timeline"
            className={`flex-1 h-4 rounded-full relative overflow-hidden ${
              canPan ? 'cursor-pointer' : 'opacity-50'
            }`}
            style={{ backgroundColor: isDark ? '#090B0E' : '#E5E7EB' }}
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

        {/* Floating Hover Tooltip */}
        {hoveredBucket && hoverPos && (
          <div
            className={`fixed z-50 pointer-events-none w-56 rounded-xl border p-2.5 shadow-xl text-xs space-y-1.5 ${
              isDark
                ? 'bg-[#131720]/95 border-[#2A3346] text-zinc-100'
                : 'bg-white/95 border-zinc-200 text-zinc-900'
            }`}
            style={{
              left: Math.min(
                typeof window !== 'undefined' ? window.innerWidth - 240 : hoverPos.x + 14,
                hoverPos.x + 14,
              ),
              top: Math.max(60, hoverPos.y - 110),
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold truncate">{hoveredBucket.label}</span>
              <span className="font-bold tabular-nums text-indigo-500">
                {getBucketValue(hoveredBucket)}
              </span>
            </div>

            {analysis.granularity !== 'day' ? (
              <div className="text-[10.5px] opacity-70 tabular-nums flex items-center gap-2">
                <span>Peak: {hoveredBucket.peakConcurrent}</span>
                <span>·</span>
                <span>Avg: {hoveredBucket.avgConcurrent.toFixed(1)}</span>
                <span>·</span>
                <span>Total: {hoveredBucket.activeCount}</span>
              </div>
            ) : (
              <div className="text-[10.5px] opacity-70 tabular-nums">
                {hoveredBucket.peakConcurrent === 1
                  ? '1 active event'
                  : `${hoveredBucket.peakConcurrent} overlapping events`}
              </div>
            )}

            {(() => {
              const slices =
                metric === 'peak' ? hoveredBucket.peakBreakdown : hoveredBucket.activeBreakdown;
              if (slices.length === 0) return null;
              return (
                <div className="pt-1 border-t border-current/10 space-y-0.5">
                  {slices.slice(0, 5).map((sl) => {
                    const sw = getSwatch(settings.palette, sl.color, settings.theme);
                    return (
                      <div
                        key={sl.category}
                        className="flex items-center justify-between gap-2 text-[10.5px]"
                      >
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: sw.bar }}
                          />
                          <span className="truncate opacity-85">{sl.category}</span>
                        </span>
                        <span className="font-semibold tabular-nums">{sl.count}</span>
                      </div>
                    );
                  })}
                  {slices.length > 5 && (
                    <div className="text-[10px] opacity-55">
                      +{slices.length - 5} more categories
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="text-[10px] opacity-50 pt-0.5">Click to pin & inspect events</div>
          </div>
        )}
      </div>
    </div>
  );
});
