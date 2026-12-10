import { formatShortDate, formatShortDateWithYear } from './dates';
import { renderCharmSvgString } from './icons';
import {
  computeChartLayout,
  estimateTextWidth,
  pickBestTickZoom,
  type ChartLayout,
  type LayoutOptions,
} from './layout';
import {
  buildLegendEntries,
  collectMetadataFields,
  getFieldValueIcon,
  getItemFieldValue,
  normalizeDateRange,
  type LegendEntry,
} from './metadata';
import { getSwatch, THEME_TOKENS } from './themes';
import {
  DEFAULT_EXPORT_OPTIONS,
  type BarLabelMode,
  type DateRangeFilter,
  type ExportOptions,
  type ExportPreset,
  type FlatRow,
  type GanttProject,
  type ZoomLevel,
} from './types';

export interface ExportPresetInfo {
  id: ExportPreset;
  label: string;
  shortSpec: string;
  description: string;
  targetWidth?: number;
  targetHeight?: number;
  defaultPadding: number;
  defaultTight: boolean;
  defaultCompact: boolean;
  defaultSharpCorners: boolean;
  defaultBarLabels: BarLabelMode;
  defaultBackground: 'card' | 'transparent';
  defaultIncludeHeader: boolean;
  defaultIncludeLegend: boolean;
  defaultIncludeColumns: boolean;
  compactRowHeight?: number;
}

