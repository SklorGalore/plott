import { describe, expect, it } from 'vitest';
import {
  ALL_LUCIDE_ICON_NAMES,
  CHARM_ICONS,
  getCharmById,
  isLucideIconName,
  loadLucideIconElements,
  preloadIconsForProject,
  renderCharmSvgString,
  searchLucideIcons,
} from '@/core/icons';
import { buildLegendEntries, createIconResolver } from '@/core/metadata';
import { computeChartLayout } from '@/core/layout';
import { renderStandaloneSvg } from '@/core/renderSvg';
import { PROJECT_TEMPLATES } from '@/core/templates';

describe('charms / icons for categories', () => {
  it('exposes built-in project, status, and ops vector charms', () => {
    expect(CHARM_ICONS.length).toBeGreaterThanOrEqual(24);
    expect(getCharmById('rocket')?.category).toBe('project');
    expect(getCharmById('target')?.category).toBe('project');
    expect(getCharmById('check')?.category).toBe('status');
    expect(getCharmById('flame')?.category).toBe('status');
    expect(getCharmById('zap')?.category).toBe('ops');
    expect(getCharmById('🚀')).toBeNull();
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

  it('supports searching, lazy-loading, and exporting any of the 1,800+ Lucide icons', async () => {
    expect(ALL_LUCIDE_ICON_NAMES.length).toBeGreaterThan(1500);
    expect(isLucideIconName('utility-pole')).toBe(true);
    expect(isLucideIconName('battery-charging')).toBe(true);
    expect(isLucideIconName('not-a-real-lucide-icon-xyz')).toBe(false);

    const { matches } = searchLucideIcons('utility pole');
    expect(matches).toContain('utility-pole');

    // Lazy-load utility-pole from lucide-react/dynamicIconImports
    const elements = await loadLucideIconElements('utility-pole');
    expect(elements).not.toBeNull();
    expect(elements!.length).toBeGreaterThan(0);
    expect(elements!.join('')).toContain('<path ');

    // Preload and render into standalone SVG
    const outageTpl = PROJECT_TEMPLATES.find((t) => t.id === 'grid-outages')!;
    const project = outageTpl.create();
    project.items[0].icon = 'utility-pole';
    project.settings.iconFieldMap = {
      ...project.settings.iconFieldMap,
      Voltage: { '500 kV': 'power-off' },
    };

    await preloadIconsForProject(project);
    const svg = renderStandaloneSvg(project, { includeLegend: true });
    expect(svg).toContain(elements![0]);
  });
});
