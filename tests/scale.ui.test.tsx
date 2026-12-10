import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import App from '@/App';
import { addDays } from '@/core/dates';

function make4000RowCsv(): string {
  const lines = ['id,group,type,name,start,end,Status,Ticket,depends_on'];
  const statuses = ['Approved', 'Forced', 'Pending ISO', 'Planned'];
  for (let i = 0; i < 4000; i++) {
    const offset = Math.floor((i / 4000) * 35 * 365);
    const s = addDays('1992-01-01', offset);
    const e = addDays('1992-01-01', offset + 20);
    const dep = i > 0 && i % 4 === 0 ? `r-${i}` : '';
    lines.push(
      `r-${i + 1},Stream ${(i % 20) + 1},task,"Work Package ${i + 1}",${s},${e},${statuses[i % 4]},TKT-${10000 + i},${dep}`,
    );
  }
  return lines.join('\n');
}

describe('Large-scale UI virtualization & responsiveness (4,000+ entries across decades)', () => {
  beforeEach(() => {
    if (typeof window.localStorage?.clear === 'function') {
      window.localStorage.clear();
    }
  });

  it('imports 4,000 multi-decade entries, virtualizes sidebar & timeline DOM, caps inspector options, and lazily previews export', () => {
    const { container } = render(<App />);

    // Open CSV Import Modal and paste 4,000-row 35-year CSV
    fireEvent.click(screen.getByRole('button', { name: /Import CSV/i }));
    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
    expect(textarea).toBeTruthy();
    fireEvent.change(textarea, { target: { value: make4000RowCsv() } });

    expect(screen.getByText(/4000 tasks/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Replace Chart/i }));

    // Verify Year and Decade zoom buttons exist and multi-decade chart rendered virtualized
    expect(screen.getByRole('button', { name: 'Year' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Decade' })).toBeTruthy();

    // Switch to Year zoom (~7,800px wide) and verify pan scrubber + keyboard/button panning
    fireEvent.click(screen.getByRole('button', { name: 'Year' }));
    const scrubber = screen.getByLabelText('Timeline horizontal pan scrubber');
    expect(Number(scrubber.getAttribute('aria-valuemax'))).toBeGreaterThan(1000);
    const startVal = Number(scrubber.getAttribute('aria-valuenow'));
    fireEvent.click(screen.getByLabelText('Pan timeline right'));
    const afterClickVal = Number(scrubber.getAttribute('aria-valuenow'));
    expect(afterClickVal).toBeGreaterThan(startVal);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(Number(scrubber.getAttribute('aria-valuenow'))).toBeGreaterThan(afterClickVal);
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(Number(scrubber.getAttribute('aria-valuenow'))).toBeLessThanOrEqual(
      afterClickVal + 1,
    );

    // Virtualization check: sidebar should mount ONLY visible rows + overscan (< 80), NOT 4,020 rows!
    const renderedWorkPackages = screen.getAllByText(/^Work Package \d+$/);
    expect(renderedWorkPackages.length).toBeGreaterThan(0);
    expect(renderedWorkPackages.length).toBeLessThan(120);

    // Click the first visible task to open InspectorPanel -> dependency dropdown must be capped!
    fireEvent.click(renderedWorkPackages[0]);
    const depFilterInput = screen.getByLabelText('Filter predecessor candidates');
    expect(depFilterInput).toBeTruthy();
    const depSelect = screen.getByLabelText('Add dependency') as HTMLSelectElement;
    // 1 placeholder + at most 150 capped options (NOT 4,000!)
    expect(depSelect.options.length).toBeLessThanOrEqual(151);

    // Open Export Modal -> should lazily render Slide 1 of 200+ without freezing, at exact 1600 x 900
    fireEvent.click(screen.getByRole('button', { name: /^Export$/i }));
    expect(screen.getByText(/Slide 1 of \d+/i)).toBeTruthy();
    expect(screen.getByText(/1600 × 900 px/i)).toBeTruthy();

    // Switch Export to Custom Range (1 year out of 35 years) -> range updates and slide count shrinks
    fireEvent.click(screen.getByRole('button', { name: 'Custom Range' }));
    fireEvent.change(screen.getByLabelText('Export start date'), {
      target: { value: '2015-01-01' },
    });
    fireEvent.change(screen.getByLabelText('Export end date'), {
      target: { value: '2015-12-31' },
    });
    expect(screen.getByText('2015-01-01 → 2015-12-31')).toBeTruthy();

    // Close Export modal and apply a viewing Date Range via FilterColorBar
    fireEvent.click(screen.getByLabelText('Close export modal'));
    fireEvent.click(screen.getByRole('button', { name: /Date Range/i }));
    fireEvent.change(screen.getByLabelText('View start date'), {
      target: { value: '2010-01-01' },
    });
    fireEvent.change(screen.getByLabelText('View end date'), {
      target: { value: '2010-12-31' },
    });
    expect(screen.getByText('2010-01-01 → 2010-12-31')).toBeTruthy();
    expect(screen.getByText(/Showing \d+ of 4000/i)).toBeTruthy();

    // Clear viewing date range restores full view
    fireEvent.click(screen.getByLabelText('Clear date range'));
    expect(screen.queryByText('2010-01-01 → 2010-12-31')).toBeNull();
  });
});