export const EXPORT_PRESETS: Record<ExportPreset, ExportPresetInfo> = {
  auto: {
    id: 'auto',
    label: 'Full Scale',
    shortSpec: 'Editor zoom · Wide',
    description: 'Native editor zoom for Figma & print',
    defaultPadding: 28,
    defaultTight: false,
    defaultCompact: false,
    defaultSharpCorners: false,
    defaultBarLabels: 'auto',
    defaultBackground: 'card',
    defaultIncludeHeader: true,
    defaultIncludeLegend: true,
    defaultIncludeColumns: true,
  },
  'slide-16-9': {
    id: 'slide-16-9',
    label: 'PowerPoint 16:9',
    shortSpec: '1600 × 900 · Slides',
    description: 'Widescreen deck with sharp corners',
    targetWidth: 1600,
    targetHeight: 900,
    defaultPadding: 18,
    defaultTight: true,
    defaultCompact: true,
    defaultSharpCorners: true,
    defaultBarLabels: 'inside',
    defaultBackground: 'card',
    defaultIncludeHeader: true,
    defaultIncludeLegend: true,
    defaultIncludeColumns: true,
  },
  report: {
    id: 'report',
    label: 'Report / Doc',
    shortSpec: '1120 px · Document',
    description: 'Page-width card, airy rows & full labels',
    targetWidth: 1120,
    defaultPadding: 24,
    defaultTight: true,
    defaultCompact: false,
    defaultSharpCorners: false,
    defaultBarLabels: 'auto',
    defaultBackground: 'card',
    defaultIncludeHeader: true,
    defaultIncludeLegend: true,
    defaultIncludeColumns: true,
  },
  compact: {
    id: 'compact',
    label: 'Compact Embed',
    shortSpec: '960 px · Chromeless',
    description: 'Dense transparent strip, no header/legend',
    targetWidth: 960,
    defaultPadding: 6,
    defaultTight: true,
    defaultCompact: true,
    defaultSharpCorners: false,
    defaultBarLabels: 'inside',
    defaultBackground: 'transparent',
    defaultIncludeHeader: false,
    defaultIncludeLegend: false,
    defaultIncludeColumns: false,
    compactRowHeight: 26,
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
  if (maxPx <= 10) return '';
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
      maxRightEdge = Math.max(maxRightEdge, geom.labelX + textW + secW + 16);
    } else if (geom.labelPlacement === 'inside' && geom.secondaryLabel) {
      const secW = estimateTextWidth(geom.secondaryLabel, 11);
      maxRightEdge = Math.max(maxRightEdge, geom.barX + geom.barWidth + 10 + secW + 16);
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

/**
 * Group-aware slide pagination: keeps whole corridors/groups together on a slide
 * whenever possible, never orphans a lone group header at the bottom, and repeats
 * a subtle "(cont.)" group header if a single huge group spans multiple slides.
 */
function paginateRowsForSlides(rows: FlatRow[], maxRowsPerSlide: number): FlatRow[][] {
  if (rows.length <= maxRowsPerSlide) return [rows];

  // Segment rows into top-level blocks (a depth-0 group + its descendants, or standalone items)
  const blocks: FlatRow[][] = [];
  let currentBlock: FlatRow[] = [];

  for (const row of rows) {
    if (row.depth === 0 && currentBlock.length > 0) {
      blocks.push(currentBlock);
      currentBlock = [row];
    } else {
      currentBlock.push(row);
    }
  }
  if (currentBlock.length > 0) blocks.push(currentBlock);

  const pages: FlatRow[][] = [];
  let currentPage: FlatRow[] = [];

  for (const block of blocks) {
    if (block.length <= maxRowsPerSlide) {
      if (currentPage.length + block.length <= maxRowsPerSlide) {
        currentPage.push(...block);
      } else {
        if (currentPage.length > 0) pages.push(currentPage);
        currentPage = [...block];
      }
      continue;
    }

    // Block itself is larger than a single slide: split across slides with "(cont.)" header
    const headerRow = block[0].item.type === 'group' ? block[0] : null;
    const bodyRows = headerRow ? block.slice(1) : block;
    let cursor = 0;

    while (cursor < bodyRows.length) {
      const needHeader = Boolean(headerRow);
      const room = maxRowsPerSlide - currentPage.length;
      const minNeeded = needHeader ? 3 : 1;

      if (room < minNeeded && currentPage.length > 0) {
        pages.push(currentPage);
        currentPage = [];
      }

      const avail = maxRowsPerSlide - currentPage.length;
      if (headerRow) {
        const isContinuation = cursor > 0;
        const pageHeader: FlatRow = isContinuation
          ? {
              ...headerRow,
              item: {
                ...headerRow.item,
                name: `${headerRow.item.name} (cont.)`,
              },
            }
          : headerRow;
        currentPage.push(pageHeader);
        const take = Math.max(1, avail - 1);
        currentPage.push(...bodyRows.slice(cursor, cursor + take));
        cursor += take;
      } else {
        const take = Math.max(1, avail);
        currentPage.push(...bodyRows.slice(cursor, cursor + take));
        cursor += take;
      }

      if (currentPage.length >= maxRowsPerSlide) {
        pages.push(currentPage);
        currentPage = [];
      }
    }
  }

  if (currentPage.length > 0) pages.push(currentPage);
  return pages;
}

interface PageRenderMeta {
  pageIndex: number;
  pageCount: number;
  exactWidth?: number;
  exactHeight?: number;
  allRowsForLegend?: FlatRow[];
  precomputedLegend?: { title?: string; entries: LegendEntry[] };
}

function renderSinglePageSvg(
  project: GanttProject,
  options: ExportOptions,
  layout: ChartLayout,
  sidebarW: number,
  nameColWidth: number,
  colWidth: number,
  visibleColumns: string[],
  effectiveTimelineW: number,
  pad: number,
  isTightPreset: boolean,
  pageMeta: PageRenderMeta,
): string {
  const { settings } = project;
  const theme = THEME_TOKENS[settings.theme];

  const titleBlockH = options.includeHeader
    ? isTightPreset
      ? project.subtitle
        ? 48
        : 32
      : project.subtitle
        ? 64
        : 44
    : 0;

  const legend =
    pageMeta.precomputedLegend ??
    buildLegendEntries(pageMeta.allRowsForLegend ?? layout.rows, project);
  const showLegend = options.includeLegend && settings.showLegend && legend.entries.length > 0;
  const legendH = showLegend ? (isTightPreset ? 30 : 38) : 0;

  const chartBoxW = sidebarW + effectiveTimelineW;
  const naturalTotalW = pad * 2 + chartBoxW;
  const totalW = pageMeta.exactWidth ? Math.max(pageMeta.exactWidth, naturalTotalW) : naturalTotalW;
  const innerChartBoxW = totalW - pad * 2;
  const innerTimelineW = innerChartBoxW - sidebarW;

  const naturalChartBoxH = layout.headerHeight + layout.bodyHeight;
  const totalH = pageMeta.exactHeight
    ? pageMeta.exactHeight
    : pad * 2 + titleBlockH + naturalChartBoxH + legendH;
  const chartBoxH = Math.max(
    naturalChartBoxH,
    totalH - pad * 2 - titleBlockH - legendH,
  );
  const innerBodyH = chartBoxH - layout.headerHeight;

  const chartX = pad;
  const chartY = pad + titleBlockH;
  const timelineX = chartX + sidebarW;
  const bodyY = chartY + layout.headerHeight;

  // Responsive typography when dense single-slide mode shrinks rowHeight below 28px
  const denseScale = layout.rowHeight < 28;
  const groupFontSize = denseScale
    ? Math.max(9, Math.min(11.5, Number((layout.rowHeight * 0.56).toFixed(1))))
    : 12;
  const rowFontSize = denseScale
    ? Math.max(8.5, Math.min(11, Number((layout.rowHeight * 0.54).toFixed(1))))
    : 11.5;
  const metaFontSize = denseScale
    ? Math.max(8, Math.min(9.5, Number((layout.rowHeight * 0.48).toFixed(1))))
    : 10;
  const charmSize = denseScale
    ? Math.max(8, Math.min(11, Math.round(layout.rowHeight * 0.54)))
    : 12;
  const barFontSize = denseScale
    ? Math.max(8.5, Math.min(10.5, Number((layout.rowHeight * 0.5).toFixed(1))))
    : 11.5;

  const sharp = Boolean(options.sharpCorners);
  const outerCardRx = sharp ? 0 : 14;
  const chartFrameRx = sharp ? 0 : 10;
  const getBarRx = (geomBarH: number, depth: number) =>
    sharp ? 0 : geomBarH < 14 ? 3 : depth >= 2 ? 5 : 6;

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
    `<clipPath id="pg-chart-clip"><rect x="${chartX}" y="${chartY}" width="${innerChartBoxW}" height="${chartBoxH}" rx="${chartFrameRx}" ry="${chartFrameRx}"/></clipPath>`,
  );
  parts.push(
    `<clipPath id="pg-timeline-clip"><rect x="${timelineX}" y="${bodyY}" width="${innerTimelineW}" height="${innerBodyH}"/></clipPath>`,
  );

  for (const geom of layout.rowGeometries) {
    if (geom.kind === 'task' && geom.progressWidth > 0) {
      const rx = getBarRx(geom.barHeight, geom.row.depth);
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
      `<rect x="0.5" y="0.5" width="${totalW - 1}" height="${totalH - 1}" rx="${outerCardRx}" ry="${outerCardRx}" fill="${theme.cardBg}" stroke="${theme.cardBorder}" stroke-width="1"/>`,
    );
  }

  // Editorial Header + optional Slide 1 / N badge
  if (options.includeHeader) {
    const titleSize = isTightPreset ? 17.5 : 20;
    const titleY = pad + (isTightPreset ? 17 : 21);
    parts.push(
      `<text x="${pad}" y="${titleY}" fill="${theme.textPrimary}" font-size="${titleSize}" font-weight="650" letter-spacing="-0.02em">${escapeXml(project.title)}</text>`,
    );
    if (project.subtitle) {
      parts.push(
        `<text x="${pad}" y="${titleY + (isTightPreset ? 17 : 21)}" fill="${theme.textSecondary}" font-size="${isTightPreset ? 11.5 : 13}" font-weight="400">${escapeXml(project.subtitle)}</text>`,
      );
    }
    if (pageMeta.pageCount > 1) {
      const badgeLabel = `Slide ${pageMeta.pageIndex + 1} / ${pageMeta.pageCount}`;
      const badgeW = estimateTextWidth(badgeLabel, 10.5) + 18;
      const bx = totalW - pad - badgeW;
      const by = pad + 4;
      parts.push(
        `<rect x="${bx}" y="${by}" width="${badgeW}" height="22" rx="${sharp ? 0 : 11}" fill="${theme.headerBg}" stroke="${theme.divider}" stroke-width="1"/>`,
      );
      parts.push(
        `<text x="${bx + badgeW / 2}" y="${by + 14.5}" text-anchor="middle" fill="${theme.textSecondary}" font-size="10.5" font-weight="600" class="pg-num">${escapeXml(badgeLabel)}</text>`,
      );
    }
  }

  // Inner chart container
  parts.push(`<g clip-path="url(#pg-chart-clip)">`);
  parts.push(
    `<rect x="${chartX}" y="${chartY}" width="${innerChartBoxW}" height="${chartBoxH}" fill="${theme.cardBg}"/>`,
  );

  // Header background band
  parts.push(
    `<rect x="${chartX}" y="${chartY}" width="${innerChartBoxW}" height="${layout.headerHeight}" fill="${theme.headerBg}"/>`,
  );

  // Sidebar column headers
  const headerBaselineY = chartY + layout.headerHeight - 12;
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
    const dateColX = chartX + nameColWidth + visibleColumns.length * colWidth;
    parts.push(
      `<line x1="${dateColX}" y1="${chartY}" x2="${dateColX}" y2="${chartY + chartBoxH}" stroke="${theme.gridLine}" stroke-width="1"/>`,
    );
    parts.push(
      `<text x="${chartX + sidebarW - 9}" y="${headerBaselineY}" text-anchor="end" fill="${theme.textMuted}" font-size="9.5" font-weight="600" letter-spacing="0.05em">START</text>`,
    );
  }

  // Row backgrounds & horizontal hairlines
  for (const geom of layout.rowGeometries) {
    const ry = bodyY + geom.y;
    if (geom.row.item.type === 'group') {
      parts.push(
        `<rect x="${chartX}" y="${ry}" width="${innerChartBoxW}" height="${geom.height}" fill="${theme.rowAltBg}"/>`,
      );
    }
    parts.push(
      `<line x1="${chartX}" y1="${ry + geom.height}" x2="${chartX + innerChartBoxW}" y2="${ry + geom.height}" stroke="${theme.gridLine}" stroke-width="1"/>`,
    );
  }

  // Weekend shading bands in timeline
  for (const band of layout.weekendBands) {
    parts.push(
      `<rect x="${timelineX + band.x}" y="${bodyY}" width="${band.width}" height="${innerBodyH}" fill="${theme.weekendBg}" opacity="0.85"/>`,
    );
  }

  // Vertical timeline grid lines
  for (const gl of layout.gridLines) {
    const gx = timelineX + gl.x;
    parts.push(
      `<line x1="${gx}" y1="${bodyY}" x2="${gx}" y2="${bodyY + innerBodyH}" stroke="${gl.isMajor ? theme.gridMajorLine : theme.gridLine}" stroke-width="1"/>`,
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
        `<text x="${tx + 10}" y="${chartY + 16}" fill="${theme.textSecondary}" font-size="11" font-weight="600" class="pg-num">${escapeXml(tick.label)}</text>`,
      );
    }
  }

  parts.push(
    `<line x1="${timelineX}" y1="${chartY + layout.topHeaderHeight}" x2="${chartX + innerChartBoxW}" y2="${chartY + layout.topHeaderHeight}" stroke="${theme.gridLine}" stroke-width="1"/>`,
  );

  // Time Axis Bottom Tier
  const botTierH = layout.headerHeight - layout.topHeaderHeight;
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
      if (tick.subLabel && botTierH >= 24) {
        parts.push(
          `<text x="${labelCenter}" y="${chartY + layout.topHeaderHeight + 11}" text-anchor="middle" fill="${theme.textMuted}" font-size="9" font-weight="500">${escapeXml(tick.subLabel)}</text>`,
        );
        parts.push(
          `<text x="${labelCenter}" y="${chartY + layout.topHeaderHeight + 22}" text-anchor="middle" fill="${theme.textSecondary}" font-size="10" font-weight="600" class="pg-num">${escapeXml(tick.label)}</text>`,
        );
      } else {
        parts.push(
          `<text x="${labelCenter}" y="${chartY + layout.topHeaderHeight + Math.round(botTierH * 0.66)}" text-anchor="middle" fill="${theme.textMuted}" font-size="10" font-weight="500" class="pg-num">${escapeXml(tick.label)}</text>`,
        );
      }
    }
  }

  // Sidebar rows (left panel + dynamic metadata columns)
  for (const geom of layout.rowGeometries) {
    const { row } = geom;
    const swatch = getSwatch(settings.palette, row.resolvedColor, settings.theme);
    const indentPx = 12 + row.depth * (denseScale ? 11 : 14);
    const cy = bodyY + geom.centerY;
    const textBaseline = cy + rowFontSize * 0.34;

    for (let d = 0; d < row.depth; d++) {
      const gx = chartX + 12 + d * (denseScale ? 11 : 14) + 4;
      parts.push(
        `<line x1="${gx}" y1="${bodyY + geom.y}" x2="${gx}" y2="${bodyY + geom.y + geom.height}" stroke="${theme.gridLine}" stroke-width="1"/>`,
      );
    }

    if (row.item.type === 'group') {
      if (row.resolvedIcon) {
        const boxS = denseScale ? Math.max(12, Math.min(15, layout.rowHeight - 3)) : 18;
        const iconS = Math.max(8, boxS - 6);
        parts.push(
          `<rect x="${chartX + indentPx - 2}" y="${cy - boxS / 2}" width="${boxS}" height="${boxS}" rx="${sharp ? 0 : denseScale ? 3.5 : 5}" fill="${swatch.softBg}"/>`,
        );
        parts.push(
          renderCharmSvgString(
            row.resolvedIcon,
            chartX + indentPx - 2 + (boxS - iconS) / 2,
            cy - iconS / 2,
            iconS,
            swatch.bar,
          ),
        );
        const maxTextW = nameColWidth - (indentPx + boxS + 8);
        parts.push(
          `<text x="${chartX + indentPx + boxS + 3}" y="${textBaseline}" fill="${theme.textPrimary}" font-size="${groupFontSize}" font-weight="650">${escapeXml(truncateText(row.item.name, maxTextW, groupFontSize))}</text>`,
        );
      } else {
        parts.push(
          `<circle cx="${chartX + indentPx + 4}" cy="${cy}" r="${denseScale ? 2.5 : 3.5}" fill="${swatch.bar}"/>`,
        );
        const maxTextW = nameColWidth - (indentPx + 20);
        parts.push(
          `<text x="${chartX + indentPx + 14}" y="${textBaseline}" fill="${theme.textPrimary}" font-size="${groupFontSize}" font-weight="650">${escapeXml(truncateText(row.item.name, maxTextW, groupFontSize))}</text>`,
        );
      }
    } else if (row.item.type === 'milestone') {
      const dx = chartX + indentPx + 4;
      if (row.resolvedIcon) {
        parts.push(
          renderCharmSvgString(
            row.resolvedIcon,
            chartX + indentPx - 1,
            cy - charmSize / 2,
            charmSize,
            swatch.bar,
          ),
        );
      } else {
        const ds = denseScale ? 5.5 : 7;
        parts.push(
          `<rect x="${dx - ds / 2}" y="${cy - ds / 2}" width="${ds}" height="${ds}" rx="${sharp ? 0 : 1}" fill="${swatch.bar}" transform="rotate(45 ${dx} ${cy})"/>`,
        );
      }
      const dateStr = layout.spansMultipleYears
        ? formatShortDateWithYear(row.item.date)
        : formatShortDate(row.item.date);
      const maxTextW = nameColWidth - (indentPx + charmSize + 10);
      parts.push(
        `<text x="${chartX + indentPx + charmSize + 4}" y="${textBaseline}" fill="${theme.textPrimary}" font-size="${rowFontSize}" font-weight="550">${escapeXml(truncateText(row.item.name, maxTextW, rowFontSize))}</text>`,
      );
      parts.push(
        `<text x="${chartX + sidebarW - 8}" y="${cy + metaFontSize * 0.34}" text-anchor="end" fill="${theme.textMuted}" font-size="${metaFontSize}" class="pg-num">${escapeXml(dateStr)}</text>`,
      );
    } else {
      if (row.resolvedIcon) {
        parts.push(
          renderCharmSvgString(
            row.resolvedIcon,
            chartX + indentPx - 1,
            cy - charmSize / 2,
            charmSize,
            swatch.bar,
          ),
        );
      } else {
        const dotS = denseScale ? 4.5 : 6;
        parts.push(
          `<rect x="${chartX + indentPx + 1}" y="${cy - dotS / 2}" width="${dotS}" height="${dotS}" rx="${sharp ? 0 : 1.5}" fill="${swatch.bar}" opacity="${row.depth >= 2 ? '0.75' : '1'}"/>`,
        );
      }
      const dateStr = layout.spansMultipleYears
        ? formatShortDateWithYear(row.item.start)
        : formatShortDate(row.item.start);
      const maxTextW = nameColWidth - (indentPx + charmSize + 10);
      parts.push(
        `<text x="${chartX + indentPx + charmSize + 4}" y="${textBaseline}" fill="${row.depth >= 2 ? theme.textSecondary : theme.textPrimary}" font-size="${rowFontSize}" font-weight="${row.depth >= 2 ? '450' : '500'}">${escapeXml(truncateText(row.item.name, maxTextW, rowFontSize))}</text>`,
      );
      parts.push(
        `<text x="${chartX + sidebarW - 8}" y="${cy + metaFontSize * 0.34}" text-anchor="end" fill="${theme.textMuted}" font-size="${metaFontSize}" class="pg-num">${escapeXml(dateStr)}</text>`,
      );
    }

    // Dynamic metadata column values
    visibleColumns.forEach((colName, cIdx) => {
      const val = getItemFieldValue(row.item, colName);
      if (!val) return;
      const colX = chartX + nameColWidth + cIdx * colWidth;
      const isColorDriver = settings.colorByField === colName && row.item.type !== 'group';
      const valIcon = getFieldValueIcon(project, colName, val);
      const valIconS = Math.max(8, Math.min(10, Math.round(layout.rowHeight * 0.48)));
      const iconW = valIcon ? valIconS + 3 : 0;
      const display = truncateText(val, colWidth - 12 - iconW, metaFontSize);

      if (isColorDriver && !denseScale) {
        const pillH = Math.min(17, layout.rowHeight - 6);
        const pillW = Math.min(colWidth - 8, estimateTextWidth(display, metaFontSize) + iconW + 10);
        parts.push(
          `<rect x="${colX + 4}" y="${cy - pillH / 2}" width="${pillW}" height="${pillH}" rx="${sharp ? 0 : pillH / 2}" fill="${swatch.softBg}"/>`,
        );
        if (valIcon) {
          parts.push(
            renderCharmSvgString(valIcon, colX + 8, cy - valIconS / 2, valIconS, swatch.softText),
          );
        }
        parts.push(
          `<text x="${colX + 10 + iconW}" y="${cy + metaFontSize * 0.34}" fill="${swatch.softText}" font-size="${metaFontSize}" font-weight="600" class="pg-num">${escapeXml(display)}</text>`,
        );
      } else {
        const txtColor = isColorDriver ? swatch.bar : theme.textSecondary;
        if (valIcon) {
          parts.push(
            renderCharmSvgString(valIcon, colX + 6, cy - valIconS / 2, valIconS, txtColor),
          );
        }
        parts.push(
          `<text x="${colX + 7 + iconW}" y="${cy + metaFontSize * 0.34}" fill="${txtColor}" font-size="${metaFontSize}" font-weight="${isColorDriver ? '600' : '500'}" class="pg-num">${escapeXml(display)}</text>`,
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
        `<path d="${edge.path}" fill="none" stroke="${theme.dependencyLine}" stroke-width="${denseScale ? 1.1 : 1.35}" stroke-linecap="round" stroke-linejoin="round" opacity="0.86"/>`,
      );
      parts.push(`<path d="${edge.arrowPath}" fill="${theme.dependencyLine}" opacity="0.9"/>`);
    }
    parts.push(`</g>`);
  }

  for (const geom of layout.rowGeometries) {
    const swatch = getSwatch(settings.palette, geom.row.resolvedColor, settings.theme);

    if (geom.kind === 'summary') {
      const bx = timelineX + geom.barX;
      const by = bodyY + geom.barY;
      const bw = geom.barWidth;
      const bh = denseScale ? 5 : geom.barHeight;
      const adjBy = bodyY + geom.centerY - bh / 2;
      const capH = denseScale ? 3 : 5;

      if (sharp) {
        parts.push(
          `<path d="M ${bx} ${adjBy} H ${bx + bw} V ${adjBy + bh + capH} L ${bx + bw - 4} ${adjBy + bh} H ${bx + 4} L ${bx} ${adjBy + bh + capH} Z" fill="${swatch.summaryFill}" opacity="0.28"/>`,
        );
        parts.push(
          `<rect x="${bx}" y="${adjBy}" width="${bw}" height="${bh}" rx="0" fill="${swatch.summaryFill}" opacity="0.88"/>`,
        );
      } else {
        parts.push(
          `<path d="M ${bx} ${adjBy + 2} Q ${bx} ${adjBy} ${bx + 2} ${adjBy} H ${bx + bw - 2} Q ${bx + bw} ${adjBy} ${bx + bw} ${adjBy + 2} V ${adjBy + bh + capH} L ${bx + bw - 4} ${adjBy + bh} H ${bx + 4} L ${bx} ${adjBy + bh + capH} Z" fill="${swatch.summaryFill}" opacity="0.28"/>`,
        );
        parts.push(
          `<rect x="${bx}" y="${adjBy}" width="${bw}" height="${bh}" rx="2.5" fill="${swatch.summaryFill}" opacity="0.88"/>`,
        );
      }
      if (geom.labelPlacement === 'right' && geom.labelText && !denseScale) {
        parts.push(
          `<text x="${timelineX + geom.labelX}" y="${bodyY + geom.centerY + 3.5}" fill="${theme.textMuted}" font-size="10.5" font-weight="600" class="pg-num">${escapeXml(geom.labelText)}</text>`,
        );
      }
      void by;
    } else if (geom.kind === 'task') {
      const bx = timelineX + geom.barX;
      const by = bodyY + geom.barY;
      const rx = getBarRx(geom.barHeight, geom.row.depth);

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
        if (geom.row.resolvedIcon && geom.barHeight >= 15) {
          parts.push(
            renderCharmSvgString(
              geom.row.resolvedIcon,
              timelineX + Math.max(0, geom.barX) + 8,
              bodyY + geom.centerY - 6,
              12,
              swatch.textOnBar,
            ),
          );
        }
        parts.push(
          `<text x="${timelineX + geom.labelX}" y="${bodyY + geom.centerY + barFontSize * 0.34}" fill="${swatch.textOnBar}" font-size="${barFontSize}" font-weight="550">${escapeXml(geom.labelText)}</text>`,
        );
        if (geom.secondaryLabel) {
          parts.push(
            `<text x="${bx + geom.barWidth + 9}" y="${bodyY + geom.centerY + 3.5}" fill="${theme.textMuted}" font-size="11" font-weight="450">${escapeXml(geom.secondaryLabel)}</text>`,
          );
        }
      } else if (geom.labelPlacement === 'right') {
        if (geom.row.resolvedIcon && geom.barWidth >= 24 && geom.barHeight >= 15) {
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
          `<text x="${timelineX + geom.labelX}" y="${bodyY + geom.centerY + barFontSize * 0.34}" fill="${theme.textPrimary}" font-size="${barFontSize}" font-weight="500">${escapeXml(combined)}</text>`,
        );
      } else if (geom.row.resolvedIcon && geom.barWidth >= 22 && geom.barHeight >= 14) {
        parts.push(
          renderCharmSvgString(
            geom.row.resolvedIcon,
            bx + geom.barWidth / 2 - 5.5,
            bodyY + geom.centerY - 5.5,
            11,
            swatch.textOnBar,
          ),
        );
      }
    } else if (geom.kind === 'milestone') {
      const cx = timelineX + geom.milestoneCx;
      const cy = bodyY + geom.centerY;
      const s = geom.milestoneSize;
      parts.push(
        `<rect x="${cx - s / 2}" y="${cy - s / 2}" width="${s}" height="${s}" rx="${sharp ? 0 : denseScale ? 1.5 : 2.5}" fill="${swatch.bar}" stroke="${theme.milestoneHalo}" stroke-width="${denseScale ? 1.5 : 2}" transform="rotate(45 ${cx} ${cy})"/>`,
      );
      if (geom.labelPlacement === 'right' && geom.labelText) {
        const combined = geom.secondaryLabel
          ? `${geom.labelText} · ${geom.secondaryLabel}`
          : geom.labelText;
        parts.push(
          `<text x="${timelineX + geom.labelX}" y="${cy + barFontSize * 0.34}" fill="${theme.textPrimary}" font-size="${barFontSize}" font-weight="600">${escapeXml(combined)}</text>`,
        );
      }
    }
  }
  parts.push(`</g>`);

  // Today vertical indicator line & header pill
  if (layout.todayX !== null) {
    const tx = timelineX + layout.todayX;
    parts.push(
      `<line x1="${tx}" y1="${bodyY}" x2="${tx}" y2="${bodyY + innerBodyH}" stroke="${theme.todayLine}" stroke-width="1.5" stroke-dasharray="4 3"/>`,
    );
    parts.push(
      `<rect x="${tx - 22}" y="${bodyY - 16}" width="44" height="16" rx="${sharp ? 0 : 8}" fill="${theme.todayBadgeBg}"/>`,
    );
    parts.push(
      `<text x="${tx}" y="${bodyY - 5}" text-anchor="middle" fill="${theme.todayBadgeText}" font-size="9.5" font-weight="700">TODAY</text>`,
    );
  }

  parts.push(
    `<line x1="${chartX}" y1="${bodyY}" x2="${chartX + innerChartBoxW}" y2="${bodyY}" stroke="${theme.divider}" stroke-width="1"/>`,
  );
  parts.push(
    `<line x1="${timelineX}" y1="${chartY}" x2="${timelineX}" y2="${chartY + chartBoxH}" stroke="${theme.divider}" stroke-width="1"/>`,
  );
  parts.push(`</g>`);

  parts.push(
    `<rect x="${chartX + 0.5}" y="${chartY + 0.5}" width="${innerChartBoxW - 1}" height="${chartBoxH - 1}" rx="${chartFrameRx}" ry="${chartFrameRx}" fill="none" stroke="${theme.cardBorder}" stroke-width="1"/>`,
  );

  // Editorial Legend footer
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
          `<rect x="${cursorX}" y="${legendY - 9}" width="10" height="10" rx="${sharp ? 0 : 3}" fill="${entry.color}"/>`,
        );
        parts.push(
          `<text x="${cursorX + 15}" y="${legendY}" fill="${theme.textSecondary}" font-size="11.5" font-weight="500">${escapeXml(entry.label)}</text>`,
        );
        cursorX += 15 + estimateTextWidth(entry.label, 11.5) + 18;
      }
    }

    parts.push(
      `<rect x="${cursorX + 2}" y="${legendY - 8}" width="7" height="7" rx="${sharp ? 0 : 1.2}" fill="${theme.textMuted}" transform="rotate(45 ${cursorX + 5.5} ${legendY - 4.5})"/>`,
    );
    parts.push(
      `<text x="${cursorX + 16}" y="${legendY}" fill="${theme.textMuted}" font-size="11.5" font-weight="500">Milestone</text>`,
    );
  }

  parts.push(`</g>`);
  parts.push(`</svg>`);

  return parts.join('\n');
}

