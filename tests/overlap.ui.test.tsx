import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import App from '@/App';

describe('Overlap timeline view UI workflows', () => {
  beforeEach(() => {
    if (typeof window.localStorage?.clear === 'function') {
      window.localStorage.clear();
    }
  });

  it('switches between Gantt, Split, and Overlap views, updates period/metric/style/threshold, and inspects overlapping events', () => {
    render(<App />);

    // Default mode is Gantt
    const ganttBtn = screen.getByRole('button', { name: 'Gantt' });
    const splitBtn = screen.getByRole('button', { name: 'Split' });
    const overlapBtn = screen.getByRole('button', { name: 'Overlap' });

    expect(ganttBtn.getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByLabelText('Synchronized overlap timeline strip')).toBeNull();
    expect(screen.queryByLabelText('Overlap timeline view')).toBeNull();

    // Switch to Split view -> both Gantt and synchronized OverlapStrip render
    fireEvent.click(splitBtn);
    expect(splitBtn.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByLabelText('Synchronized overlap timeline strip')).toBeTruthy();

    // Expand from Split strip into full Overlap view
    fireEvent.click(screen.getByLabelText('Expand full Overlap view'));
    expect(overlapBtn.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByLabelText('Overlap timeline view')).toBeTruthy();
    expect(screen.getByText('Overlapping Events')).toBeTruthy();
    expect(screen.getByText(/Busiest Periods/i)).toBeTruthy();

    // Change period granularity to Week and toggle Total in Period metric
    const periodSelect = screen.getByLabelText('Overlap time period') as HTMLSelectElement;
    fireEvent.change(periodSelect, { target: { value: 'week' } });
    expect(periodSelect.value).toBe('week');

    fireEvent.click(screen.getByRole('button', { name: 'Total in Period' }));
    fireEvent.click(screen.getByLabelText('Area chart'));
    fireEvent.click(screen.getByLabelText('Bar chart'));

    // Set threshold = 1 -> should display "over limit" alert badge since default template has overlapping tasks
    const thresholdInput = screen.getByLabelText('Overlap threshold') as HTMLInputElement;
    fireEvent.change(thresholdInput, { target: { value: '1' } });
    expect(screen.getByText(/\d+ over limit/i)).toBeTruthy();

    // Clicking an overlapping event in the sidebar selects it and opens InspectorPanel
    const eventButtons = screen
      .getByLabelText('Overlap timeline view')
      .querySelectorAll('aside button');
    expect(eventButtons.length).toBeGreaterThan(0);
    // Find an event item button (has a date range or event name inside)
    const firstEventBtn = Array.from(eventButtons).find((btn) =>
      btn.textContent?.includes('·'),
    );
    expect(firstEventBtn).toBeTruthy();
    fireEvent.click(firstEventBtn!);
    // InspectorPanel opens with Close inspector button
    expect(screen.getByLabelText('Close inspector')).toBeTruthy();

    // Both SVG and PNG export controls are available in Overlap view
    expect(screen.getByLabelText('Download overlap SVG')).toBeTruthy();
    expect(screen.getByLabelText('Download overlap PNG')).toBeTruthy();

    // Switch back to Gantt view cleanly
    fireEvent.click(ganttBtn);
    expect(ganttBtn.getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByLabelText('Overlap timeline view')).toBeNull();
  });

  it('supports Dense row density and sets dark color-scheme on date range inputs in dark mode', () => {
    const { container } = render(<App />);

    // Open Style popover and switch Row Density to Dense
    fireEvent.click(screen.getByRole('button', { name: /Style/i }));
    fireEvent.click(screen.getByRole('button', { name: 'dense' }));

    // Sidebar rows should shrink to 22px height
    const denseRow = container.querySelector('aside [style*="height: 22px"]');
    expect(denseRow).toBeTruthy();

    // Toggle dark mode and open Date Range popover -> date inputs must declare dark colorScheme
    fireEvent.click(screen.getByTitle('Switch to Dark Mode'));
    expect(document.documentElement.style.colorScheme).toBe('dark');
    expect(container.querySelector('[data-theme="dark"]')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Date Range/i }));
    const startInput = screen.getByLabelText('View start date') as HTMLInputElement;
    const endInput = screen.getByLabelText('View end date') as HTMLInputElement;
    expect(startInput.style.colorScheme).toBe('dark');
    expect(endInput.style.colorScheme).toBe('dark');
  });

  it('opens Period Pivot view on right-clicking Gantt time axis periods and exposes HTML overlap export option', () => {
    const { container } = render(<App />);

    // Right-click a top-tier Month tick on the Gantt Time Axis Header
    const topMonthTick = container.querySelector('g[data-axis-tier="top"]');
    expect(topMonthTick).toBeTruthy();
    fireEvent.contextMenu(topMonthTick!);

    const pivotDrawer = screen.getByLabelText('Period pivot view');
    expect(pivotDrawer).toBeTruthy();
    expect(pivotDrawer.textContent).toContain('Month Pivot');

    // Step to next month and switch pivot grouping to Item Type
    fireEvent.click(screen.getByLabelText('Next period'));
    const pivotSelect = screen.getByLabelText('Pivot items by field') as HTMLSelectElement;
    fireEvent.change(pivotSelect, { target: { value: '__type__' } });
    expect(pivotSelect.value).toBe('__type__');

    // Switch zoom to Quarter and right-click a bottom-tier Quarter tick
    fireEvent.click(screen.getByRole('button', { name: 'Quarter' }));
    const bottomQuarterTick = container.querySelector('g[data-axis-tier="bottom"]');
    expect(bottomQuarterTick).toBeTruthy();
    fireEvent.contextMenu(bottomQuarterTick!);
    expect(screen.getByLabelText('Period pivot view').textContent).toContain('Quarter Pivot');

    // Escape closes the pivot drawer
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByLabelText('Period pivot view')).toBeNull();

    // Open Export modal -> HTML format -> verify Include overlap view checkbox works
    fireEvent.click(screen.getByRole('button', { name: /^Export$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^HTML$/i }));
    const overlapCheck = screen.getByLabelText(
      'Include overlap view in HTML export',
    ) as HTMLInputElement;
    expect(overlapCheck.checked).toBe(true);
    fireEvent.click(overlapCheck);
    expect(overlapCheck.checked).toBe(false);
  });
});
