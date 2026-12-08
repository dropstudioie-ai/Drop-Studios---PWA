import { describe, expect, it } from 'vitest';
import { ageOn } from './teens';

describe('teen age', () => {
  it('counts whole years, turning on the birthday', () => {
    expect(ageOn('2012-12-08', '2026-12-07')).toBe(13);
    expect(ageOn('2012-12-08', '2026-12-08')).toBe(14);
    expect(ageOn('2009-02-28', '2027-01-15')).toBe(17);
  });
});
