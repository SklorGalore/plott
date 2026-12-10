import { describe, expect, it, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import App from '@/App';

describe('App UI integration', () => {
  beforeEach(() => {
    if (typeof window.localStorage?.clear === 'function') {
      window.localStorage.clear();
    }
  });

  it('renders the default roadmap, switches zoom, adds a task, and opens YAML & Export views', () => {
    render(<App />);

    // Default project title renders
    const titleInput = screen.getByLabelText('Project title') as HTMLInputElement;
    expect(titleInput.value).toBe('Horizon v2.0 Product Launch');

    // Switch zoom to Month
    fireEvent.click(screen.getByRole('button', { name: 'Month' }));

    // Add a new milestone via sidebar quick-add button
    fireEvent.click(screen.getByRole('button', { name: 'Milestone' }));
    expect(screen.getAllByText('New Milestone').length).toBeGreaterThan(0);

    // Open YAML / JSON drawer
    fireEvent.click(screen.getByRole('button', { name: /YAML \/ JSON/i }));
    expect(screen.getByText('Live synced')).toBeTruthy();

    // Open Export modal
    fireEvent.click(screen.getByRole('button', { name: /^Export$/i }));
    expect(screen.getByText('Export Chart')).toBeTruthy();
    expect(screen.getByAltText(/Preview of Horizon v2.0 Product Launch/i)).toBeTruthy();
  });
});
