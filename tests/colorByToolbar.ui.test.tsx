import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import App from '@/App';

function makeCsvWithDistinctCategories(count: number, prefix = 'Zone'): string {
  const lines = ['id,group,type,name,start,end,Region'];
  for (let i = 1; i <= count; i++) {
    const label = `${prefix}-${String(i).padStart(3, '0')}`;
    lines.push(`t-${i},Operations,task,"Task ${i}",2026-06-01,2026-06-10,${label}`);
  }
  return lines.join('\n');
}

function importCsv(container: HTMLElement, csv: string) {
  fireEvent.click(screen.getByRole('button', { name: /Import CSV/i }));
  const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
  fireEvent.change(textarea, { target: { value: csv } });
  fireEvent.click(screen.getByRole('button', { name: /Replace Chart/i }));
}

describe('Color-by toolbar overflow dropdown & pop-out window', () => {
  beforeEach(() => {
    if (typeof window.localStorage?.clear === 'function') {
      window.localStorage.clear();
    }
  });

  it('shows all chips inline when there are 6 or fewer values and allows direct editing', () => {
    const { container } = render(<App />);
    importCsv(container, makeCsvWithDistinctCategories(5, 'Area'));

    const colorBySelect = screen.getByLabelText('Color bars by metadata field') as HTMLSelectElement;
    fireEvent.change(colorBySelect, { target: { value: 'Region' } });

    // All 5 chips visible inline, no overflow "+N more" button
    for (let i = 1; i <= 5; i++) {
      expect(
        screen.getByTitle(`Click to customize color & charm for "Area-00${i}"`),
      ).toBeTruthy();
    }
    expect(screen.queryByText(/\+\d+ more/)).toBeNull();

    // Subtle manage-all icon button is still available
    expect(screen.getByLabelText('Manage all Region colors')).toBeTruthy();

    // Clicking an inline chip opens the compact editor and supports custom hex input
    fireEvent.click(screen.getByTitle('Click to customize color & charm for "Area-003"'));
    const hexInput = screen.getByLabelText('Custom hex code for Area-003') as HTMLInputElement;
    fireEvent.change(hexInput, { target: { value: '#12AB34' } });
    expect(hexInput.value).toBe('#12AB34');
    expect(screen.getByRole('button', { name: 'Reset color' })).toBeTruthy();
  });

  it('caps inline chips and provides a searchable dropdown + pop-out window for many values', () => {
    const { container } = render(<App />);
    importCsv(container, makeCsvWithDistinctCategories(14, 'Zone'));

    const colorBySelect = screen.getByLabelText('Color bars by metadata field') as HTMLSelectElement;
    fireEvent.change(colorBySelect, { target: { value: 'Region' } });

    // First 5 values shown inline + "+9 more" trigger
    expect(screen.getByTitle('Click to customize color & charm for "Zone-001"')).toBeTruthy();
    expect(screen.getByTitle('Click to customize color & charm for "Zone-005"')).toBeTruthy();
    expect(screen.queryByTitle('Click to customize color & charm for "Zone-006"')).toBeNull();

    const overflowBtn = screen.getByRole('button', { name: 'Show all 14 Region colors' });
    expect(overflowBtn.textContent).toContain('+9 more');

    // Open dropdown manager -> defaults to first hidden value (Zone-006)
    fireEvent.click(overflowBtn);
    const dropdown = screen.getByRole('region', { name: 'Region color manager' });
    expect(within(dropdown).getByText('Region Colors')).toBeTruthy();
    expect(within(dropdown).getByLabelText('Custom hex code for Zone-006')).toBeTruthy();

    // Select value #14 (previously unreachable!) and customize its color
    fireEvent.click(within(dropdown).getByRole('button', { name: 'Zone-014' }));
    const hex14 = within(dropdown).getByLabelText('Custom hex code for Zone-014') as HTMLInputElement;
    fireEvent.change(hex14, { target: { value: '#E11D48' } });
    expect(hex14.value).toBe('#E11D48');

    // Customized filter & Reset all appear
    fireEvent.click(within(dropdown).getByRole('button', { name: 'Customized (1)' }));
    expect(within(dropdown).queryByRole('button', { name: /^Zone-001/ })).toBeNull();
    expect(within(dropdown).getByRole('button', { name: /^Zone-014/ })).toBeTruthy();

    // Pop out into centered modal dialog
    fireEvent.click(within(dropdown).getByLabelText('Pop out color manager'));
    const dialog = screen.getByRole('dialog', { name: 'Region color manager' });
    expect(dialog).toBeTruthy();
    expect(within(dialog).getByLabelText('Custom hex code for Zone-014')).toBeTruthy();

    // Reset all overrides inside modal clears custom count and restores full list
    fireEvent.click(within(dialog).getByRole('button', { name: /Reset all \(1\)/i }));
    expect(within(dialog).queryByRole('button', { name: /Reset all/i })).toBeNull();
    expect(within(dialog).getByRole('button', { name: /^Zone-001/ })).toBeTruthy();

    // Dock back to dropdown, then dismiss via Escape
    fireEvent.click(within(dialog).getByLabelText('Dock color manager'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('region', { name: 'Region color manager' })).toBeTruthy();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Region color manager' })).toBeNull();
  });

  it('paginates and searches smoothly for high-cardinality fields (240+ distinct values)', () => {
    const { container } = render(<App />);
    importCsv(container, makeCsvWithDistinctCategories(240, 'Circuit'));

    const colorBySelect = screen.getByLabelText('Color bars by metadata field') as HTMLSelectElement;
    fireEvent.change(colorBySelect, { target: { value: 'Region' } });

    const overflowBtn = screen.getByRole('button', { name: 'Show all 240 Region colors' });
    expect(overflowBtn.textContent).toContain('+235 more');
    fireEvent.click(overflowBtn);

    // Initially renders first 100 values with a "Show 100 more (140 left)" button
    expect(screen.getByRole('button', { name: /Show 100 more \(140 left\)/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Circuit-237' })).toBeNull();

    // Searching finds value #237 instantaneously across all 240 values
    const searchInput = screen.getByLabelText('Search Region color values');
    fireEvent.change(searchInput, { target: { value: '237' } });

    const matchBtn = screen.getByRole('button', { name: 'Circuit-237' });
    fireEvent.click(matchBtn);
    const hexInput = screen.getByLabelText('Custom hex code for Circuit-237') as HTMLInputElement;
    fireEvent.change(hexInput, { target: { value: '#FF5733' } });
    expect(hexInput.value).toBe('#FF5733');

    // Clearing search restores paginated full list, and clicking "Show 100 more" expands it
    fireEvent.click(screen.getByLabelText('Clear color value search'));
    fireEvent.click(screen.getByRole('button', { name: /Show 100 more \(140 left\)/i }));
    expect(screen.getByRole('button', { name: /Show 40 more \(40 left\)/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Circuit-150' })).toBeTruthy();
  });
});
