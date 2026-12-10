import { describe, expect, it } from 'vitest';
import {
  getSvgDimensions,
  renderExportPages,
  renderStandaloneSvg,
} from '@/core/renderSvg';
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

  it('fits PowerPoint 16:9 (paginated deck & single-slide) and Report presets cleanly on the 40-outage schedule', () => {
    const bigTpl = PROJECT_TEMPLATES.find((t) => t.id === 'grid-outages-40')!;
    const project = bigTpl.create();

    // Paginated 16:9 deck -> multiple exact 1600 x 900 slides with badges
    const deckPages = renderExportPages(project, {
      preset: 'slide-16-9',
      slideFit: 'paginate',
      barLabels: 'inside',
      compactRows: true,
    });
    expect(deckPages.length).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < deckPages.length; i++) {
      const dims = getSvgDimensions(deckPages[i]);
      expect(dims.width).toBe(1600);
      expect(dims.height).toBe(900);
      expect(deckPages[i]).toContain(`Slide ${i + 1} / ${deckPages.length}`);
      // PowerPoint 16:9 defaults to sharp 90° corners
      expect(deckPages[i]).toContain('rx="0"');
      expect(deckPages[i]).not.toContain('rx="14"');
      expect(deckPages[i]).not.toContain('rx="10"');
    }

    // Explicitly turning sharpCorners off restores rounded corners
    const roundedSlide = renderStandaloneSvg(project, {
      preset: 'slide-16-9',
      sharpCorners: false,
    });
    expect(roundedSlide).toContain('rx="14"');
    expect(roundedSlide).toContain('rx="10"');

    // Single-slide 16:9 overview -> 1 exact 1600 x 900 slide containing all groups
    const singlePages = renderExportPages(project, {
      preset: 'slide-16-9',
      slideFit: 'single',
      barLabels: 'inside',
      compactRows: true,
    });
    expect(singlePages).toHaveLength(1);
    const singleDims = getSvgDimensions(singlePages[0]);
    expect(singleDims.width).toBe(1600);
    expect(singleDims.height).toBe(900);
    expect(singlePages[0]).toContain('North 500kV Bulk Corridor');
    expect(singlePages[0]).toContain('Condition Repairs &amp; Small Projects');

    // Report preset -> tight ~1120px page width
    const reportDims = getSvgDimensions(
      renderStandaloneSvg(project, { preset: 'report', barLabels: 'inside', compactRows: true }),
    );
    expect(reportDims.width).toBeLessThanOrEqual(1160);
  });

  it('differentiates all four export presets (PowerPoint 16:9, Report / Doc, Compact Embed, Full Scale)', () => {
    const outageTpl = PROJECT_TEMPLATES.find((t) => t.id === 'grid-outages')!;
    const project = outageTpl.create();

    const slideSvg = renderStandaloneSvg(project, { preset: 'slide-16-9' });
    const reportSvg = renderStandaloneSvg(project, { preset: 'report' });
    const compactSvg = renderStandaloneSvg(project, { preset: 'compact' });
    const fullSvg = renderStandaloneSvg(project, { preset: 'auto' });

    const slideDims = getSvgDimensions(slideSvg);
    const reportDims = getSvgDimensions(reportSvg);
    const compactDims = getSvgDimensions(compactSvg);
    const fullDims = getSvgDimensions(fullSvg);

    // Distinct dimensions & vertical density
    expect(slideDims).toEqual({ width: 1600, height: 900 });
    expect(reportDims.width).toBeLessThanOrEqual(1180);
    expect(compactDims.width).toBeLessThanOrEqual(980);
    expect(compactDims.height).toBeLessThan(reportDims.height); // 26px ultra-dense chromeless vs airy 42px report
    expect(fullDims.width).toBeGreaterThan(compactDims.width);

    // Distinct visual framing & chrome
    expect(slideSvg).toContain('rx="0"');
    expect(slideSvg).toContain(`${project.title}</text>`);
    expect(reportSvg).toContain('rx="14"');
    expect(reportSvg).toContain(`${project.title}</text>`);
    expect(reportSvg).toContain('VOLTAGE'); // metadata columns kept in report

    // Compact Embed is chromeless: transparent (no outer rx="14" card), no title text, no legend, no metadata columns
    expect(compactSvg).not.toContain('rx="14"');
    expect(compactSvg).not.toContain(`${project.title}</text>`);
    expect(compactSvg).not.toContain('Milestone</text>');
    expect(compactSvg).not.toContain('VOLTAGE');
  });
});
