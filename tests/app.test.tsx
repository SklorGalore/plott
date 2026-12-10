import { describe, expect, it, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import App from '@/App';

describe('App UI integration', () => {
  beforeEach(() => {
    if (typeof window.localStorage?.clear === 'function') {
      window.localStorage.clear();
    }
  });

  it('renders the default roadmap, switches zoom, adds a task, edits custom color/deps, and opens CSV/YAML/Export views', () => {
    render(<App />);

    // Default project title renders
    const titleInput = screen.getByLabelText('Project title') as HTMLInputElement;
    expect(titleInput.value).toBe('Horizon v2.0 Product Launch');

    // Switch zoom to Month
    fireEvent.click(screen.getByRole('button', { name: 'Month' }));

    // Add a new milestone via sidebar quick-add button (auto-selects it in Inspector)
    fireEvent.click(screen.getByRole('button', { name: 'Milestone' }));
    expect(screen.getAllByText('New Milestone').length).toBeGreaterThan(0);

    // Edit custom hex color in Inspector
    const hexInput = screen.getByLabelText('Custom hex color') as HTMLInputElement;
    fireEvent.change(hexInput, { target: { value: '#14B8A6' } });
    expect(hexInput.value).toBe('#14B8A6');

    // Add a dependency predecessor in Inspector
    const depSelect = screen.getByLabelText('Add dependency') as HTMLSelectElement;
    fireEvent.change(depSelect, { target: { value: 'task-research' } });
    expect(screen.getByTitle('Remove dependency')).toBeTruthy();

    // Open Import CSV modal, load sample CSV, and replace chart
    fireEvent.click(screen.getByRole('button', { name: /Import CSV/i }));
    expect(screen.getByText('Import from CSV')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Load Sample CSV/i }));
    expect(screen.getByText(/Ready to import:/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Replace Chart/i }));
    expect((screen.getByLabelText('Project title') as HTMLInputElement).value).toBe(
      'Q3 Platform Delivery',
    );

    // Open YAML / JSON drawer
    fireEvent.click(screen.getByRole('button', { name: /YAML \/ JSON/i }));
    expect(screen.getByText('Live synced')).toBeTruthy();

    // Open Export modal
    fireEvent.click(screen.getByRole('button', { name: /^Export$/i }));
    expect(screen.getByText('Export Chart')).toBeTruthy();
    expect(screen.getByAltText(/Preview of Q3 Platform Delivery/i)).toBeTruthy();
  });
});
