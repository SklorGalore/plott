import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { SvgCharm } from '@/components/CharmIcon';
import {
  addDays,
  diffDays,
  formatDateRange,
  formatShortDate,
} from '@/core/dates';
import {
  computeDependencyEdge,
  getEdgeAnchors,
  type ChartLayout,
  type DependencyEdge,
  type RowGeometry,
} from '@/core/layout';
import { getSwatch, THEME_TOKENS } from '@/core/themes';
import { wouldCreateCycle } from '@/core/tree';
import { useGanttStore } from '@/store/useGanttStore';

interface TimelineCanvasProps {
  layout: ChartLayout;
  scrollRef: RefObject<HTMLDivElement | null>;
  onScroll: () => void;
  hoveredId: string | null;
  onHoverId: (id: string | null) => void;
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

export function TimelineCanvas({
  layout,
  scrollRef,
  onScroll,
  hoveredId,
  onHoverId,
}: TimelineCanvasProps) {
  const { project, selectedId, selectItem, updateItem, addDependency } = useGanttStore();
  const { settings } = project;
  const theme = THEME_TOKENS[settings.theme];
  const isDark = settings.theme === 'dark';

  const headerScrollRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<DragSession | null>(null);
  const dragRef = useRef<DragSession | null>(null);
  dragRef.current = drag;

  const [linkSession, setLinkSession] = useState<LinkSession | null>(null);
  const linkRef = useRef<LinkSession | null>(null);
  linkRef.current = linkSession;

  const handleBodyScroll = () => {
    if (scrollRef.current && headerScrollRef.current) {
      headerScrollRef.current.scrollLeft = scrollRef.current.scrollLeft;
    }
    onScroll();
  };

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
      return { x: clientX - rect.left, y: clientY - rect.top };
    };

    const handlePointerMove = (e: PointerEvent) => {
      const current = linkRef.current;
      if (!current) return;
      const pt = toSvgCoords(e.clientX, e.clientY);

      // Find hovered row under pointer Y that is a valid non-cyclic target
      let targetId: string | null = null;
      const rowIdx = Math.floor(pt.y / layout.rowHeight);
      const geom = layout.rowGeometries[rowIdx];
      if (
        geom &&
        geom.row.item.type !== 'group' &&
        geom.row.id !== current.fromId &&
        !wouldCreateCycle(project.items, current.fromId, geom.row.id)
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
  }, [linkSession !== null, layout.rowHeight, layout.rowGeometries, project.items, addDependency, selectItem]);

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

