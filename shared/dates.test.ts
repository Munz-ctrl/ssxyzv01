import { describe, expect, it } from 'vitest';
import { addMonths, eventDate, futureOnly, isDate, longDate, relativeDate } from './dates.js';

describe('agent dates (03y3)', () => {
  it('"in 6 weeks" on 2026-12-06 is 2027-01-17, whatever the model said', () => {
    expect(eventDate('2026-01-17', 'in 6 weeks', '2026-12-06')).toBe('2027-01-17');
    expect(eventDate(null, 'in 6 weeks', '2026-12-06')).toBe('2027-01-17');
  });

  it('works out the simple relative phrases itself', () => {
    expect(relativeDate('tomorrow', '2026-12-31')).toBe('2027-01-01');
    expect(relativeDate('the day after tomorrow', '2026-12-31')).toBe('2027-01-02');
    expect(relativeDate('in a month', '2026-01-31')).toBe('2026-02-28');
    expect(relativeDate('in two years', '2026-12-06')).toBe('2028-12-06');
    expect(relativeDate('3 days from now', '2026-12-30')).toBe('2027-01-02');
    expect(relativeDate('next week', '2026-12-28')).toBe('2027-01-04');
    expect(relativeDate('last tuesday', '2026-12-06')).toBeNull();
  });

  it('never turns a future phrase into a past date', () => {
    // "by march" said in december: the model forgot the year
    expect(eventDate('2026-03-01', 'by march', '2026-12-06')).toBe('2027-03-01');
    // a past event stays in the past
    expect(eventDate('2026-11-20', 'last month', '2026-12-06')).toBe('2026-11-20');
    // a future date is kept
    expect(eventDate('2027-02-14', "on valentine's day", '2026-12-06')).toBe('2027-02-14');
    expect(eventDate('nonsense', 'soon', '2026-12-06')).toBeNull();
  });

  it('keeps deadlines in the future', () => {
    expect(futureOnly('2026-01-17', '2026-12-06')).toBe('2027-01-17');
    expect(futureOnly('2024-05-01', '2026-12-06')).toBeNull();
    expect(futureOnly('2026-12-06', '2026-12-06')).toBe('2026-12-06');
  });

  it('gives agents the full date with the year', () => {
    expect(longDate('2026-12-06')).toBe('sunday 6 december 2026');
    expect(isDate('2026-02-30')).toBe(false);
    expect(addMonths('2026-12-31', 2)).toBe('2027-02-28');
  });
});
