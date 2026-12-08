import { describe, expect, it, vi } from 'vitest';

vi.mock('./supabase', () => ({ supabase: {} }));
const { wellhubErrorText } = await import('./wellhub');

describe('wellhubErrorText', () => {
  it('turns saved Wellhub errors into plain English', () => {
    expect(wellhubErrorText('403: {"errors":[{"message":"No check-in found for this user"}]}')).toBe('Wellhub said no: No check-in found for this user');
    expect(wellhubErrorText('403: {"Message":"User is not authorized"}')).toBe('Wellhub said no: User is not authorized');
    expect(wellhubErrorText('503: upstream down')).toBe('Wellhub had a problem; it will be tried again: upstream down');
    expect(wellhubErrorText('404: ')).toBe('Wellhub couldn’t find it');
    expect(wellhubErrorText('network: fetch failed')).toBe('Couldn’t reach Wellhub; it will be tried again');
    expect(wellhubErrorText(null)).toBe('');
  });
});