  // Recompute dependency edges dynamically while a bar/milestone is being dragged
  const liveEdges = useMemo<DependencyEdge[]>(() => {
    if (!settings.showDependencies) return [];
    if (!drag || drag.deltaDays === 0) return layout.dependencyEdges;

    const geomById = new Map<string, RowGeometry>();
    for (const g of layout.rowGeometries) geomById.set(g.row.id, g);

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
    for (const edge of layout.dependencyEdges) {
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
  }, [settings.showDependencies, drag, layout.dependencyEdges, layout.rowGeometries, layout.dayWidth]);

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
      {/* Sticky Time Axis Header */}
      <div
        ref={headerScrollRef}
        className="shrink-0 overflow-hidden border-b"
        style={{
          height: layout.headerHeight,
          backgroundColor: theme.headerBg,
          borderColor: theme.divider,
        }}
      >
        <svg
          width={layout.timelineWidth}
          height={layout.headerHeight}
          className="block"
        >
          {/* Top Tier (Month / Year) */}
          {layout.topTicks.map((tick, idx) => {
            const x = (tick.startDay - layout.startDay) * layout.dayWidth;
            const w = (tick.endDay - tick.startDay) * layout.dayWidth;
            return (
              <g key={`top-${idx}`}>
                {idx > 0 && (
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
            x1={0}
            y1={layout.topHeaderHeight}
            x2={layout.timelineWidth}
            y2={layout.topHeaderHeight}
            stroke={theme.gridLine}
            strokeWidth={1}
          />

          {/* Bottom Tier (Day / Week / Month / Quarter) */}
          {layout.bottomTicks.map((tick, idx) => {
            const x = (tick.startDay - layout.startDay) * layout.dayWidth;
            const w = (tick.endDay - tick.startDay) * layout.dayWidth;
            const cx = x + w / 2;
            return (
              <g key={`bot-${idx}`}>
                {idx > 0 && (
                  <line
                    x1={x}
                    y1={layout.topHeaderHeight}
                    x2={x}
                    y2={layout.headerHeight}
                    stroke={theme.gridLine}
                    strokeWidth={1}
                  />
                )}
                {w >= 16 &&
                  (tick.subLabel ? (
                    <>
                      <text
                        x={cx}
                        y={layout.topHeaderHeight + 12}
                        textAnchor="middle"
                        fill={theme.textMuted}
                        fontSize={9.5}
                        fontWeight={500}
                      >
                        {tick.subLabel}
                      </text>
                      <text
                        x={cx}
                        y={layout.topHeaderHeight + 24}
                        textAnchor="middle"
                        fill={theme.textSecondary}
                        fontSize={10.5}
                        fontWeight={600}
                        className="tabular-nums"
                      >
                        {tick.label}
                      </text>
                    </>
                  ) : (
                    <text
                      x={cx}
                      y={layout.topHeaderHeight + 19}
                      textAnchor="middle"
                      fill={theme.textMuted}
                      fontSize={10.5}
                      fontWeight={500}
                      className="tabular-nums"
                    >
                      {tick.label}
                    </text>
                  ))}
              </g>
            );
          })}

          {/* Today Pill in Header */}
          {layout.todayX !== null && (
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

      {/* Scrollable Timeline Canvas */}
      <div
        ref={scrollRef}
        onScroll={handleBodyScroll}
        onClick={() => selectItem(null)}
        className="flex-1 overflow-auto relative"
      >
        <svg
          ref={svgRef}
          width={layout.timelineWidth}
          height={layout.bodyHeight}
          className="block"
        >
          <defs>
            {layout.rowGeometries.map((geom) => {
              if (geom.kind !== 'task') return null;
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

          {/* Row backgrounds & horizontal hairlines */}
          {layout.rowGeometries.map((geom) => {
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
                onMouseEnter={() => onHoverId(geom.row.id)}
                onMouseLeave={() => onHoverId(null)}
                onClick={(e) => {
                  e.stopPropagation();
                  selectItem(geom.row.id);
                }}
              >
                <rect
                  x={0}
                  y={geom.y}
                  width={layout.timelineWidth}
                  height={geom.height}
                  fill={fill}
                />
                <line
                  x1={0}
                  y1={geom.y + geom.height}
                  x2={layout.timelineWidth}
                  y2={geom.y + geom.height}
                  stroke={theme.gridLine}
                  strokeWidth={1}
                />
              </g>
            );
          })}

          {/* Weekend bands */}
          {layout.weekendBands.map((band) => (
            <rect
              key={`wk-${band.startDay}`}
              x={band.x}
              y={0}
              width={band.width}
              height={layout.bodyHeight}
              fill={theme.weekendBg}
              opacity={0.78}
              className="pointer-events-none"
            />
          ))}

          {/* Vertical grid lines */}
          {layout.gridLines.map((gl, idx) => (
            <line
              key={`gl-${idx}`}
              x1={gl.x}
              y1={0}
              x2={gl.x}
              y2={layout.bodyHeight}
              stroke={gl.isMajor ? theme.gridMajorLine : theme.gridLine}
              strokeWidth={1}
              className="pointer-events-none"
            />
          ))}

          {/* Dependency connector arrows (behind bars, highlighted when connected item is active) */}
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

          {/* Bars, Summaries & Milestones */}
          {layout.rowGeometries.map((geom) => {
            const swatch = getSwatch(
              settings.palette,
              geom.row.resolvedColor,
              settings.theme,
            );
            const isSelected = selectedId === geom.row.id;
            const isHovered = hoveredId === geom.row.id;
            const isDraggingThis = drag?.itemId === geom.row.id;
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
                  onMouseEnter={() => onHoverId(geom.row.id)}
                  onMouseLeave={() => onHoverId(null)}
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

              const rx = geom.row.depth >= 2 ? 5 : 6;
              const progressPct = Math.max(0, Math.min(100, geom.row.computedProgress ?? 0));
              const progressW = settings.showProgress ? (bw * progressPct) / 100 : 0;
              const labelInside = geom.labelPlacement === 'inside' && bw >= 70;
              const iconShift = geom.row.resolvedIcon ? 16 : 0;
              const labelX = labelInside ? bx + 10 + iconShift : bx + bw + 12;

              return (
                <g
                  key={`item-${geom.row.id}`}
                  onMouseEnter={() => onHoverId(geom.row.id)}
                  onMouseLeave={() => onHoverId(null)}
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
                          x={bx + 8}
                          y={geom.centerY - 6}
                          size={12}
                          color={swatch.textOnBar}
                        />
                      )}
                      <text
                        x={labelX}
                        y={geom.centerY + 4}
                        fill={swatch.textOnBar}
                        fontSize={11.5}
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
                          fontSize={11}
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
                          x={bx + bw / 2 - 6}
                          y={geom.centerY - 6}
                          size={12}
                          color={swatch.textOnBar}
                        />
                      )}
                      <text
                        x={labelX}
                        y={geom.centerY + 4}
                        fill={theme.textPrimary}
                        fontSize={11.5}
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
                  onMouseEnter={() => onHoverId(geom.row.id)}
                  onMouseLeave={() => onHoverId(null)}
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
          {layout.todayX !== null && (
            <line
              x1={layout.todayX}
              y1={0}
              x2={layout.todayX}
              y2={layout.bodyHeight}
              stroke={theme.todayLine}
              strokeWidth={1.5}
              strokeDasharray="4 3"
              className="pointer-events-none"
            />
          )}
        </svg>
      </div>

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
}
