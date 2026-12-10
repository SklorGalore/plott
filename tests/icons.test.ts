import { describe, expect, it } from 'vitest';
import { CHARM_ICONS, getCharmById, renderCharmSvgString } from '@/core/icons';
import { buildLegendEntries, createIconResolver } from '@/core/metadata';
import { computeChartLayout } from '@/core/layout';
import { renderStandaloneSvg } from '@/core/renderSvg';
import { PROJECT_TEMPLATES } from '@/core/templates';

describe('charms / icons for categories', () => {
  it('exposes built-in grid, status, and ops vector charms', () => {
    expect(CHARM_ICONS.length).toBeGreaterThanOrEqual(24);
    expect(getCharmById('zap')?.category).toBe('grid');
    expect(getCharmById('flame')?.category).toBe('grid');
    expect(getCharmById('check')?.category).toBe('status');
    expect(getCharmById('rocket')?.category).toBe('ops');
    expect(getCharmById('⚡')).toBeNull();
  });

  it('renders built-in vector charms and custom emoji glyphs deterministically in SVG', () => {
    const vectorSvg = renderCharmSvgString('zap', 10, 20, 12, '#6366F1');
    expect(vectorSvg).toContain('transform="translate(10.0 20.0) scale(0.5)"');
    expect(vectorSvg).toContain('stroke="#6366F1"');
    expect(vectorSvg).toContain('<polygon');

    const emojiSvg = renderCharmSvgString('⚡', 10, 20, 12, '#6366F1');
    expect(emojiSvg).toContain('<text');
    expect(emojiSvg).toContain('⚡');
  });

  it('resolves charms from explicit item.icon and metadata iconFieldMap, and includes them in legends & exported SVGs', () => {
    const outageTpl = PROJECT_TEMPLATES.find((t) => t.id === 'grid-outages')!;
    const project = outageTpl.create();

    const resolver = createIconResolver(project);
    // Group has explicit charm
    expect(resolver(project.items[0])).toBe('zap');
    // Forced outage task inherits 'flame' from iconFieldMap.Status['Forced']
    const genGroup = project.items[2];
    expect(genGroup.type === 'group' && resolver(genGroup.children[0])).toBe('flame');

    const layout = computeChartLayout(project);
    const legend = buildLegendEntries(layout.rows, project);
    const forcedLegend = legend.entries.find((e) => e.label === 'Forced');
    expect(forcedLegend?.icon).toBe('flame');

    const svg = renderStandaloneSvg(project, { includeLegend: true });
    expect(svg).toContain('points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"'); // zap charm
    expect(svg).toContain('M8.5 14.5'); // flame charm
  });
});
