import { preloadIconsForProject } from './icons';
import type { LayoutOptions } from './layout';
import { renderStandaloneSvg } from './renderSvg';
import type { ExportOptions, GanttProject } from './types';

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

export async function downloadSvg(
  project: GanttProject,
  options: Partial<ExportOptions> = {},
  layoutOptions: LayoutOptions = {},
): Promise<void> {
  await preloadIconsForProject(project);
  const svgString = renderStandaloneSvg(project, options, layoutOptions);
  const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  triggerDownload(blob, `${slugifyFilename(project.title)}.svg`);
}

export async function copySvgToClipboard(
  project: GanttProject,
  options: Partial<ExportOptions> = {},
  layoutOptions: LayoutOptions = {},
): Promise<void> {
  await preloadIconsForProject(project);
  const svgString = renderStandaloneSvg(project, options, layoutOptions);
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

  const widthMatch = /width="(\d+)"/.exec(svgString);
  const heightMatch = /height="(\d+)"/.exec(svgString);
  const width = widthMatch ? Number(widthMatch[1]) : 1200;
  const height = heightMatch ? Number(heightMatch[1]) : 600;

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

export async function downloadPng(
  project: GanttProject,
  options: Partial<ExportOptions> = {},
  layoutOptions: LayoutOptions = {},
): Promise<void> {
  const scale = options.scale ?? 2;
  const blob = await renderPngBlob(project, options, layoutOptions);
  triggerDownload(blob, `${slugifyFilename(project.title)}@${scale}x.png`);
}
