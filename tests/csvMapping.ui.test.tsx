import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import App from '@/App';

describe('Interactive CSV column mapping UI', () => {
  beforeEach(() => {
    if (typeof window.localStorage?.clear === 'function') {
      window.localStorage.clear();
    }
  });

  it('auto-infers date columns on non-standard CSVs and lets the user map remaining columns interactively', () => {
    const { container } = render(<App />);

    fireEvent.click(screen.getByRole('button', { name: /Import CSV/i }));
    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;

    const customCsv = [
      'X1,X2,X3,X4,X5,X6',
      'Corridor Alpha,Transformer Swap,2026-06-01,2026-06-10,500 kV,Noise123',
      'Corridor Alpha,Bus Bar Inspection,2026-06-11,2026-06-15,500 kV,Noise456',
    ].join('\n');

    fireEvent.change(textarea, { target: { value: customCsv } });

    // Column Mapper auto-expands because Name wasn't matched; X3 & X4 should be auto-suggested as start/end
    expect(screen.getByText('Name required')).toBeTruthy();
    expect((screen.getByLabelText('Map column X3') as HTMLSelectElement).value).toBe('start');
    expect((screen.getByLabelText('Map column X4') as HTMLSelectElement).value).toBe('end');
    expect((screen.getByRole('button', { name: /Replace Chart/i }) as HTMLButtonElement).disabled).toBe(true);

    // User manually maps X2 -> name, X1 -> group, and X6 -> ignore (leaving X5 as metadata)
    fireEvent.change(screen.getByLabelText('Map column X2'), { target: { value: 'name' } });
    fireEvent.change(screen.getByLabelText('Map column X1'), { target: { value: 'group' } });
    fireEvent.change(screen.getByLabelText('Map column X6'), { target: { value: 'ignore' } });

    expect(screen.getByText('Name ✓')).toBeTruthy();
    expect(screen.getByText(/1 phases/i)).toBeTruthy();
    expect(screen.getByText(/2 tasks/i)).toBeTruthy();
    expect(screen.getByText(/1 metadata cols \(X5\)/i)).toBeTruthy();
    expect((screen.getByRole('button', { name: /Replace Chart/i }) as HTMLButtonElement).disabled).toBe(false);

    // Reassigning a unique canonical role (X5 -> group) demotes the previous holder (X1) back to metadata
    fireEvent.change(screen.getByLabelText('Map column X5'), { target: { value: 'group' } });
    expect((screen.getByLabelText('Map column X1') as HTMLSelectElement).value).toBe('meta');

    // Switch back to X1 -> group and import
    fireEvent.change(screen.getByLabelText('Map column X1'), { target: { value: 'group' } });
    fireEvent.click(screen.getByRole('button', { name: /Replace Chart/i }));

    expect(screen.getByText('Corridor Alpha')).toBeTruthy();
    expect(screen.getAllByText('Transformer Swap').length).toBeGreaterThan(0);
  });
});