export interface ExportPlan {
  project: GanttProject;
  options: ExportOptions;
  layoutOptions: LayoutOptions;
  presetInfo: ExportPresetInfo;
  isTightPreset: boolean;
  useTightBounds: boolean;
  densityOverride: LayoutOptions['densityOverride'];
  effectiveBarLabels: BarLabelMode;
  pad: number;
  visibleColumns: string[];
  colWidth: number;
  nameColWidth: number;
  sidebarW: number;
  sharedBounds: { startDay: number; endDay: number };
  fittedDayWidth: number;
  fittedAxisZoom: ZoomLevel;
  targetTimelineW: number | null;
  legend: { title?: string; entries: LegendEntry[] };
  allRows: FlatRow[];
  rowPages: FlatRow[][];
  pageCount: number;
  comfortableSlideRowH: number;
  availableBodyH: number;
  hasExplicitEndClip: boolean;
}

/**
 * Plans all export pages once (single layout probe + single metadata/legend pass)
 * so UI previews can lazily render only the currently viewed slide via `renderExportPage()`.
 */
export function planExportPages(
  project: GanttProject,
  partialOptions: Partial<ExportOptions> = {},
  layoutOptions: LayoutOptions = {},
): ExportPlan {
  const presetInfo =
    EXPORT_PRESETS[partialOptions.preset ?? DEFAULT_EXPORT_OPTIONS.preset] ??
    EXPORT_PRESETS.auto;
  const options: ExportOptions = {
    ...DEFAULT_EXPORT_OPTIONS,
    padding: presetInfo.defaultPadding,
    tightBounds: presetInfo.defaultTight,
    compactRows: presetInfo.defaultCompact,
    sharpCorners: presetInfo.defaultSharpCorners,
    barLabels: presetInfo.defaultBarLabels,
    background: presetInfo.defaultBackground,
    includeHeader: presetInfo.defaultIncludeHeader,
    includeLegend: presetInfo.defaultIncludeLegend,
    includeColumns: presetInfo.defaultIncludeColumns,
    ...partialOptions,
  };
  const isTightPreset = Boolean(presetInfo.targetWidth);
  const useTightBounds = options.tightBounds || isTightPreset;
  const densityOverride =
    layoutOptions.densityOverride ??
    (options.compactRows
      ? 'compact'
      : project.settings.density === 'dense'
        ? 'dense'
        : 'comfortable');
  const effectiveBarLabels: BarLabelMode =
    partialOptions.barLabels ?? presetInfo.defaultBarLabels;
  const continuousRowHeightOverride =
    !presetInfo.targetHeight && options.compactRows && presetInfo.compactRowHeight
      ? presetInfo.compactRowHeight
      : undefined;

  const { settings } = project;
  const pad =
    options.background === 'card'
      ? (partialOptions.padding ?? presetInfo.defaultPadding)
      : 6;

  const visibleColumns = options.includeColumns ? (settings.visibleColumns ?? []) : [];
  const colWidth = isTightPreset ? 68 : 84;
  const dateColWidth = 52;
  const metaTotalWidth = visibleColumns.length * colWidth;

  let nameColWidth = Math.max(240, options.sidebarWidth - dateColWidth);
  if (presetInfo.targetWidth) {
    const maxSidebarAllowed = Math.floor(presetInfo.targetWidth * 0.42);
    nameColWidth = Math.max(
      195,
      Math.min(255, maxSidebarAllowed - metaTotalWidth - dateColWidth),
    );
  }
  const sidebarW = nameColWidth + metaTotalWidth + dateColWidth;

  const metadataFields =
    layoutOptions.metadataFields ??
    collectMetadataFields(project.items, settings.visibleColumns);

  // Resolve custom export date range (explicit ExportOptions override takes precedence over active view filter)
  const explicitExportRange: DateRangeFilter | undefined =
    options.dateRangeMode === 'custom' &&
    (options.customStartDate.trim() || options.customEndDate.trim())
      ? {
          start: options.customStartDate.trim() || null,
          end: options.customEndDate.trim() || null,
          hideOutside: options.hideOutsideDateRange,
        }
      : undefined;

  const effectiveDateRange = normalizeDateRange(
    explicitExportRange ?? layoutOptions.dateRangeOverride ?? layoutOptions.filter?.dateRange,
  );
  const hasExplicitEndClip = effectiveDateRange.end !== null;

  // Full probe layout to compute unified date bounds, row list, and fitted dayWidth once
  const probe = computeChartLayout(project, {
    ...layoutOptions,
    dateRangeOverride: explicitExportRange ?? layoutOptions.dateRangeOverride,
    metadataFields,
    tightBounds: useTightBounds,
    densityOverride,
    rowHeightOverride: continuousRowHeightOverride,
    barLabelMode: effectiveBarLabels,
  });

  const sharedBounds = { startDay: probe.startDay, endDay: probe.endDay };
  const spanDays = Math.max(1, probe.totalDays);

  let fittedDayWidth = probe.dayWidth;
  let fittedAxisZoom: ZoomLevel = layoutOptions.axisZoomOverride ?? settings.zoom;
  let targetTimelineW: number | null = null;

  if (presetInfo.targetWidth) {
    targetTimelineW = Math.max(420, presetInfo.targetWidth - pad * 2 - sidebarW);
    const pass1DayW = Math.max(0.02, Math.min(48, targetTimelineW / spanDays));
    const pass1Zoom = pickBestTickZoom(pass1DayW);
    const pass1Layout = computeChartLayout(project, {
      ...layoutOptions,
      boundsOverride: sharedBounds,
      rowsOverride: probe.rows,
      skipFilterAndSort: true,
      tightBounds: true,
      densityOverride,
      barLabelMode: effectiveBarLabels,
      dayWidthOverride: pass1DayW,
      axisZoomOverride: pass1Zoom,
    });

    const overflowPx = hasExplicitEndClip ? 0 : measureRightOverflow(pass1Layout);
    if (overflowPx > 0 && targetTimelineW - overflowPx - 2 >= 260) {
      fittedDayWidth = Math.max(
        0.02,
        Math.min(48, (targetTimelineW - overflowPx - 2) / spanDays),
      );
      fittedAxisZoom = pickBestTickZoom(fittedDayWidth);
    } else {
      fittedDayWidth = pass1DayW;
      fittedAxisZoom = pass1Zoom;
    }
  }

  const legend = buildLegendEntries(probe.rows, project, metadataFields);

  let rowPages: FlatRow[][] = [probe.rows];
  let comfortableSlideRowH = options.compactRows ? 33 : 38;
  let availableBodyH = 0;

  if (presetInfo.targetWidth && presetInfo.targetHeight) {
    const exactH = presetInfo.targetHeight;
    const titleBlockH = options.includeHeader ? (project.subtitle ? 48 : 32) : 0;
    const legendH =
      options.includeLegend && settings.showLegend && legend.entries.length > 0 ? 30 : 0;

    if (options.slideFit === 'paginate') {
      const slideHeaderH = 52;
      availableBodyH = exactH - pad * 2 - titleBlockH - legendH - slideHeaderH;
      const maxRowsPerSlide = Math.max(8, Math.floor(availableBodyH / comfortableSlideRowH));
      rowPages = paginateRowsForSlides(probe.rows, maxRowsPerSlide);
    } else {
      const rowCount = Math.max(1, probe.rows.length);
      const estHeaderH = rowCount > 22 ? 46 : 52;
      availableBodyH = exactH - pad * 2 - titleBlockH - legendH - estHeaderH;
      rowPages = [probe.rows];
    }
  }

  return {
    project,
    options,
    layoutOptions,
    presetInfo,
    isTightPreset,
    useTightBounds,
    densityOverride,
    effectiveBarLabels,
    pad,
    visibleColumns,
    colWidth,
    nameColWidth,
    sidebarW,
    sharedBounds,
    fittedDayWidth,
    fittedAxisZoom,
    targetTimelineW,
    legend,
    allRows: probe.rows,
    rowPages,
    pageCount: rowPages.length,
    comfortableSlideRowH,
    availableBodyH,
    hasExplicitEndClip,
  };
}

