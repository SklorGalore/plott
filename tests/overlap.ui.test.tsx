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

    // Switch back to Gantt view cleanly
    fireEvent.click(ganttBtn);
    expect(ganttBtn.getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByLabelText('Overlap timeline view')).toBeNull();
  });
});
