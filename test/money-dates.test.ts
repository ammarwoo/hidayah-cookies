import { describe, expect, it } from 'vitest';
import { monthOf, todayMYT } from '../src/server/lib/dates';
import { formatRM, fromSen, toSen } from '../src/server/lib/money';

describe('money and date helpers', () => {
  it('converts RM and sen without floating-point drift', () => {
    expect(toSen(28)).toBe(2800);
    expect(toSen('19.90')).toBe(1990);
    expect(fromSen(1990)).toBe(19.9);
    expect(formatRM(170000)).toBe('RM 1700.00');
  });

  it('extracts YYYY-MM and computes MYT date', () => {
    expect(monthOf('2026-12-07')).toBe('2026-12');
    expect(todayMYT(new Date('2026-12-07T18:30:00Z'))).toBe('2026-12-08');
  });
});