/**
 * Renders a single page from an `ExportPlan` in O(rows_on_page) time without
 * rescanning the full project.
 */
export function renderExportPage(plan: ExportPlan, pageIndex: number): string {
  const safeIdx = Math.max(0, Math.min(plan.pageCount - 1, pageIndex));
  const pageRows = plan.rowPages[safeIdx] ?? [];
  const {
    project,
    options,
    layoutOptions,
    presetInfo,
    isTightPreset,
    useTightBounds,
    densityOverride,
    effectiveBarLabels,
    pad,
    visibleColumns,
    colWidth,
    nameColWidth,
    sidebarW,
    sharedBounds,
    fittedDayWidth,
    fittedAxisZoom,
    targetTimelineW,
    legend,
    allRows,
    comfortableSlideRowH,
    availableBodyH,
    hasExplicitEndClip,
  } = plan;

  if (presetInfo.targetWidth && presetInfo.targetHeight) {
    const exactW = presetInfo.targetWidth;
    const exactH = presetInfo.targetHeight;

    if (options.slideFit === 'paginate') {
      const rowH = Math.min(
        comfortableSlideRowH,
        Math.max(22, Math.floor(availableBodyH / Math.max(1, pageRows.length))),
      );
      const pageLayout = computeChartLayout(project, {
        ...layoutOptions,
        boundsOverride: sharedBounds,
        rowsOverride: pageRows,
        skipFilterAndSort: true,
        tightBounds: true,
        rowHeightOverride: rowH,
        barLabelMode: effectiveBarLabels,
        dayWidthOverride: fittedDayWidth,
        axisZoomOverride: fittedAxisZoom,
      });
      const effW = targetTimelineW ?? pageLayout.timelineWidth;
      return renderSinglePageSvg(
        project,
        options,
        pageLayout,
        sidebarW,
        nameColWidth,
        colWidth,
        visibleColumns,
        effW,
        pad,
        true,
        {
          pageIndex: safeIdx,
          pageCount: plan.pageCount,
          exactWidth: exactW,
          exactHeight: exactH,
          allRowsForLegend: allRows,
          precomputedLegend: legend,
        },
      );
    }

    const rowCount = Math.max(1, pageRows.length);
    const singleRowH = Math.max(13, Math.min(38, Math.floor(availableBodyH / rowCount)));
    const singleLayout = computeChartLayout(project, {
      ...layoutOptions,
      boundsOverride: sharedBounds,
      rowsOverride: pageRows,
      skipFilterAndSort: true,
      tightBounds: true,
      rowHeightOverride: singleRowH,
      barLabelMode: effectiveBarLabels,
      dayWidthOverride: fittedDayWidth,
      axisZoomOverride: fittedAxisZoom,
    });
    const effW = targetTimelineW ?? singleLayout.timelineWidth;
    return renderSinglePageSvg(
      project,
      options,
      singleLayout,
      sidebarW,
      nameColWidth,
      colWidth,
      visibleColumns,
      effW,
      pad,
      true,
      {
        pageIndex: 0,
        pageCount: 1,
        exactWidth: exactW,
        exactHeight: exactH,
        allRowsForLegend: allRows,
        precomputedLegend: legend,
      },
    );
  }

  // Single-page continuous layout (Full Scale, Report / Doc, Compact Embed)
  const continuousRowHeightOverride =
    options.compactRows && presetInfo.compactRowHeight ? presetInfo.compactRowHeight : undefined;
  const finalLayout = computeChartLayout(project, {
    ...layoutOptions,
    boundsOverride: sharedBounds,
    rowsOverride: pageRows,
    skipFilterAndSort: true,
    tightBounds: useTightBounds,
    densityOverride,
    rowHeightOverride: continuousRowHeightOverride,
    barLabelMode: effectiveBarLabels,
    dayWidthOverride: presetInfo.targetWidth ? fittedDayWidth : layoutOptions.dayWidthOverride,
    axisZoomOverride: presetInfo.targetWidth ? fittedAxisZoom : layoutOptions.axisZoomOverride,
  });

  const overflow = hasExplicitEndClip ? 0 : measureRightOverflow(finalLayout);
  const effW = targetTimelineW
    ? Math.max(targetTimelineW, finalLayout.timelineWidth + overflow)
    : finalLayout.timelineWidth + overflow;

  const isTightChrome = isTightPreset && options.compactRows;

  return renderSinglePageSvg(
    project,
    options,
    finalLayout,
    sidebarW,
    nameColWidth,
    colWidth,
    visibleColumns,
    effW,
    pad,
    isTightChrome,
    {
      pageIndex: 0,
      pageCount: 1,
      exactWidth: presetInfo.targetWidth,
      precomputedLegend: legend,
    },
  );
}

/**
 * Renders one or more deterministic SVG pages.
 * For PowerPoint 16:9 (`1600 × 900`), large schedules automatically paginate
 * into multiple locked-axis 16:9 slides (or squeeze cleanly onto 1 slide if `slideFit === 'single'`).
 */
export function renderExportPages(
  project: GanttProject,
  partialOptions: Partial<ExportOptions> = {},
  layoutOptions: LayoutOptions = {},
): string[] {
  const plan = planExportPages(project, partialOptions, layoutOptions);
  const out: string[] = [];
  for (let i = 0; i < plan.pageCount; i++) {
    out.push(renderExportPage(plan, i));
  }
  return out;
}

export function renderStandaloneSvg(
  project: GanttProject,
  partialOptions: Partial<ExportOptions> = {},
  layoutOptions: LayoutOptions = {},
): string {
  const plan = planExportPages(project, partialOptions, layoutOptions);
  return renderExportPage(plan, 0);
}
