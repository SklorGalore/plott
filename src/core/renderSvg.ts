import { formatShortDate } from './dates';
import { renderCharmSvgString } from './icons';
import {
  computeChartLayout,
  estimateTextWidth,
  pickBestTickZoom,
  type ChartLayout,
  type LayoutOptions,
} from './layout';
import { buildLegendEntries, getFieldValueIcon, getItemFieldValue } from './metadata';
import { getSwatch, THEME_TOKENS } from './themes';
import {
  DEFAULT_EXPORT_OPTIONS,
  type ExportOptions,
  type ExportPreset,
  type GanttProject,
} from './types';

export interface ExportPresetInfo {
  id: ExportPreset;
  label: string;
  description: string;
  targetWidth?: number;
  defaultPadding: number;
  defaultTight: boolean;
  defaultCompact: boolean;
}

export const EXPORT_PRESETS: Record<ExportPreset, ExportPresetInfo> = {
  auto: {
    id: 'auto',
    label: 'Auto',
    description: 'Matches current editor zoom',
    defaultPadding: 28,
    defaultTight: false,
    defaultCompact: false,
  },
  'slide-16-9': {
    id: 'slide-16-9',
    label: 'PowerPoint 16:9',
    description: 'Tight ~1600px widescreen fit',
    targetWidth: 1600,
    defaultPadding: 18,
    defaultTight: true,
    defaultCompact: true,
  },
  report: {
    id: 'report',
    label: 'Report / Doc',
    description: 'Tight ~1120px page-width fit',
    targetWidth: 1120,
    defaultPadding: 14,
    defaultTight: true,
    defaultCompact: true,
  },
  compact: {
    id: 'compact',
    label: 'Compact Banner',
    description: 'Tight ~1280px for docs & Notion',
    targetWidth: 1280,
    defaultPadding: 16,
    defaultTight: true,
    defaultCompact: true,
  },
};

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function truncateText(text: string, maxPx: number, fontSize = 12): string {
  if (estimateTextWidth(text, fontSize) <= maxPx) return text;
  let out = text;
  while (out.length > 1 && estimateTextWidth(`${out}…`, fontSize) > maxPx) {
    out = out.slice(0, -1);
  }
  return `${out.trimEnd()}…`;
}

function measureRightOverflow(layout: ChartLayout): number {
  let maxRightEdge = layout.timelineWidth;
  for (const geom of layout.rowGeometries) {
    if (geom.labelPlacement === 'right' && geom.labelText) {
      const textW = estimateTextWidth(geom.labelText, 11.5);
      const secW = geom.secondaryLabel ? estimateTextWidth(` · ${geom.secondaryLabel}`, 11) : 0;
      maxRightEdge = Math.max(maxRightEdge, geom.labelX + textW + secW + 18);
    } else if (geom.labelPlacement === 'inside' && geom.secondaryLabel) {
      const secW = estimateTextWidth(geom.secondaryLabel, 11);
      maxRightEdge = Math.max(maxRightEdge, geom.barX + geom.barWidth + 10 + secW + 18);
    }
  }
  return Math.max(0, Math.ceil(maxRightEdge - layout.timelineWidth));
}

export function getSvgDimensions(svgString: string): { width: number; height: number } {
  const widthMatch = /width="(\d+)"/.exec(svgString);
  const heightMatch = /height="(\d+)"/.exec(svgString);
  return {
    width: widthMatch ? Number(widthMatch[1]) : 1200,
    height: heightMatch ? Number(heightMatch[1]) : 600,
  };
}

