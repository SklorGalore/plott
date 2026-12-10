import { describe, expect, it } from 'vitest';
import { getSvgDimensions, renderStandaloneSvg } from '@/core/renderSvg';
import { createDefaultProject, PROJECT_TEMPLATES } from '@/core/templates';

describe('renderStandaloneSvg', () => {
  it('produces valid standalone SVG containing header, bars, milestones, and legend', () => {
    const project = createDefaultProject();
    const svg = renderStandaloneSvg(project, {
      background: 'card',
      includeHeader: true,
      includeLegend: true,
    });

    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg.endsWith('</svg>')).toBe(true);
    expect(svg).toContain(project.title);
    expect(svg).toContain('WORKSTREAM / TASK');
    expect(svg).toContain('Milestone');
    expect(svg).toContain('TODAY');
    expect(svg).toContain('pg-dependencies');
  });

  it('renders custom hex colors in bars and legend', () => {
    const project = createDefaultProject();
    if (project.items[0].type === 'group') {
      project.items[0].color = '#2E8B57';
    }
    const svg = renderStandaloneSvg(project, { includeLegend: true });
    expect(svg).toContain('#2E8B57');
  });

  it('renders dynamic metadata columns, filtered rows, and semantic field legend in SVG', () => {
    const outageTpl = PROJECT_TEMPLATES.find((t) => t.id === 'grid-outages')!;
    const project = outageTpl.create();
    const svg = renderStandaloneSvg(
      project,
      { includeLegend: true },
      { filter: { query: '', fields: { Status: ['Forced'] } } },
    );

    expect(svg).toContain('VOLTAGE');
    expect(svg).toContain('STATUS');
    expect(svg).toContain('Status:');
    expect(svg).toContain('Oakridge Unit 1 Boiler Tube Repair');
    expect(svg).not.toContain('Line 3401 Breaker &amp; Relay Testing');
  });

  it('supports dark mode and transparent background without outer card rect', () => {
    const project = createDefaultProject();
    project.settings.theme = 'dark';
    project.settings.palette = 'nordic';

    const svg = renderStandaloneSvg(project, {
      background: 'transparent',
      includeHeader: false,
      includeLegend: false,
    });

    expect(svg).not.toContain('rx="14"');
    expect(svg).toContain('#0F1218'); // dark theme surface
    expect(svg).not.toContain('Milestone</text>');
  });

  it('fits PowerPoint 16:9 and Report presets tightly to their target slide/page widths', () => {
    const project = createDefaultProject();
    const autoDims = getSvgDimensions(renderStandaloneSvg(project, { preset: 'auto' }));
    const slideDims = getSvgDimensions(
      renderStandaloneSvg(project, { preset: 'slide-16-9', compactRows: true }),
    );
    const reportDims = getSvgDimensions(
      renderStandaloneSvg(project, { preset: 'report', compactRows: true }),
    );

    expect(slideDims.width).toBeLessThanOrEqual(1650);
    expect(slideDims.height).toBeLessThan(autoDims.height);
    expect(reportDims.width).toBeLessThanOrEqual(1160);
    expect(reportDims.width).toBeLessThan(slideDims.width);
  });
});
