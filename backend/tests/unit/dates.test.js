const { zonedDayRange, zonedToday } = require('../../src/lib/dates');

const KARACHI = 'Asia/Karachi';

function isoRange(range) {
  return [range.start.toISOString(), range.end.toISOString()];
}

describe('zonedDayRange', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('covers whole local days in Asia/Karachi (UTC+5), end exclusive', () => {
    const range = zonedDayRange({ dateFrom: '2026-12-01', dateTo: '2026-12-03', timeZone: KARACHI });

    expect(isoRange(range)).toEqual(['2026-11-30T19:00:00.000Z', '2026-12-03T19:00:00.000Z']);
  });

  it('uses dateTo alone as a single day', () => {
    expect(isoRange(zonedDayRange({ dateTo: '2026-01-01', timeZone: KARACHI }))).toEqual([
      '2025-12-31T19:00:00.000Z',
      '2026-01-01T19:00:00.000Z',
    ]);
  });

  it.each([
    ['2026-12-06T18:59:59.999Z', ['2026-12-05T19:00:00.000Z', '2026-12-06T19:00:00.000Z']],
    ['2026-12-06T19:00:00.000Z', ['2026-12-06T19:00:00.000Z', '2026-12-07T19:00:00.000Z']],
  ])('defaults to today in the shop time zone at %s', (now, expected) => {
    jest.useFakeTimers({ now: new Date(now) });

    expect(isoRange(zonedDayRange({ timeZone: KARACHI }))).toEqual(expected);
  });

  it('runs from dateFrom to today when dateTo is missing', () => {
    jest.useFakeTimers({ now: new Date('2026-12-06T20:30:00.000Z') });

    expect(isoRange(zonedDayRange({ dateFrom: '2026-12-01', timeZone: KARACHI }))).toEqual([
      '2026-11-30T19:00:00.000Z',
      '2026-12-07T19:00:00.000Z',
    ]);
  });

  it.each([
    ['spring forward (23 h)', 'America/New_York', '2026-03-08', '05:00', '2026-03-09T04:00'],
    ['fall back (25 h)', 'America/New_York', '2026-11-01', '04:00', '2026-11-02T05:00'],
    ['midnight in a DST gap', 'America/Santiago', '2026-09-06', '04:00', '2026-09-07T03:00'],
    ['the day before a gap', 'America/Santiago', '2026-09-05', '04:00', '2026-09-06T04:00'],
    ['fall back at midnight', 'America/Santiago', '2026-04-04', '03:00', '2026-04-05T04:00'],
  ])('handles %s in %s', (_, timeZone, day, startTime, end) => {
    const range = zonedDayRange({ dateFrom: day, dateTo: day, timeZone });

    expect(isoRange(range)).toEqual([`${day}T${startTime}:00.000Z`, `${end}:00.000Z`]);
  });
});

describe('zonedToday', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it.each([
    ['2026-12-06T18:59:59.999Z', '2026-12-06'],
    ['2026-12-06T19:00:00.000Z', '2026-12-07'],
  ])('gives the shop day at %s', (now, expected) => {
    jest.useFakeTimers({ now: new Date(now) });

    expect(zonedToday(KARACHI)).toBe(expected);
  });
});
