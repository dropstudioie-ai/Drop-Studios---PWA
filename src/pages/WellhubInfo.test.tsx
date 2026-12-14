// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../api', () => ({ api: { settings: vi.fn(async () => ({ booking_window_days: 21, cancellation_cutoff_minutes: 120 })) } }));
const { WellhubInfo } = await import('./WellhubInfo');

describe('Wellhub page', () => {
  it('explains booking, checking in, walk-ins and cancelling with the studio’s own rules', async () => {
    const { container } = render(<MemoryRouter><WellhubInfo /></MemoryRouter>);
    expect(await screen.findByText(/2 hours before/)).toBeInTheDocument();
    const text = container.textContent!;
    expect(text).toContain('up to 3 weeks ahead');
    expect(text).toContain('check in on the Wellhub app');
    expect(text).toContain('without booking');
    expect(text).toContain('one Drop class a day');
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy');
  });
});