export function renderStandaloneSvg(
  project: GanttProject,
  partialOptions: Partial<ExportOptions> = {},
  layoutOptions: LayoutOptions = {},
): string {
  const options: ExportOptions = { ...DEFAULT_EXPORT_OPTIONS, ...partialOptions };
  const presetInfo = EXPORT_PRESETS[options.preset] ?? EXPORT_PRESETS.auto;
  const isTightPreset = Boolean(presetInfo.targetWidth);
  const useTightBounds = options.tightBounds || isTightPreset;
  const densityOverride = options.compactRows ? 'compact' : layoutOptions.densityOverride;

  const { settings } = project;
  const theme = THEME_TOKENS[settings.theme];

  const pad =
    options.background === 'card'
      ? (partialOptions.padding ?? presetInfo.defaultPadding)
      : 6;

  const visibleColumns = settings.visibleColumns ?? [];
  const colWidth = isTightPreset ? 72 : 84;
  const dateColWidth = 54;
  const metaTotalWidth = visibleColumns.length * colWidth;

  // For tight presets (PowerPoint / Report), keep sidebar compact so timeline gets maximum space
  let nameColWidth = Math.max(240, options.sidebarWidth - dateColWidth);
  if (presetInfo.targetWidth) {
    const maxSidebarAllowed = Math.floor(presetInfo.targetWidth * 0.38);
    nameColWidth = Math.max(
      175,
      Math.min(230, maxSidebarAllowed - metaTotalWidth - dateColWidth),
    );
  }
  const sidebarW = nameColWidth + metaTotalWidth + dateColWidth;

  // Compute layout (with 2-pass exact width fitting when a target slide/report width is active)
  let layout: ChartLayout;
  let effectiveTimelineW: number;

  if (presetInfo.targetWidth) {
    const targetTimelineW = Math.max(420, presetInfo.targetWidth - pad * 2 - sidebarW);
    const probe = computeChartLayout(project, {
      ...layoutOptions,
      tightBounds: true,
      densityOverride,
    });
    const spanDays = Math.max(1, probe.totalDays);

    // Pass 1: fit raw date span into targetTimelineW
    const pass1DayW = Math.max(1.6, Math.min(48, targetTimelineW / spanDays));
    const pass1Layout = computeChartLayout(project, {
      ...layoutOptions,
      tightBounds: true,
      densityOverride,
      dayWidthOverride: pass1DayW,
      axisZoomOverride: pickBestTickZoom(pass1DayW),
    });

    // Pass 2: account for right-edge overflow label so final width lands right on targetWidth
    const overflowPx = measureRightOverflow(pass1Layout);
    if (overflowPx > 8 && targetTimelineW - overflowPx >= 260) {
      const pass2DayW = Math.max(
        1.5,
        Math.min(48, (targetTimelineW - overflowPx) / spanDays),
      );
      layout = computeChartLayout(project, {
        ...layoutOptions,
        tightBounds: true,
        densityOverride,
        dayWidthOverride: pass2DayW,
        axisZoomOverride: pickBestTickZoom(pass2DayW),
      });
    } else {
      layout = pass1Layout;
    }

    const finalOverflow = measureRightOverflow(layout);
    effectiveTimelineW = Math.max(
      targetTimelineW,
      layout.timelineWidth + finalOverflow,
    );
  } else {
    layout = computeChartLayout(project, {
      ...layoutOptions,
      tightBounds: useTightBounds,
      densityOverride,
    });
    const finalOverflow = measureRightOverflow(layout);
    effectiveTimelineW = layout.timelineWidth + finalOverflow;
  }

  const titleBlockH = options.includeHeader
    ? isTightPreset
      ? project.subtitle
        ? 52
        : 36
      : project.subtitle
        ? 64
        : 44
    : 0;

  const legend = buildLegendEntries(layout.rows, project);
  const showLegend = options.includeLegend && settings.showLegend && legend.entries.length > 0;
  const legendH = showLegend ? (isTightPreset ? 32 : 38) : 0;

  const chartBoxW = sidebarW + effectiveTimelineW;
  const chartBoxH = layout.headerHeight + layout.bodyHeight;
  const totalW = pad * 2 + chartBoxW;
  const totalH = pad * 2 + titleBlockH + chartBoxH + legendH;

  const chartX = pad;
  const chartY = pad + titleBlockH;
  const timelineX = chartX + sidebarW;
  const bodyY = chartY + layout.headerHeight;

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}" role="img" aria-label="${escapeXml(project.title)}">`,
  );

  parts.push(`<defs>`);
  parts.push(`<style>
    .pg-root { font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Segoe UI", Roboto, sans-serif; }
    .pg-num { font-variant-numeric: tabular-nums; }
  </style>`);

  parts.push(
    `<clipPath id="pg-chart-clip"><rect x="${chartX}" y="${chartY}" width="${chartBoxW}" height="${chartBoxH}" rx="10" ry="10"/></clipPath>`,
  );
  parts.push(
    `<clipPath id="pg-timeline-clip"><rect x="${timelineX}" y="${bodyY}" width="${effectiveTimelineW}" height="${layout.bodyHeight}"/></clipPath>`,
  );

  for (const geom of layout.rowGeometries) {
    if (geom.kind === 'task' && geom.progressWidth > 0) {
      const rx = geom.row.depth >= 2 ? 5 : 6;
      parts.push(
        `<clipPath id="pg-bar-${geom.index}"><rect x="${timelineX + geom.barX}" y="${bodyY + geom.barY}" width="${geom.barWidth}" height="${geom.barHeight}" rx="${rx}" ry="${rx}"/></clipPath>`,
      );
    }
  }
  parts.push(`</defs>`);

  parts.push(`<g class="pg-root">`);

  // Outer card background
  if (options.background === 'card') {
    parts.push(
      `<rect x="0.5" y="0.5" width="${totalW - 1}" height="${totalH - 1}" rx="14" ry="14" fill="${theme.cardBg}" stroke="${theme.cardBorder}" stroke-width="1"/>`,
    );
  }

  // Editorial Header
  if (options.includeHeader) {
    const titleSize = isTightPreset ? 18 : 20;
    const titleY = pad + (isTightPreset ? 18 : 21);
    parts.push(
      `<text x="${pad}" y="${titleY}" fill="${theme.textPrimary}" font-size="${titleSize}" font-weight="650" letter-spacing="-0.02em">${escapeXml(project.title)}</text>`,
    );
    if (project.subtitle) {
      parts.push(
        `<text x="${pad}" y="${titleY + (isTightPreset ? 18 : 21)}" fill="${theme.textSecondary}" font-size="${isTightPreset ? 12 : 13}" font-weight="400">${escapeXml(project.subtitle)}</text>`,
      );
    }
  }

  // Inner chart container
  parts.push(`<g clip-path="url(#pg-chart-clip)">`);
  parts.push(
    `<rect x="${chartX}" y="${chartY}" width="${chartBoxW}" height="${chartBoxH}" fill="${theme.cardBg}"/>`,
  );

  // Header background band
  parts.push(
    `<rect x="${chartX}" y="${chartY}" width="${chartBoxW}" height="${layout.headerHeight}" fill="${theme.headerBg}"/>`,
  );

  // Sidebar column headers (Name + dynamic visible metadata columns + Date)
  const headerBaselineY = chartY + layout.headerHeight - 13;
  parts.push(
    `<text x="${chartX + 14}" y="${headerBaselineY}" fill="${theme.textMuted}" font-size="10" font-weight="600" letter-spacing="0.06em">WORKSTREAM / TASK</text>`,
  );

  visibleColumns.forEach((colName, cIdx) => {
    const colX = chartX + nameColWidth + cIdx * colWidth;
    parts.push(
      `<line x1="${colX}" y1="${chartY}" x2="${colX}" y2="${chartY + chartBoxH}" stroke="${theme.gridLine}" stroke-width="1"/>`,
    );
    parts.push(
      `<text x="${colX + 7}" y="${headerBaselineY}" fill="${theme.textMuted}" font-size="9.5" font-weight="600" letter-spacing="0.05em">${escapeXml(truncateText(colName.toUpperCase(), colWidth - 12, 9.5))}</text>`,
    );
  });

  if (visibleColumns.length > 0) {
    const dateColX = chartX + nameColWidth + metaTotalWidth;
    parts.push(
      `<line x1="${dateColX}" y1="${chartY}" x2="${dateColX}" y2="${chartY + chartBoxH}" stroke="${theme.gridLine}" stroke-width="1"/>`,
    );
    parts.push(
      `<text x="${chartX + sidebarW - 9}" y="${headerBaselineY}" text-anchor="end" fill="${theme.textMuted}" font-size="9.5" font-weight="600" letter-spacing="0.05em">START</text>`,
    );
  }

  // Alternating row backgrounds & horizontal hairlines
  for (const geom of layout.rowGeometries) {
    const ry = bodyY + geom.y;
    if (geom.row.item.type === 'group') {
      parts.push(
        `<rect x="${chartX}" y="${ry}" width="${chartBoxW}" height="${geom.height}" fill="${theme.rowAltBg}"/>`,
      );
    }
    parts.push(
      `<line x1="${chartX}" y1="${ry + geom.height}" x2="${chartX + chartBoxW}" y2="${ry + geom.height}" stroke="${theme.gridLine}" stroke-width="1"/>`,
    );
  }

  // Weekend shading bands in timeline
  for (const band of layout.weekendBands) {
    parts.push(
      `<rect x="${timelineX + band.x}" y="${bodyY}" width="${band.width}" height="${layout.bodyHeight}" fill="${theme.weekendBg}" opacity="0.85"/>`,
    );
  }

  // Vertical timeline grid lines
  for (const gl of layout.gridLines) {
    const gx = timelineX + gl.x;
    parts.push(
      `<line x1="${gx}" y1="${bodyY}" x2="${gx}" y2="${bodyY + layout.bodyHeight}" stroke="${gl.isMajor ? theme.gridMajorLine : theme.gridLine}" stroke-width="1"/>`,
    );
  }

  // Time Axis Top Tier
  for (const tick of layout.topTicks) {
    const tx = timelineX + (tick.startDay - layout.startDay) * layout.dayWidth;
    const tw = (tick.endDay - tick.startDay) * layout.dayWidth;
    if (tx > timelineX) {
      parts.push(
        `<line x1="${tx}" y1="${chartY}" x2="${tx}" y2="${chartY + layout.topHeaderHeight}" stroke="${theme.divider}" stroke-width="1"/>`,
      );
    }
    if (tw >= 42) {
      parts.push(
        `<text x="${tx + 10}" y="${chartY + 17}" fill="${theme.textSecondary}" font-size="11.5" font-weight="600" class="pg-num">${escapeXml(tick.label)}</text>`,
      );
    }
  }

  parts.push(
    `<line x1="${timelineX}" y1="${chartY + layout.topHeaderHeight}" x2="${chartX + chartBoxW}" y2="${chartY + layout.topHeaderHeight}" stroke="${theme.gridLine}" stroke-width="1"/>`,
  );

  // Time Axis Bottom Tier
  for (const tick of layout.bottomTicks) {
    const tx = timelineX + (tick.startDay - layout.startDay) * layout.dayWidth;
    const tw = (tick.endDay - tick.startDay) * layout.dayWidth;
    if (tx > timelineX) {
      parts.push(
        `<line x1="${tx}" y1="${chartY + layout.topHeaderHeight}" x2="${tx}" y2="${bodyY}" stroke="${theme.gridLine}" stroke-width="1"/>`,
      );
    }
    const labelCenter = tx + tw / 2;
    if (tw >= 18) {
      if (tick.subLabel) {
        parts.push(
          `<text x="${labelCenter}" y="${chartY + layout.topHeaderHeight + 13}" text-anchor="middle" fill="${theme.textMuted}" font-size="9.5" font-weight="500">${escapeXml(tick.subLabel)}</text>`,
        );
        parts.push(
          `<text x="${labelCenter}" y="${chartY + layout.topHeaderHeight + 25}" text-anchor="middle" fill="${theme.textSecondary}" font-size="10.5" font-weight="600" class="pg-num">${escapeXml(tick.label)}</text>`,
        );
      } else {
        parts.push(
          `<text x="${labelCenter}" y="${chartY + layout.topHeaderHeight + 19}" text-anchor="middle" fill="${theme.textMuted}" font-size="10.5" font-weight="500" class="pg-num">${escapeXml(tick.label)}</text>`,
        );
      }
    }
  }

  // Sidebar rows (left panel + dynamic metadata columns)
  for (const geom of layout.rowGeometries) {
    const { row } = geom;
    const swatch = getSwatch(settings.palette, row.resolvedColor, settings.theme);
    const indentPx = 14 + row.depth * 14;
    const cy = bodyY + geom.centerY;

    for (let d = 0; d < row.depth; d++) {
      const gx = chartX + 14 + d * 14 + 4;
      parts.push(
        `<line x1="${gx}" y1="${bodyY + geom.y}" x2="${gx}" y2="${bodyY + geom.y + geom.height}" stroke="${theme.gridLine}" stroke-width="1"/>`,
      );
    }

    if (row.item.type === 'group') {
      if (row.resolvedIcon) {
        parts.push(
          `<rect x="${chartX + indentPx - 2}" y="${cy - 9}" width="18" height="18" rx="5" fill="${swatch.softBg}"/>`,
        );
        parts.push(
          renderCharmSvgString(row.resolvedIcon, chartX + indentPx + 1, cy - 6, 12, swatch.bar),
        );
        const maxTextW = nameColWidth - (indentPx + 26);
        parts.push(
          `<text x="${chartX + indentPx + 22}" y="${cy + 4}" fill="${theme.textPrimary}" font-size="12" font-weight="650">${escapeXml(truncateText(row.item.name, maxTextW, 12))}</text>`,
        );
      } else {
        parts.push(
          `<circle cx="${chartX + indentPx + 4}" cy="${cy}" r="3.5" fill="${swatch.bar}"/>`,
        );
        const maxTextW = nameColWidth - (indentPx + 22);
        parts.push(
          `<text x="${chartX + indentPx + 15}" y="${cy + 4}" fill="${theme.textPrimary}" font-size="12" font-weight="650">${escapeXml(truncateText(row.item.name, maxTextW, 12))}</text>`,
        );
      }
    } else if (row.item.type === 'milestone') {
      const dx = chartX + indentPx + 4;
      if (row.resolvedIcon) {
        parts.push(
          renderCharmSvgString(row.resolvedIcon, chartX + indentPx - 1, cy - 6, 12, swatch.bar),
        );
      } else {
        parts.push(
          `<rect x="${dx - 3.5}" y="${cy - 3.5}" width="7" height="7" rx="1" fill="${swatch.bar}" transform="rotate(45 ${dx} ${cy})"/>`,
        );
      }
      const dateStr = formatShortDate(row.item.date);
      const maxTextW = nameColWidth - (indentPx + 22);
      parts.push(
        `<text x="${chartX + indentPx + 16}" y="${cy + 4}" fill="${theme.textPrimary}" font-size="11.5" font-weight="550">${escapeXml(truncateText(row.item.name, maxTextW, 11.5))}</text>`,
      );
      parts.push(
        `<text x="${chartX + sidebarW - 9}" y="${cy + 3.5}" text-anchor="end" fill="${theme.textMuted}" font-size="10" class="pg-num">${escapeXml(dateStr)}</text>`,
      );
    } else {
      if (row.resolvedIcon) {
        parts.push(
          renderCharmSvgString(row.resolvedIcon, chartX + indentPx - 1, cy - 6, 12, swatch.bar),
        );
      } else {
        parts.push(
          `<rect x="${chartX + indentPx + 1}" y="${cy - 3}" width="6" height="6" rx="2" fill="${swatch.bar}" opacity="${row.depth >= 2 ? '0.75' : '1'}"/>`,
        );
      }
      const dateStr = formatShortDate(row.item.start);
      const maxTextW = nameColWidth - (indentPx + 22);
      parts.push(
        `<text x="${chartX + indentPx + 16}" y="${cy + 4}" fill="${row.depth >= 2 ? theme.textSecondary : theme.textPrimary}" font-size="11.5" font-weight="${row.depth >= 2 ? '450' : '500'}">${escapeXml(truncateText(row.item.name, maxTextW, 11.5))}</text>`,
      );
      parts.push(
        `<text x="${chartX + sidebarW - 9}" y="${cy + 3.5}" text-anchor="end" fill="${theme.textMuted}" font-size="10" class="pg-num">${escapeXml(dateStr)}</text>`,
      );
    }

    // Dynamic metadata column values (with optional category value charm)
    visibleColumns.forEach((colName, cIdx) => {
      const val = getItemFieldValue(row.item, colName);
      if (!val) return;
      const colX = chartX + nameColWidth + cIdx * colWidth;
      const isColorDriver = settings.colorByField === colName && row.item.type !== 'group';
      const valIcon = getFieldValueIcon(project, colName, val);
      const iconW = valIcon ? 12 : 0;
      const display = truncateText(val, colWidth - 14 - iconW, 10);

      if (isColorDriver) {
        const pillW = Math.min(colWidth - 8, estimateTextWidth(display, 10) + iconW + 10);
        parts.push(
          `<rect x="${colX + 4}" y="${cy - 8.5}" width="${pillW}" height="17" rx="8.5" fill="${swatch.softBg}"/>`,
        );
        if (valIcon) {
          parts.push(renderCharmSvgString(valIcon, colX + 8, cy - 5, 10, swatch.softText));
        }
        parts.push(
          `<text x="${colX + 10 + iconW}" y="${cy + 3.5}" fill="${swatch.softText}" font-size="10" font-weight="600" class="pg-num">${escapeXml(display)}</text>`,
        );
      } else {
        if (valIcon) {
          parts.push(renderCharmSvgString(valIcon, colX + 6, cy - 5, 10, theme.textSecondary));
        }
        parts.push(
          `<text x="${colX + 7 + iconW}" y="${cy + 3.5}" fill="${theme.textSecondary}" font-size="10" font-weight="500" class="pg-num">${escapeXml(display)}</text>`,
        );
      }
    });
  }

  // Timeline dependency arrows, bars, summaries, milestones
  parts.push(`<g clip-path="url(#pg-timeline-clip)">`);

  if (layout.dependencyEdges.length > 0) {
    parts.push(`<g transform="translate(${timelineX} ${bodyY})" class="pg-dependencies">`);
    for (const edge of layout.dependencyEdges) {
      parts.push(
        `<path d="${edge.path}" fill="none" stroke="${theme.dependencyLine}" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" opacity="0.88"/>`,
      );
      parts.push(`<path d="${edge.arrowPath}" fill="${theme.dependencyLine}" opacity="0.92"/>`);
    }
    parts.push(`</g>`);
  }

  for (const geom of layout.rowGeometries) {
    const swatch = getSwatch(settings.palette, geom.row.resolvedColor, settings.theme);

    if (geom.kind === 'summary') {
      const bx = timelineX + geom.barX;
      const by = bodyY + geom.barY;
      const bw = geom.barWidth;
      const bh = geom.barHeight;
      const capH = 5;

      parts.push(
        `<path d="M ${bx} ${by + 3} Q ${bx} ${by} ${bx + 3} ${by} H ${bx + bw - 3} Q ${bx + bw} ${by} ${bx + bw} ${by + 3} V ${by + bh + capH} L ${bx + bw - 5} ${by + bh} H ${bx + 5} L ${bx} ${by + bh + capH} Z" fill="${swatch.summaryFill}" opacity="0.28"/>`,
      );
      parts.push(
        `<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="3" fill="${swatch.summaryFill}" opacity="0.88"/>`,
      );
      if (geom.labelPlacement === 'right' && geom.labelText) {
        parts.push(
          `<text x="${timelineX + geom.labelX}" y="${bodyY + geom.centerY + 3.5}" fill="${theme.textMuted}" font-size="10.5" font-weight="600" class="pg-num">${escapeXml(geom.labelText)}</text>`,
        );
      }
    } else if (geom.kind === 'task') {
      const bx = timelineX + geom.barX;
      const by = bodyY + geom.barY;
      const rx = geom.row.depth >= 2 ? 5 : 6;

      parts.push(
        `<rect x="${bx}" y="${by}" width="${geom.barWidth}" height="${geom.barHeight}" rx="${rx}" ry="${rx}" fill="${swatch.bar}" opacity="${geom.row.depth >= 2 ? '0.86' : '0.96'}"/>`,
      );

      if (geom.progressWidth > 0) {
        parts.push(
          `<rect x="${bx}" y="${by}" width="${geom.progressWidth}" height="${geom.barHeight}" fill="${swatch.progress}" clip-path="url(#pg-bar-${geom.index})"/>`,
        );
      }

      parts.push(
        `<rect x="${bx + 0.5}" y="${by + 0.5}" width="${Math.max(0, geom.barWidth - 1)}" height="${Math.max(0, geom.barHeight - 1)}" rx="${rx}" ry="${rx}" fill="none" stroke="${swatch.border}" stroke-opacity="0.35" stroke-width="1"/>`,
      );

      if (geom.labelPlacement === 'inside') {
        if (geom.row.resolvedIcon) {
          parts.push(
            renderCharmSvgString(
              geom.row.resolvedIcon,
              bx + 8,
              bodyY + geom.centerY - 6,
              12,
              swatch.textOnBar,
            ),
          );
        }
        parts.push(
          `<text x="${timelineX + geom.labelX}" y="${bodyY + geom.centerY + 4}" fill="${swatch.textOnBar}" font-size="11.5" font-weight="550">${escapeXml(geom.labelText)}</text>`,
        );
        if (geom.secondaryLabel) {
          parts.push(
            `<text x="${bx + geom.barWidth + 9}" y="${bodyY + geom.centerY + 3.5}" fill="${theme.textMuted}" font-size="11" font-weight="450">${escapeXml(geom.secondaryLabel)}</text>`,
          );
        }
      } else if (geom.labelPlacement === 'right') {
        if (geom.row.resolvedIcon && geom.barWidth >= 24) {
          parts.push(
            renderCharmSvgString(
              geom.row.resolvedIcon,
              bx + geom.barWidth / 2 - 6,
              bodyY + geom.centerY - 6,
              12,
              swatch.textOnBar,
            ),
          );
        }
        const combined = geom.secondaryLabel
          ? `${geom.labelText} · ${geom.secondaryLabel}`
          : geom.labelText;
        parts.push(
          `<text x="${timelineX + geom.labelX}" y="${bodyY + geom.centerY + 4}" fill="${theme.textPrimary}" font-size="11.5" font-weight="500">${escapeXml(combined)}</text>`,
        );
      }
    } else if (geom.kind === 'milestone') {
      const cx = timelineX + geom.milestoneCx;
      const cy = bodyY + geom.centerY;
      const s = geom.milestoneSize;
      parts.push(
        `<rect x="${cx - s / 2}" y="${cy - s / 2}" width="${s}" height="${s}" rx="2.5" fill="${swatch.bar}" stroke="${theme.milestoneHalo}" stroke-width="2" transform="rotate(45 ${cx} ${cy})"/>`,
      );
      const combined = geom.secondaryLabel
        ? `${geom.labelText} · ${geom.secondaryLabel}`
        : geom.labelText;
      parts.push(
        `<text x="${timelineX + geom.labelX}" y="${cy + 4}" fill="${theme.textPrimary}" font-size="11.5" font-weight="600">${escapeXml(combined)}</text>`,
      );
    }
  }
  parts.push(`</g>`);

  // Today vertical indicator line & header pill
  if (layout.todayX !== null) {
    const tx = timelineX + layout.todayX;
    parts.push(
      `<line x1="${tx}" y1="${bodyY}" x2="${tx}" y2="${bodyY + layout.bodyHeight}" stroke="${theme.todayLine}" stroke-width="1.5" stroke-dasharray="4 3"/>`,
    );
    parts.push(
      `<rect x="${tx - 22}" y="${bodyY - 16}" width="44" height="16" rx="8" fill="${theme.todayBadgeBg}"/>`,
    );
    parts.push(
      `<text x="${tx}" y="${bodyY - 5}" text-anchor="middle" fill="${theme.todayBadgeText}" font-size="9.5" font-weight="700">TODAY</text>`,
    );
  }

  parts.push(
    `<line x1="${chartX}" y1="${bodyY}" x2="${chartX + chartBoxW}" y2="${bodyY}" stroke="${theme.divider}" stroke-width="1"/>`,
  );
  parts.push(
    `<line x1="${timelineX}" y1="${chartY}" x2="${timelineX}" y2="${chartY + chartBoxH}" stroke="${theme.divider}" stroke-width="1"/>`,
  );
  parts.push(`</g>`);

  parts.push(
    `<rect x="${chartX + 0.5}" y="${chartY + 0.5}" width="${chartBoxW - 1}" height="${chartBoxH - 1}" rx="10" ry="10" fill="none" stroke="${theme.cardBorder}" stroke-width="1"/>`,
  );

  // Editorial Legend footer (displays field values + charms when colorByField is active)
  if (showLegend) {
    const legendY = chartY + chartBoxH + (isTightPreset ? 20 : 24);
    let cursorX = chartX + 4;
    if (legend.title) {
      const titleLabel = `${legend.title}:`;
      parts.push(
        `<text x="${cursorX}" y="${legendY}" fill="${theme.textMuted}" font-size="11" font-weight="650">${escapeXml(titleLabel)}</text>`,
      );
      cursorX += estimateTextWidth(titleLabel, 11) + 12;
    }

    for (const entry of legend.entries) {
      if (entry.icon) {
        parts.push(
          renderCharmSvgString(entry.icon, cursorX, legendY - 10, 12, entry.color),
        );
        parts.push(
          `<text x="${cursorX + 16}" y="${legendY}" fill="${theme.textSecondary}" font-size="11.5" font-weight="500">${escapeXml(entry.label)}</text>`,
        );
        cursorX += 16 + estimateTextWidth(entry.label, 11.5) + 18;
      } else {
        parts.push(
          `<rect x="${cursorX}" y="${legendY - 9}" width="10" height="10" rx="3" fill="${entry.color}"/>`,
        );
        parts.push(
          `<text x="${cursorX + 15}" y="${legendY}" fill="${theme.textSecondary}" font-size="11.5" font-weight="500">${escapeXml(entry.label)}</text>`,
        );
        cursorX += 15 + estimateTextWidth(entry.label, 11.5) + 18;
      }
    }

    parts.push(
      `<rect x="${cursorX + 2}" y="${legendY - 8}" width="7" height="7" rx="1.2" fill="${theme.textMuted}" transform="rotate(45 ${cursorX + 5.5} ${legendY - 4.5})"/>`,
    );
    parts.push(
      `<text x="${cursorX + 16}" y="${legendY}" fill="${theme.textMuted}" font-size="11.5" font-weight="500">Milestone</text>`,
    );
  }

  parts.push(`</g>`);
  parts.push(`</svg>`);

  return parts.join('\n');
}
