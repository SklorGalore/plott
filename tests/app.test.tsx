import { describe, expect, it, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import App from '@/App';

describe('App UI integration', () => {
  beforeEach(() => {
    if (typeof window.localStorage?.clear === 'function') {
      window.localStorage.clear();
    }
  });

  it('supports full studio workflows: zoom, custom colors, Lucide charms, dependencies, metadata columns, sorting, filtering, CSV import, and export', () => {
    render(<App />);

    // Default project title renders
    const titleInput = screen.getByLabelText('Project title') as HTMLInputElement;
    expect(titleInput.value).toBe('Horizon v2.0 Product Launch');

    // Switch zoom to Month
    fireEvent.click(screen.getByRole('button', { name: 'Month' }));

    // Add a new milestone via sidebar quick-add button (auto-selects it in Inspector)
    fireEvent.click(screen.getByRole('button', { name: 'Milestone' }));
    expect(screen.getAllByText('New Milestone').length).toBeGreaterThan(0);

    // Edit custom hex color, pick a built-in charm, & add a custom metadata field in Inspector
    const hexInput = screen.getByLabelText('Custom hex color') as HTMLInputElement;
    fireEvent.change(hexInput, { target: { value: '#14B8A6' } });
    expect(hexInput.value).toBe('#14B8A6');

    fireEvent.click(screen.getByLabelText('Charm Launch / Release'));
    expect(screen.getByRole('button', { name: 'Clear' })).toBeTruthy();

    // Search full Lucide catalog in Inspector charm picker
    const iconSearch = screen.getByLabelText('Search Lucide icons');
    fireEvent.change(iconSearch, { target: { value: 'utility-pole' } });
    fireEvent.click(screen.getByLabelText('Lucide icon utility-pole'));

    fireEvent.change(screen.getByLabelText('New metadata field name'), {
      target: { value: 'Region' },
    });
    fireEvent.change(screen.getByLabelText('New metadata field value'), {
      target: { value: 'ERCOT' },
    });
    fireEvent.click(screen.getByTitle('Add metadata field'));
    expect(screen.getByText('ERCOT')).toBeTruthy();

    // Add a dependency predecessor in Inspector
    const depSelect = screen.getByLabelText('Add dependency') as HTMLSelectElement;
    fireEvent.change(depSelect, { target: { value: 'task-research' } });
    expect(screen.getByTitle('Remove dependency')).toBeTruthy();

    // Open Import CSV modal, load outage sample CSV (with Status/Voltage/MW/Recall), and replace chart
    fireEvent.click(screen.getByRole('button', { name: /Import CSV/i }));
    expect(screen.getByText('Import from CSV')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Load Sample CSV/i }));
    expect(screen.getByText(/4 metadata cols/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Replace Chart/i }));
    expect((screen.getByLabelText('Project title') as HTMLInputElement).value).toBe(
      'Q3 Platform Delivery',
    );

    // Verify metadata columns, column sorting, and color-by-field work on imported CSV
    const voltageHeader = screen.getByTitle('Sort by Voltage');
    fireEvent.click(voltageHeader); // asc
    expect(screen.getByLabelText('Clear sort')).toBeTruthy();
    fireEvent.click(voltageHeader); // desc
    fireEvent.click(voltageHeader); // clear
    expect(screen.queryByLabelText('Clear sort')).toBeNull();

    const colorBySelect = screen.getByLabelText(
      'Color bars by metadata field',
    ) as HTMLSelectElement;
    expect(colorBySelect.value).toBe('Status');
    fireEvent.change(colorBySelect, { target: { value: 'Voltage' } });
    expect(colorBySelect.value).toBe('Voltage');

    // Filter by search query matching a metadata value
    const searchInput = screen.getByLabelText('Search tasks and metadata');
    fireEvent.change(searchInput, { target: { value: '610 MW' } });
    expect(screen.getByText(/Showing 1 of 6/i)).toBeTruthy();

    // Clear filter and verify Export & YAML views
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    fireEvent.click(screen.getByRole('button', { name: /YAML \/ JSON/i }));
    expect(screen.getByText('Live synced')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Export$/i }));
    expect(screen.getByText('Export Chart')).toBeTruthy();
    expect(screen.getByText('PowerPoint 16:9')).toBeTruthy();
    expect(screen.getByText('Report / Doc')).toBeTruthy();
    expect(screen.getByText('Compact Embed')).toBeTruthy();
    expect(screen.getByText('Full Scale')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Report \/ Doc/i }));
    expect(screen.getByAltText(/Preview of Q3 Platform Delivery/i)).toBeTruthy();

    // Collapsible Customize section reveals style overrides & preset reset
    fireEvent.click(screen.getByRole('button', { name: /Customize/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Transparent' }));
    expect(screen.getByText('Modified')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Reset to Report \/ Doc/i }));
    expect(screen.queryByText('Modified')).toBeNull();

    // Switching to HTML hides static SVG layout presets and shows interactive viewer preview
    fireEvent.click(screen.getByRole('button', { name: /^HTML$/i }));
    expect(screen.queryByText('Layout Preset')).toBeNull();
    expect(screen.getByText('Interactive · Read-only')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Download Interactive Gantt \(\.html\)/i })).toBeTruthy();
  });
});
