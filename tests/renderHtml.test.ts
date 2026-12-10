import { describe, expect, it } from 'vitest';
// @ts-expect-error jsdom ships without bundled TypeScript declarations
import { JSDOM } from 'jsdom';
import { importProjectFromCsv } from '@/core/csv';
import { addDays } from '@/core/dates';
import { renderStandaloneHtml } from '@/core/renderHtml';
import { createDefaultProject, PROJECT_TEMPLATES } from '@/core/templates';

describe('renderStandaloneHtml (interactive read-only Gantt viewer)', () => {
  it('executes cleanly in a browser DOM with navigation, zoom, collapse/expand, search, and read-only inspector with clickable dependencies', () => {
    const project = createDefaultProject();
    const html = renderStandaloneHtml(project, {
      includeHeader: true,
      includeLegend: true,
    });

    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('Read-Only');

    const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true });
    const doc = dom.window.document;

    // Initial render populates sidebar rows, axis SVG, and timeline body SVG
    const initialRows = doc.querySelectorAll('#pg-sidebar-rows .pg-row');
    expect(initialRows.length).toBeGreaterThan(5);
    expect(doc.querySelector('#pg-axis-spacer svg')).toBeTruthy();
    expect(doc.querySelector('#pg-body-spacer svg')).toBeTruthy();

    // Collapse All hides child rows, Expand All restores them
    (doc.getElementById('pg-collapse-all') as HTMLButtonElement).click();
    const collapsedRows = doc.querySelectorAll('#pg-sidebar-rows .pg-row');
    expect(collapsedRows.length).toBeLessThan(initialRows.length);
    (doc.getElementById('pg-expand-all') as HTMLButtonElement).click();
    expect(doc.querySelectorAll('#pg-sidebar-rows .pg-row').length).toBe(initialRows.length);

    // Switch zoom to Year
    const yearBtn = doc.querySelector('#pg-zoom-seg button[data-zoom="year"]') as HTMLButtonElement;
    yearBtn.click();
    expect(yearBtn.classList.contains('active')).toBe(true);

    // Clicking a task with a dependency opens the read-only inspector and allows jumping to its predecessor
    const taskWithDep = doc.querySelector('#pg-sidebar-rows .pg-row[data-id="sub-polish"]') as HTMLElement;
    expect(taskWithDep).toBeTruthy();
    taskWithDep.click();
    const inspector = doc.getElementById('pg-inspector')!;
    expect(inspector.classList.contains('hidden')).toBe(false);
    expect(inspector.textContent).toContain('Depends On');

    const jumpBtn = inspector.querySelector('button[data-jump="sub-wireframes"]') as HTMLButtonElement;
    expect(jumpBtn).toBeTruthy();
    jumpBtn.click();
    expect(inspector.textContent).toContain('Core workflow wireframes');

    // Toggle theme light <-> dark
    const themeBtn = doc.getElementById('pg-theme-btn') as HTMLButtonElement;
    themeBtn.click();
    expect(doc.documentElement.style.colorScheme).toBe('dark');

    dom.window.close();
  });

  it('bakes custom export date ranges and filters cleanly without leaking filtered-out rows, and escapes script tags', () => {
    const outageTpl = PROJECT_TEMPLATES.find((t) => t.id === 'grid-outages')!;
    const project = outageTpl.create();
    project.title = 'Grid </script><img src=x onerror=alert(1)>';

    const html = renderStandaloneHtml(
      project,
      {
        useActiveFilter: true,
        dateRangeMode: 'custom',
        customStartDate: '2026-01-01',
        customEndDate: '2028-12-31',
        hideOutsideDateRange: true,
      },
      { filter: { query: '', fields: { Status: ['Forced'] } } },
    );

    expect(html).toContain('&lt;/script&gt;&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('Oakridge Unit 1 Boiler Tube Repair');
    // Filtered-out row is NOT leaked in the embedded JSON payload
    expect(html).not.toContain('Line 3401 Breaker & Relay Testing');

    const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true });
    expect((dom.window.document.getElementById('pg-range-start') as HTMLInputElement).value).toBe('2026-01-01');
    expect((dom.window.document.getElementById('pg-range-end') as HTMLInputElement).value).toBe('2028-12-31');
    dom.window.close();
  });

  it('handles 4,000 multi-decade entries compactly and virtualizes rows inside the standalone HTML viewer', () => {
    const lines = ['id,group,type,name,start,end,Status,depends_on'];
    for (let i = 0; i < 4000; i++) {
      const s = addDays('1990-01-01', Math.floor((i / 4000) * 35 * 365));
      const e = addDays(s, 14);
      lines.push(`n-${i + 1},Stream ${(i % 20) + 1},task,"Task ${i + 1}",${s},${e},Approved,${i > 0 && i % 5 === 0 ? `n-${i}` : ''}`);
    }
    const imported = importProjectFromCsv(lines.join('\n'), { title: '35-Year Master Plan' });
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;

    const html = renderStandaloneHtml(imported.project);
    // Compact single HTML file (< 2 MB for 4,000 entries!)
    expect(html.length).toBeLessThan(2_000_000);

    const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true });
    const doc = dom.window.document;
    const renderedRows = doc.querySelectorAll('#pg-sidebar-rows .pg-row');
    expect(renderedRows.length).toBeGreaterThan(10);
    expect(renderedRows.length).toBeLessThan(80);

    // Switch to Year zoom and verify scrubber & horizontal pan controls work in standalone HTML
    (doc.querySelector('#pg-zoom-seg button[data-zoom="year"]') as HTMLButtonElement).click();
    const scrubber = doc.getElementById('pg-scrub-track')!;
    const beforePan = Number(scrubber.getAttribute('aria-valuenow'));
    (doc.getElementById('pg-pan-right') as HTMLButtonElement).click();
    const afterPan = Number(scrubber.getAttribute('aria-valuenow'));
    expect(afterPan).toBeGreaterThan(beforePan);
    (doc.getElementById('pg-pan-left') as HTMLButtonElement).click();
    expect(Number(scrubber.getAttribute('aria-valuenow'))).toBeLessThan(afterPan);
    dom.window.close();
  });

  it('optionally includes interactive Gantt / Split / Overlap view in standalone HTML export', () => {
    const project = createDefaultProject();

    // When includeOverlap is false, view switcher stays hidden
    const ganttOnlyHtml = renderStandaloneHtml(project, { includeOverlap: false });
    const domOff = new JSDOM(ganttOnlyHtml, { runScripts: 'dangerously', pretendToBeVisual: true });
    expect(domOff.window.document.getElementById('pg-view-seg')!.classList.contains('hidden')).toBe(true);
    domOff.window.close();

    // When includeOverlap is true, Split and Overlap views work interactively
    const withOverlapHtml = renderStandaloneHtml(project, { includeOverlap: true });
    const dom = new JSDOM(withOverlapHtml, { runScripts: 'dangerously', pretendToBeVisual: true });
    const doc = dom.window.document;

    const viewSeg = doc.getElementById('pg-view-seg')!;
    expect(viewSeg.classList.contains('hidden')).toBe(false);

    // Switch to Split view -> overlap strip becomes visible with SVG
    (viewSeg.querySelector('button[data-view="split"]') as HTMLButtonElement).click();
    expect(doc.getElementById('pg-ov-strip')!.classList.contains('hidden')).toBe(false);
    expect(doc.querySelector('#pg-ov-strip-spacer svg')).toBeTruthy();

    // Switch to full Overlap view -> KPIs, chart SVG, and overlapping events list render
    (viewSeg.querySelector('button[data-view="overlap"]') as HTMLButtonElement).click();
    expect(doc.getElementById('pg-ov-view')!.classList.contains('hidden')).toBe(false);
    expect(doc.getElementById('pg-ov-kpis')!.textContent).toContain('Peak:');
    expect(doc.querySelector('#pg-ov-spacer svg')).toBeTruthy();

    // Clicking an overlapping event opens the read-only inspector
    const firstEvBtn = doc.querySelector('#pg-ov-side-list button[data-ov-ev]') as HTMLButtonElement;
    expect(firstEvBtn).toBeTruthy();
    firstEvBtn.click();
    expect(doc.getElementById('pg-inspector')!.classList.contains('hidden')).toBe(false);

    dom.window.close();
  });
});
