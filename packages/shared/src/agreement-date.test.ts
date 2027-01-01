import { expect, test } from 'vitest';
import { readAgreementDate } from './agreement-date.ts';
import type { AgreementDateOrder } from './agreement-date.ts';

const now = new Date('2026-07-15T12:00:00Z');

function read(value: string, order: AgreementDateOrder | null = null, at = now) {
  return readAgreementDate(value, { order, now: at });
}

test.each([
  ['2026-04-03', '2026-04-03'],
  [' 2026-4-3 ', '2026-04-03'],
  ['2026/04/03', '2026-04-03'],
  ['2026-04-03T22:10:00+03:00', '2026-04-03'],
  ['2026-04-03T23:59:59.123Z', '2026-04-03'],
  ['2026-04-03 00:10:00 UTC', '2026-04-03'],
  ['2026-04-03 00:10:00.000000+00', '2026-04-03'],
  ['13/04/2026', '2026-04-13'],
  ['04/13/2026', '2026-04-13'],
  ['13.04.2026, 9:05 PM', '2026-04-13'],
  ['04/04/2026', '2026-04-04'],
  ['3 April 2026', '2026-04-03'],
  ['3rd april 2026', '2026-04-03'],
  ['03-Apr-2026', '2026-04-03'],
  ['April 3, 2026', '2026-04-03'],
  ['Sept. 3, 2025', '2025-09-03'],
  ['٢٠٢٦/٠٤/٠٣', '2026-04-03'],
  ['۲۰۲۶/۰۴/۰۳', '2026-04-03'],
  ['\u200f١٣/٠٤/٢٠٢٦\u200f', '2026-04-13'],
  ['\ufeff2026-04-03\u00a0', '2026-04-03'],
  ['29/02/2024', '2024-02-29'],
  ['2000-01-01', '2000-01-01'],
])('reads %j', (value, on) => {
  expect(read(value)).toEqual({ on });
});

test.each([
  'yes',
  'true',
  '',
  ' ',
  '1',
  'n/a',
  '31/02/2026',
  '2026-02-29',
  '29/02/2025',
  '2026-13-01',
  '2026-00-10',
  '03/04/26',
  '3 April 26',
  '3 April',
  '31 April 2026',
  '3 Foo 2026',
  '2026-04',
  '2026',
  '20260403',
  '46115',
  '1447-09-15',
  '15/09/1447',
  '1999-12-31',
  '0000-00-00',
  '2026-04/03',
  '2026-04-03T25:00:00Z',
  'on 2026-04-03',
  '2026-04-03 or later',
  '2026-04-03 2026-04-04',
  '-2026-04-03',
  '12026-04-03',
])('refuses %j, which is no date', (value) => {
  expect(read(value)).toEqual({ problem: 'not_a_date' });
});

test.each(['03/04/2026', '3-4-2026', '03.04.2026', '٠٣/٠٤/٢٠٢٦', '03/04/2026 10:30'])(
  'asks for the order of %j',
  (value) => {
    expect(read(value)).toEqual({ problem: 'two_ways' });
    expect(read(value, 'day_first')).toEqual({ on: '2026-04-03' });
    expect(read(value, 'month_first')).toEqual({ on: '2026-03-04' });
  },
);

test('an order changes no date that can be read in one way only', () => {
  expect(read('13/04/2026', 'month_first')).toEqual({ on: '2026-04-13' });
  expect(read('04/13/2026', 'day_first')).toEqual({ on: '2026-04-13' });
  expect(read('2026-04-03', 'month_first')).toEqual({ on: '2026-04-03' });
  expect(read('31/02/2026', 'day_first')).toEqual({ problem: 'not_a_date' });
});

test('a day is in the future only when it has started nowhere on earth', () => {
  const lastMoment = new Date('2026-07-15T09:59:59.999Z');
  const midnightInKiribati = new Date('2026-07-15T10:00:00Z');

  expect(read('2026-07-16', null, lastMoment)).toEqual({ problem: 'future' });
  expect(read('2026-07-16', null, midnightInKiribati)).toEqual({ on: '2026-07-16' });
  expect(read('2026-07-17', null, midnightInKiribati)).toEqual({ problem: 'future' });
  expect(read('13/04/2569')).toEqual({ problem: 'future' });
  expect(read('08/07/2026', 'month_first')).toEqual({ problem: 'future' });
  expect(read('08/07/2026', 'day_first')).toEqual({ on: '2026-07-08' });
});
