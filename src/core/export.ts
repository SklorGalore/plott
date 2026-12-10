import { preloadIconsForProject } from './icons';
import type { LayoutOptions } from './layout';
import { renderStandaloneHtml } from './renderHtml';
import {
  getSvgDimensions,
  planExportPages,
  renderExportPage,
  renderStandaloneSvg,
} from './renderSvg';
import type { ExportOptions, GanttProject } from './types';

export const MAX_PNG_CANVAS_SIDE = 16_384;
export const MAX_PNG_CANVAS_AREA = 100_000_000;

export function exceedsPngCanvasLimit(width: number, height: number, scale: number): boolean {
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);
  return w > MAX_PNG_CANVAS_SIDE || h > MAX_PNG_CANVAS_SIDE || w * h > MAX_PNG_CANVAS_AREA;
}

function slugifyFilename(title: string): string {
  const clean = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || 'gantt-chart';
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadTextFile(
  content: string,
  filename: string,
  mimeType = 'text/plain;charset=utf-8',
): void {
  const blob = new Blob([content], { type: mimeType });
  triggerDownload(blob, filename);
}

export async function downloadSvgAsPng(
  svgString: string,
  filename: string,
  scale = 2,
): Promise<void> {
  const blob = await rasterizeSvgToPngBlob(svgString, scale);
  triggerDownload(blob, filename);
}

async function rasterizeSvgToPngBlob(svgString: string, scale = 2): Promise<Blob> {
  const { width, height } = getSvgDimensions(svgString);
  if (exceedsPngCanvasLimit(width, height, scale)) {
    throw new Error(
      `PNG dimensions (${Math.round(width * scale)} × ${Math.round(height * scale)} px) exceed browser canvas limits. Use SVG vector export, 1x scale, or paginated 16:9 slides.`,
    );
  }
  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Failed to rasterize SVG image.'));
      image.src = url;
    });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not acquire 2D canvas context.');
    }
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, width, height);

    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((blob) => resolve(blob), 'image/png'),
    );
    if (!pngBlob) {
      throw new Error('Failed to encode PNG.');
    }
    return pngBlob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function downloadSvg(
  project: GanttProject,
  options: Partial<ExportOptions> = {},
  layoutOptions: LayoutOptions = {},
  pageIndex?: number,
): Promise<void> {
  await preloadIconsForProject(project);
  const plan = planExportPages(project, options, layoutOptions);
  const slug = slugifyFilename(project.title);

  if (pageIndex !== undefined && pageIndex >= 0 && pageIndex < plan.pageCount) {
    const suffix = plan.pageCount > 1 ? `-slide-${pageIndex + 1}` : '';
    const svg = renderExportPage(plan, pageIndex);
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    triggerDownload(blob, `${slug}${suffix}.svg`);
    return;
  }

  for (let i = 0; i < plan.pageCount; i++) {
    const suffix = plan.pageCount > 1 ? `-slide-${i + 1}` : '';
    const svg = renderExportPage(plan, i);
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    triggerDownload(blob, `${slug}${suffix}.svg`);
    if (plan.pageCount > 1 && i < plan.pageCount - 1) {
      await new Promise((r) => setTimeout(r, 120));
    }
  }
}

export async function copySvgToClipboard(
  project: GanttProject,
  options: Partial<ExportOptions> = {},
  layoutOptions: LayoutOptions = {},
  pageIndex = 0,
): Promise<void> {
  await preloadIconsForProject(project);
  const plan = planExportPages(project, options, layoutOptions);
  const svgString = renderExportPage(plan, pageIndex);
  await navigator.clipboard.writeText(svgString);
}

export async function renderPngBlob(
  project: GanttProject,
  options: Partial<ExportOptions> = {},
  layoutOptions: LayoutOptions = {},
): Promise<Blob> {
  await preloadIconsForProject(project);
  const scale = options.scale ?? 2;
  const svgString = renderStandaloneSvg(project, options, layoutOptions);
  return rasterizeSvgToPngBlob(svgString, scale);
}

export async function downloadPng(
  project: GanttProject,
  options: Partial<ExportOptions> = {},
  layoutOptions: LayoutOptions = {},
  pageIndex?: number,
): Promise<void> {
  await preloadIconsForProject(project);
  const scale = options.scale ?? 2;
  const plan = planExportPages(project, options, layoutOptions);
  const slug = slugifyFilename(project.title);

  if (pageIndex !== undefined && pageIndex >= 0 && pageIndex < plan.pageCount) {
    const suffix = plan.pageCount > 1 ? `-slide-${pageIndex + 1}` : '';
    const svg = renderExportPage(plan, pageIndex);
    const blob = await rasterizeSvgToPngBlob(svg, scale);
    triggerDownload(blob, `${slug}${suffix}@${scale}x.png`);
    return;
  }

  for (let i = 0; i < plan.pageCount; i++) {
    const suffix = plan.pageCount > 1 ? `-slide-${i + 1}` : '';
    const svg = renderExportPage(plan, i);
    const blob = await rasterizeSvgToPngBlob(svg, scale);
    triggerDownload(blob, `${slug}${suffix}@${scale}x.png`);
    if (plan.pageCount > 1 && i < plan.pageCount - 1) {
      await new Promise((r) => setTimeout(r, 150));
    }
  }
}

export async function downloadHtml(
  project: GanttProject,
  options: Partial<ExportOptions> = {},
  layoutOptions: LayoutOptions = {},
): Promise<void> {
  await preloadIconsForProject(project);
  const html = renderStandaloneHtml(project, options, layoutOptions);
  const slug = slugifyFilename(project.title);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  triggerDownload(blob, `${slug}.html`);
}
