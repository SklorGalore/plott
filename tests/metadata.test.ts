import { describe, expect, it } from 'vitest';
import {
  buildFieldColorMapping,
  buildLegendEntries,
  collectMetadataFields,
  compareSortValues,
  filterProjectItems,
  SORT_COL_NAME,
  SORT_COL_START,
  sortProjectItems,
} from '@/core/metadata';
import { computeChartLayout } from '@/core/layout';
import { PROJECT_TEMPLATES } from '@/core/templates';

const outageTemplate = PROJECT_TEMPLATES.find((t) => t.id === 'grid-outages')!;

describe('metadata columns, filtering & color-by-field', () => {
  it('discovers all custom metadata fields and distinct sorted values', () => {
    const project = outageTemplate.create();
    const fields = collectMetadataFields(project.items, project.settings.visibleColumns);
    const names = fields.map((f) => f.name);

    expect(names).toContain('Voltage');
    expect(names).toContain('MW');
    expect(names).toContain('Status');
    expect(names).toContain('Zone');
    expect(names).toContain('Recall');
    expect(names).toContain('Assignee');

    const statusField = fields.find((f) => f.name === 'Status')!;
    expect(statusField.values).toEqual(
      expect.arrayContaining(['Approved', 'Derate', 'Forced', 'Pending ISO', 'Planned']),
    );
  });

  it('filters items by metadata facets and search query while preserving ancestor groups', () => {
    const project = outageTemplate.create();

    // Filter to 345 kV AND Pending ISO -> only Alpha Substation Bus 2 matches
    const res = filterProjectItems(project.items, {
      query: '',
      fields: {
        Voltage: ['345 kV'],
        Status: ['Pending ISO'],
      },
    });
    expect(res.matchedLeafCount).toBe(1);
    expect(res.totalLeafCount).toBeGreaterThan(5);
    expect(res.items).toHaveLength(1); // Only North 345kV Corridor group kept
    expect(res.items[0].name).toBe('North 345kV Corridor');

    // Search matches metadata value ("620 MW")
    const byQuery = filterProjectItems(project.items, {
      query: '620 mw',
      fields: {},
    });
    expect(byQuery.matchedLeafCount).toBe(1);
    expect(byQuery.items[0].name).toBe('Generation Fleet Outages');
  });

  it('maps outage statuses semantically and respects explicit custom hex overrides', () => {
    const mapping = buildFieldColorMapping(
      'Status',
      ['Approved', 'Forced', 'Pending ISO'],
      { Status: { 'Pending ISO': '#8B5CF6' } },
    );

    expect(mapping['Approved']).toBe('emerald');
    expect(mapping['Forced']).toBe('rose');
    expect(mapping['Pending ISO']).toBe('#8B5CF6');
  });

  it('builds semantic field legends when colorByField is active', () => {
    const project = outageTemplate.create();
    const layout = computeChartLayout(project);
    const legend = buildLegendEntries(layout.rows, project);

    expect(legend.title).toBe('Status');
    expect(legend.entries.map((e) => e.label)).toEqual(
      expect.arrayContaining(['Approved', 'Pending ISO', 'Forced', 'Derate']),
    );
  });

  it('sorts metadata columns numerically with empty/dash values sinking to the bottom', () => {
    expect(compareSortValues('1150 MW', '620 MW', 'desc')).toBeLessThan(0);
    expect(compareSortValues('1150 MW', '620 MW', 'asc')).toBeGreaterThan(0);
    expect(compareSortValues('—', '105 MW', 'asc')).toBeGreaterThan(0);
    expect(compareSortValues('—', '105 MW', 'desc')).toBeGreaterThan(0);
    expect(compareSortValues('500 kV', '138 kV', 'desc')).toBeLessThan(0);

    const bigTpl = PROJECT_TEMPLATES.find((t) => t.id === 'grid-outages-40')!;
    const project = bigTpl.create();

    // Sort by MW descending -> inside Thermal Fleet, 1150 MW Nuclear unit comes first
    const byMwDesc = sortProjectItems(project.items, { column: 'MW', direction: 'desc' });
    const thermal = byMwDesc.find((g) => g.id === 'grp-thermal');
    expect(thermal?.type === 'group' && thermal.children[0].meta?.MW).toBe('1150 MW');

    // Sort by Name ascending -> groups and their children sort alphabetically
    const byNameAsc = sortProjectItems(project.items, { column: SORT_COL_NAME, direction: 'asc' });
    expect(byNameAsc[0].name).toBe('Central 345kV Loop & Substations');

    // Sort by Start descending -> latest-starting task inside each group comes first
    const byStartDesc = sortProjectItems(project.items, { column: SORT_COL_START, direction: 'desc' });
    const north = byStartDesc.find((g) => g.id === 'grp-500kv');
    expect(north?.type === 'group' && north.children[0].id).toBe('out-07');
  });
});
