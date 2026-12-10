import { describe, expect, it } from 'vitest';
import {
  generateSampleCsv,
  importProjectFromCsv,
  importProjectFromCsvMatrix,
  inferCsvColumnMapping,
  normalizeCsvDate,
  parseCsvMatrix,
} from '@/core/csv';
import { flattenVisibleRows } from '@/core/tree';

describe('CSV import', () => {
  it('parses RFC-4180 CSV with quoted commas, escaped quotes, BOM, and CRLF', () => {
    const raw =
      '\uFEFFname,notes\r\n"Design, Research","Uses ""double"" quotes"\r\nSimple,Plain\r\n';
    const matrix = parseCsvMatrix(raw);
    expect(matrix).toEqual([
      ['name', 'notes'],
      ['Design, Research', 'Uses "double" quotes'],
      ['Simple', 'Plain'],
    ]);
  });

  it('normalizes ISO, slash, and US spreadsheet dates', () => {
    expect(normalizeCsvDate('2026-04-06')).toBe('2026-04-06');
    expect(normalizeCsvDate('2026/4/6')).toBe('2026-04-06');
    expect(normalizeCsvDate('4/6/2026')).toBe('2026-04-06');
    expect(normalizeCsvDate('invalid')).toBeNull();
  });

  it('imports grouped tasks, milestones, custom hex colors, progress formats, and dependencies by ID or name', () => {
    const csv = [
      'key,phase,kind,title,start_date,due_date,completion,owner,colour,icon,blocked_by',
      'a1,Phase 1,task,"User research, interviews",4/1/2026,4/7/2026,100%,Maya,#2E8B57,zap,',
      'a2,Phase 1,task,Prototype,2026/4/8,2026/4/15,0.5,Liam,teal,🚀,a1',
      'm1,Phase 1,milestone,Design Freeze,2026-04-16,,,Maya,#E11D48,flag,"Prototype"',
    ].join('\n');

    const res = importProjectFromCsv(csv, { title: 'Spreadsheet Plan' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.project.title).toBe('Spreadsheet Plan');
    expect(res.summary.groupCount).toBe(1);
    expect(res.summary.taskCount).toBe(2);
    expect(res.summary.milestoneCount).toBe(1);
    expect(res.summary.dependencyCount).toBe(2);
    expect(res.summary.warnings).toHaveLength(0);

    const rows = flattenVisibleRows(res.items);
    expect(rows).toHaveLength(4);
    expect(rows[1].item.type === 'task' && rows[1].item.color).toBe('#2E8B57');
    expect(rows[1].item.icon).toBe('zap');
    expect(rows[2].item.icon).toBe('🚀');
    expect(rows[2].item.type === 'task' && rows[2].item.progress).toBe(50);
    expect(rows[2].item.type === 'task' && rows[2].item.dependsOn).toEqual(['a1']);
    expect(rows[3].item.type === 'milestone' && rows[3].item.dependsOn).toEqual(['a2']);
  });

  it('skips circular dependencies cleanly with warnings', () => {
    const csv = [
      'id,name,start,end,depends_on',
      't1,First,2026-05-01,2026-05-05,t2',
      't2,Second,2026-05-06,2026-05-10,t1',
    ].join('\n');

    const res = importProjectFromCsv(csv);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.summary.dependencyCount).toBe(1);
    expect(res.summary.warnings.some((w) => w.includes('circular'))).toBe(true);
  });

  it('generates a valid sample CSV that imports cleanly with custom metadata columns and zero warnings', () => {
    const sample = generateSampleCsv();
    const res = importProjectFromCsv(sample);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.summary.warnings).toHaveLength(0);
    expect(res.summary.dependencyCount).toBeGreaterThanOrEqual(2);
    expect(res.summary.customColumns).toEqual(['Status', 'Voltage', 'MW', 'Recall']);
    expect(res.project.settings.visibleColumns).toEqual(['Status', 'Voltage', 'MW']);

    const rows = flattenVisibleRows(res.items);
    const firstTask = rows.find((r) => r.item.id === 'out-1');
    expect(firstTask?.item.meta).toEqual({
      Status: 'Approved',
      Voltage: '345 kV',
      MW: '0',
      Recall: '4h',
    });
  });

  it('infers fuzzy headers and date-valued columns automatically while preserving custom metadata', () => {
    const fuzzyCsv = [
      'Equipment Event,Planned Start (UTC),Return to Service,Asset Corridor,Crew Lead,Voltage Rating',
      'Line 5001 Inspection,2026-07-01,2026-07-05,North Loop,Team A,500 kV',
      'Breaker 44 Test,2026-07-06,2026-07-08,North Loop,Team B,345 kV',
    ].join('\n');
    const matrix = parseCsvMatrix(fuzzyCsv);
    const inferred = inferCsvColumnMapping(matrix);
    expect(inferred.map((c) => c.role)).toEqual([
      'name',
      'start',
      'end',
      'group',
      'assignee',
      'meta',
    ]);
    expect(inferred[0].confidence).toBe('inferred');

    const res = importProjectFromCsvMatrix(matrix);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.summary.groupCount).toBe(1);
    expect(res.summary.taskCount).toBe(2);
    expect(res.summary.customColumns).toEqual(['Voltage Rating']);

    // Cryptic headers with date values sniff start/end without misclassifying numbers as dates
    const crypticMatrix = parseCsvMatrix(
      [
        'ColA,ColB,ColC,ColD',
        'Substation Upgrade,2026-08-01,2026-08-15,500',
        'Relay Cutover,2026-08-16,2026-08-20,345',
      ].join('\n'),
    );
    const crypticInferred = inferCsvColumnMapping(crypticMatrix);
    expect(crypticInferred.map((c) => c.role)).toEqual(['meta', 'start', 'end', 'meta']);
  });

  it('supports explicit manual column mapping including ignoring columns', () => {
    const matrix = parseCsvMatrix(
      [
        'F1,F2,F3,F4,F5,F6',
        'Corridor West,Pole Replacement,2026-09-01,2026-09-12,230 kV,INTERNAL_NOISE',
      ].join('\n'),
    );

    const res = importProjectFromCsvMatrix(matrix, {
      title: 'Mapped Sheet',
      columnMapping: ['group', 'name', 'start', 'end', 'meta', 'ignore'],
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.summary.groupCount).toBe(1);
    expect(res.summary.taskCount).toBe(1);
    expect(res.summary.customColumns).toEqual(['F5']);
    const rows = flattenVisibleRows(res.items);
    expect(rows[0].item.name).toBe('Corridor West');
    expect(rows[1].item.name).toBe('Pole Replacement');
    expect(rows[1].item.meta).toEqual({ F5: '230 kV' });
  });
});
