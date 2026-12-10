import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, AreaChart, BarChart3, Layers, Maximize2 } from 'lucide-react';
import { formatShortDate } from '@/core/dates';
import type { ChartLayout } from '@/core/layout';
import {
  computeYAxisTicks,
  type OverlapAnalysis,
  type OverlapBucket,
  type OverlapGranularity,
} from '@/core/overlap';
import { getSwatch, THEME_TOKENS } from '@/core/themes';
import { useGanttStore } from '@/store/useGanttStore';
import {
  useHorizontalScrollLeft,
  type HorizontalScrollStore,
} from '@/store/useHoverStore';

interface OverlapStripProps {
  layout: ChartLayout;
  analysis: OverlapAnalysis;
  sidebarWidth: number;
  hScrollStore: HorizontalScrollStore;
  onHorizontalScrollChange: (scrollLeft: number) => void;
}

const STRIP_HEIGHT = 136;
const PLOT_TOP = 16;
const PLOT_BOTTOM = 10;
const X_OVERSCAN_PX = 360;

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

export const OverlapStrip = memo(function OverlapStrip({
  layout,
  analysis,
  sidebarWidth,
  hScrollStore,
  onHorizontalScrollChange,
}: OverlapStripProps) {
  const { project, overlapOptions, updateOverlapOptions, setViewMode } = useGanttStore();
  const { settings } = project;
  const theme = THEME_TOKENS[settings.theme];
  const isDark = settings.theme === 'dark';

  const { granularity, metric, chartStyle, stacked, threshold } = overlapOptions;

  const syncedScrollLeft = useHorizontalScrollLeft(hScrollStore);
  const stripScrollRef = useRef<HTMLDivElement>(null);
  const syncingFromExternalRef = useRef(false);

  const [viewportWidth, setViewportWidth] = useState(960);
  const [hoveredBucketIdx, setHoveredBucketIdx] = useState<number | null>(null);
  const [hoverPos, setHoverPos] = useState<{ x: number; y: number } | null>(null);

  // Measure strip chart width
  useEffect(() => {
    const el = stripScrollRef.current;
    if (!el) return;
    const measure = () => {
      if (el.clientWidth > 0) setViewportWidth(el.clientWidth);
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

  // Sync DOM scrollLeft when Gantt timeline above scrolls
  useEffect(() => {
    const el = stripScrollRef.current;
    if (!el) return;
    if (Math.abs(el.scrollLeft - syncedScrollLeft) > 0.5) {
      syncingFromExternalRef.current = true;
      el.scrollLeft = syncedScrollLeft;
      requestAnimationFrame(() => {
        syncingFromExternalRef.current = false;
      });
    }
  }, [syncedScrollLeft]);

  const handleStripScroll = () => {
    if (syncingFromExternalRef.current) return;
    const el = stripScrollRef.current;
    if (!el) return;
    onHorizontalScrollChange(el.scrollLeft);
  };

  const getBucketValue = useCallback(
    (b: OverlapBucket) => (metric === 'peak' ? b.peakConcurrent : b.activeCount),
    [metric],
  );

  const clampedScrollLeft = Math.min(
    syncedScrollLeft,
    Math.max(0, layout.timelineWidth - viewportWidth),
  );
  const svgOffsetX = Math.max(0, Math.floor(clampedScrollLeft - X_OVERSCAN_PX));
  const svgW = Math.max(
    1,
    Math.min(layout.timelineWidth - svgOffsetX, Math.ceil(viewportWidth + X_OVERSCAN_PX * 2)),
  );
  const visMinX = svgOffsetX;
  const visMaxX = svgOffsetX + svgW;
  const visMinDay = layout.startDay + visMinX / layout.dayWidth;
  const visMaxDay = layout.startDay + visMaxX / layout.dayWidth;

  const visibleGridLines = useMemo(
    () => sliceSortedByX(layout.gridLines, (g) => g.x, (g) => g.x, visMinX, visMaxX),
    [layout.gridLines, visMinX, visMaxX],
  );
  const visibleBuckets = useMemo(
    () => sliceBucketsByDayRange(analysis.buckets, visMinDay, visMaxDay),
    [analysis.buckets, visMinDay, visMaxDay],
  );

  const rawMax = Math.max(
    metric === 'peak' ? analysis.summary.maxPeakBucket : analysis.summary.maxTotalBucket,
    threshold ?? 0,
  );
  const { maxY, ticks } = useMemo(() => computeYAxisTicks(rawMax, 3), [rawMax]);
  const innerPlotH = STRIP_HEIGHT - PLOT_TOP - PLOT_BOTTOM;
  const baselineY = PLOT_TOP + innerPlotH;
  const valToY = useCallback(
    (v: number) => baselineY - (v / Math.max(1, maxY)) * innerPlotH,
    [baselineY, maxY, innerPlotH],
  );

  const primarySwatch = getSwatch(settings.palette, 'indigo', settings.theme);
  const alertSwatch = getSwatch(settings.palette, 'rose', settings.theme);

  const hoveredBucket =
    hoveredBucketIdx !== null ? (analysis.buckets[hoveredBucketIdx] ?? null) : null;

  const areaPoints = useMemo(() => {
    if (chartStyle !== 'area' || visibleBuckets.length === 0) return null;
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
      line: pts.join(' '),
      area: `${firstX.toFixed(1)},${baselineY.toFixed(1)} ${pts.join(' ')} ${lastX.toFixed(1)},${baselineY.toFixed(1)}`,
    };
  }, [chartStyle, visibleBuckets, layout.startDay, layout.dayWidth, valToY, getBucketValue, baselineY]);

  const miniBtnCls = isDark
    ? 'border-[#252D3C] bg-[#0F1218] text-zinc-300 hover:text-white hover:bg-white/[0.06]'
    : 'border-zinc-200 bg-white text-zinc-600 hover:text-zinc-900 hover:bg-zinc-50';

  const miniActiveCls = isDark
    ? 'border-indigo-400/50 bg-indigo-500/20 text-indigo-200'
    : 'border-indigo-300 bg-indigo-50 text-indigo-700';

  return (
    <section
      aria-label="Synchronized overlap timeline strip"
      className="shrink-0 border-t flex overflow-hidden select-none relative"
      style={{
        height: STRIP_HEIGHT,
        backgroundColor: theme.cardBg,
        borderColor: theme.divider,
        color: theme.textPrimary,
      }}
    >
      {/* Left summary column aligned to TaskSidebar width */}
      <div
        className="shrink-0 border-r px-3 py-2 flex flex-col justify-between overflow-hidden"
        style={{
          width: sidebarWidth,
          backgroundColor: theme.headerBg,
          borderColor: theme.divider,
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Activity className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
            <span className="text-[11px] font-semibold uppercase tracking-wider opacity-80 truncate">
              Overlap Count
            </span>
          </div>
          <button
            type="button"
            onClick={() => setViewMode('overlap')}
            title="Expand full Overlap view"
            aria-label="Expand full Overlap view"
            className={`p-1 rounded-md border transition-colors cursor-pointer shrink-0 ${miniBtnCls}`}
          >
            <Maximize2 className="w-3 h-3" />
          </button>
        </div>

        {/* KPIs */}
        <div className="flex items-center gap-3 text-[11px] tabular-nums">
          <div>
            <span className="opacity-55">Peak </span>
            <span className="font-bold">{analysis.summary.peakConcurrent}</span>
            {analysis.summary.peakDateIso && (
              <span className="opacity-55 ml-1">
                ({formatShortDate(analysis.summary.peakDateIso)})
              </span>
            )}
          </div>
          <div>
            <span className="opacity-55">Avg </span>
            <span className="font-semibold">
              {analysis.summary.avgDailyConcurrent.toFixed(1)}/d
            </span>
          </div>
        </div>

        {/* Compact inline controls */}
        <div className="flex items-center gap-1 flex-wrap">
          <select
            aria-label="Strip overlap period"
            value={granularity}
            onChange={(e) =>
              updateOverlapOptions({ granularity: e.target.value as OverlapGranularity })
            }
            className={`rounded border px-1.5 py-0.5 text-[10.5px] font-medium cursor-pointer focus:outline-none ${miniBtnCls}`}
          >
            <option value="auto">Auto ({analysis.granularity})</option>
            <option value="day">Day</option>
            <option value="week">Week</option>
            <option value="month">Month</option>
            <option value="quarter">Quarter</option>
            <option value="year">Year</option>
          </select>

          <button
            type="button"
            onClick={() =>
              updateOverlapOptions({ metric: metric === 'peak' ? 'total' : 'peak' })
            }
            title="Toggle Peak Concurrent vs Total in Period"
            className={`px-1.5 py-0.5 rounded border text-[10.5px] font-medium cursor-pointer ${miniBtnCls}`}
          >
            {metric === 'peak' ? 'Peak' : 'Total'}
          </button>

          <button
            type="button"
            onClick={() =>
              updateOverlapOptions({ chartStyle: chartStyle === 'bars' ? 'area' : 'bars' })
            }
            title="Toggle Bars / Area"
            className={`p-1 rounded border cursor-pointer ${miniBtnCls}`}
          >
            {chartStyle === 'bars' ? (
              <BarChart3 className="w-3 h-3" />
            ) : (
              <AreaChart className="w-3 h-3" />
            )}
          </button>

          <button
            type="button"
            onClick={() => updateOverlapOptions({ stacked: !stacked })}
            title={`Stack by ${analysis.categoryFieldLabel}`}
            className={`p-1 rounded border cursor-pointer ${
              stacked ? miniActiveCls : miniBtnCls
            }`}
          >
            <Layers className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Splitter spacer matching main workspace splitter */}
      <div className="w-1 -ml-0.5 shrink-0" />

      {/* Synchronized Timeline Plot Strip (0px X offset relative to TimelineCanvas above!) */}
      <div className="flex-1 min-w-0 relative overflow-hidden">
        {/* Floating compact Y-axis ticks on left edge */}
        <div className="absolute left-1.5 top-0 bottom-0 pointer-events-none z-10">
          {ticks.map((t) => {
            if (t === 0) return null;
            const y = valToY(t);
            return (
              <span
                key={`sy-${t}`}
                className="absolute text-[9.5px] font-semibold tabular-nums px-1 rounded"
                style={{
                  top: Math.max(2, y - 7),
                  backgroundColor: isDark ? 'rgba(15,18,24,0.82)' : 'rgba(255,255,255,0.86)',
                  color: theme.textMuted,
                }}
              >
                {t}
              </span>
            );
          })}
        </div>

        <div
          ref={stripScrollRef}
          onScroll={handleStripScroll}
          onMouseLeave={() => {
            setHoveredBucketIdx(null);
            setHoverPos(null);
          }}
          className="w-full h-full overflow-x-auto overflow-y-hidden"
          style={{ scrollbarWidth: 'none' }}
        >
          <div
            style={{
              width: layout.timelineWidth,
              height: STRIP_HEIGHT,
              position: 'relative',
            }}
          >
            <svg
              width={svgW}
              height={STRIP_HEIGHT}
              viewBox={`${svgOffsetX} 0 ${svgW} ${STRIP_HEIGHT}`}
              style={{ position: 'absolute', left: svgOffsetX, top: 0 }}
              className="block"
            >
              {/* Vertical time gridlines aligned with TimelineCanvas above */}
              {visibleGridLines.map((gl, idx) => (
                <line
                  key={`svg-${idx}-${gl.x}`}
                  x1={gl.x}
                  y1={0}
                  x2={gl.x}
                  y2={baselineY}
                  stroke={gl.isMajor ? theme.gridMajorLine : theme.gridLine}
                  strokeWidth={1}
                />
              ))}

              {/* Horizontal Y gridlines */}
              {ticks.map((t) => {
                const y = valToY(t);
                return (
                  <line
                    key={`shg-${t}`}
                    x1={svgOffsetX}
                    y1={y}
                    x2={svgOffsetX + svgW}
                    y2={y}
                    stroke={t === 0 ? theme.divider : theme.gridLine}
                    strokeWidth={1}
                    strokeDasharray={t === 0 ? undefined : '2 3'}
                  />
                );
              })}

              {/* Bars or Area */}
              {chartStyle === 'area' && areaPoints && !stacked ? (
                <g className="pointer-events-none">
                  <polygon
                    points={areaPoints.area}
                    fill={primarySwatch.bar}
                    fillOpacity={isDark ? 0.25 : 0.16}
                  />
                  <polyline
                    points={areaPoints.line}
                    fill="none"
                    stroke={primarySwatch.bar}
                    strokeWidth={1.75}
                  />
                </g>
              ) : (
                <g className="pointer-events-none">
                  {visibleBuckets.map((b) => {
                    const v = getBucketValue(b);
                    if (v <= 0) return null;
                    const rawX = (b.startDay - layout.startDay) * layout.dayWidth;
                    const rawW = (b.endDay - b.startDay) * layout.dayWidth;
                    const gap = rawW >= 12 ? 2.5 : rawW >= 5 ? 1 : 0.5;
                    const bx = rawX + gap / 2;
                    const bw = Math.max(1.5, rawW - gap);
                    const overLimit = threshold !== null && v > threshold;
                    const isHovered = hoveredBucket?.index === b.index;
                    const slices =
                      stacked && analysis.categories.length > 0
                        ? metric === 'peak'
                          ? b.peakBreakdown
                          : b.activeBreakdown
                        : null;

                    if (slices && slices.length > 0) {
                      let acc = 0;
                      return (
                        <g key={`sb-${b.index}`}>
                          {slices.map((sl, si) => {
                            const yBot = valToY(acc);
                            acc += sl.count;
                            const yTop = valToY(acc);
                            const sw = getSwatch(settings.palette, sl.color, settings.theme);
                            return (
                              <rect
                                key={`${b.index}-${si}`}
                                x={bx}
                                y={yTop}
                                width={bw}
                                height={Math.max(1, yBot - yTop)}
                                fill={sw.bar}
                                fillOpacity={isHovered ? 1 : 0.85}
                              />
                            );
                          })}
                        </g>
                      );
                    }

                    const yTop = valToY(v);
                    return (
                      <rect
                        key={`sb-${b.index}`}
                        x={bx}
                        y={yTop}
                        width={bw}
                        height={Math.max(1, baselineY - yTop)}
                        rx={Math.min(2, bw / 3)}
                        fill={overLimit ? alertSwatch.bar : primarySwatch.bar}
                        fillOpacity={isHovered ? 1 : 0.85}
                      />
                    );
                  })}
                </g>
              )}

              {/* Threshold line */}
              {threshold !== null && threshold > 0 && threshold <= maxY && (
                <line
                  x1={svgOffsetX}
                  y1={valToY(threshold)}
                  x2={svgOffsetX + svgW}
                  y2={valToY(threshold)}
                  stroke={alertSwatch.bar}
                  strokeWidth={1.25}
                  strokeDasharray="5 3"
                  className="pointer-events-none"
                />
              )}

              {/* Today indicator aligned with Gantt above */}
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

              {/* Hover hit zones */}
              {visibleBuckets.map((b) => {
                const x = (b.startDay - layout.startDay) * layout.dayWidth;
                const w = Math.max(2, (b.endDay - b.startDay) * layout.dayWidth);
                return (
                  <rect
                    key={`shit-${b.index}`}
                    x={x}
                    y={0}
                    width={w}
                    height={STRIP_HEIGHT}
                    fill={
                      hoveredBucket?.index === b.index
                        ? isDark
                          ? 'rgba(255,255,255,0.06)'
                          : 'rgba(17,24,39,0.04)'
                        : 'transparent'
                    }
                    className="cursor-pointer"
                    onMouseEnter={(e) => {
                      setHoveredBucketIdx(b.index);
                      setHoverPos({ x: e.clientX, y: e.clientY });
                    }}
                    onMouseMove={(e) => {
                      setHoverPos({ x: e.clientX, y: e.clientY });
                    }}
                    onClick={() => setViewMode('overlap')}
                  />
                );
              })}
            </svg>
          </div>
        </div>

        {/* Hover Tooltip */}
        {hoveredBucket && hoverPos && (
          <div
            className={`fixed z-50 pointer-events-none px-2.5 py-1.5 rounded-lg border shadow-lg text-[11px] space-y-0.5 ${
              isDark
                ? 'bg-[#131720]/95 border-[#2A3346] text-zinc-100'
                : 'bg-white/95 border-zinc-200 text-zinc-900'
            }`}
            style={{
              left: Math.min(
                typeof window !== 'undefined' ? window.innerWidth - 200 : hoverPos.x + 12,
                hoverPos.x + 12,
              ),
              top: Math.max(40, hoverPos.y - 68),
            }}
          >
            <div className="font-semibold flex items-center gap-2">
              <span>{hoveredBucket.label}</span>
              <span className="text-indigo-500 font-bold tabular-nums">
                {getBucketValue(hoveredBucket)}
              </span>
            </div>
            <div className="text-[10px] opacity-65 tabular-nums">
              Peak: {hoveredBucket.peakConcurrent} · Total: {hoveredBucket.activeCount} · Click to open Overlap view
            </div>
          </div>
        )}
      </div>
    </section>
  );
});
