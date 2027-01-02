import { expect, test } from 'vitest';
import type { AgreementDateOrder } from './agreement-date.ts';
import { createRefusalReader, readRefusalKinds, speaksOfConsent } from './agreement-refusals.ts';
import { createWithdrawalReader } from './agreement-withdrawals.ts';

const now = new Date('2026-12-01T00:00:00Z');
const day = '2026-04-03';

type Row = Record<string, string>;
type Options = { on?: string | null; order?: AgreementDateOrder | null };

function readRow(row: Row, { on = day, order = null }: Options = {}) {
  const columns = Object.entries(row).map(([header, value], index) => ({
    ...{ index, kinds: readRefusalKinds(header, [value]), isNamed: speaksOfConsent(header) },
  }));
  const places = { answerAt: null, dateAt: null, now, order };
  const values = Object.values(row);
  const withdrawal = createWithdrawalReader(columns, places)(values, on);
  if (withdrawal !== undefined) {
    expect(createRefusalReader(columns, { answerAt: null, now })(values, on)).toBe(true);
  }
  return withdrawal;
}

const isClear =
  (header: string) =>
  (value: string): boolean =>
    readRow({ [header]: value }) !== undefined;

const left = [
  ...['Unsubscribed', 'UNSUBSCRIBED', 'opted_out', 'Opted out', 'optedout', 'Withdrawn', 'Revoked'],
  ...['Consent withdrawn', 'Withdrew consent', 'Never subscribed', 'NOT_SUBSCRIBED', 'No consent'],
  ...['Opt-in withdrawn', 'Opt-in revoked', 'Opt-in declined', 'Opt-in refused', 'Revoked opt-in'],
  ...['Never opted in', 'Not agreed', 'Do not agree', 'Did not agree'],
  ...['Do not contact', 'DNC', 'Blacklisted', 'No ads', 'No marketing', 'Permission denied'],
  ...['ألغى الاشتراك', 'انسحبت', 'سحب الموافقة', 'غير مشترك', 'غير موافق', 'لا أوافق', 'لم توافق'],
  ...['عدم التواصل', 'تم إلغاء الاشتراك', 'تم سحب الموافقة', 'تم الانسحاب'],
  ...['Has unsubscribed', 'Is unsubscribed', 'Has not agreed', 'Has been revoked'],
];
const turnedDown = [
  ...['Declined', 'Refused', 'Denied', 'Rejected', 'Objected', 'Excluded', 'Has declined'],
  ...['رفض', 'مرفوضة', 'تم الرفض', 'ملغي', 'ملغية', 'مستبعد'],
];
const plainNoes = ['No', ' NO. ', 'n', 'false', '0', '٠', 'لا', '❌', '☐'];
const unclear = [
  ...['', '-', 'n/a', 'Pending', 'Consent pending', 'unknown', 'Maybe', '?', 'Cleaned', 'Bounced'],
  ...['Not withdrawn', 'Never unsubscribed', 'No, thanks', 'Not yet', 'yes, but no emails'],
  ...['Unsubscribed from Netflix', 'Told us that she unsubscribed', 'Runs no ads', 'Cancelled'],
  ...['Opted out, opted in', 'Opt-in/Opt-out', 'Opt-out consent', 'Unsubscribed, subscribed'],
  ...['Opted in, declined', 'Opt-out, opt-in', 'Subscribed, withdrawn'],
  ...['Was not unsubscribed', '☒', 'تم'],
  ...['Ads rejected by Meta', 'in May', 'Yes', 'Subscribed', day, '30/06/26', '1448-03-15', '2'],
];

test.each(['Ads consent', 'Opt-in', 'Consent (1 = yes, 0 = no)', 'Status', 'الموافقة'])(
  'only a cell that is a no or a withdrawal as a whole is clear under %s',
  (header) => {
    expect(left.filter((value) => !isClear(header)(value))).toEqual([]);
    expect(unclear.filter(isClear(header))).toEqual([]);
  },
);

test('a word that can be about an order is clear only in a column about consent', () => {
  for (const header of ['Ads consent', 'Opt-in', 'Consent withdrawn on', 'الموافقة']) {
    expect(turnedDown.filter((value) => !isClear(header)(value))).toEqual([]);
  }
  for (const header of ['Payment status', 'Order status', 'Quote', 'Status', 'حالة الطلب']) {
    expect(turnedDown.filter(isClear(header))).toEqual([]);
  }
  const read = createWithdrawalReader([], { answerAt: 0, dateAt: 1, now, order: null });
  expect(read(['Declined', ''], null)).toEqual({ on: null });
  expect(read(['', 'Rejected'], null)).toEqual({ on: null });
});

test('a plain no is clear in a column about a yes', () => {
  expect(plainNoes.filter((value) => !isClear('Ads consent')(value))).toEqual([]);
});

test('a plain no says nothing about consent in another column, also next to a clear no', () => {
  for (const header of ['Paid', 'Delivered', 'Payment accepted', 'Status', 'تم الدفع']) {
    for (const other of ['Declined', 'مرفوض', 'Unsubscribed']) {
      const columns = [
        ...[
          { index: 0, kinds: readRefusalKinds(header, [other]), isNamed: speaksOfConsent(header) },
        ],
      ];
      const read = createWithdrawalReader(columns, {
        answerAt: null,
        dateAt: null,
        now,
        order: null,
      });
      expect(columns[0]?.kinds).toEqual(['given']);
      expect(plainNoes.filter((value) => read([value], day) !== undefined)).toEqual([]);
      expect(read(['Unsubscribed'], day)).toEqual({ on: day });
    }
  }
});

test.each(['Consent withdrawn on', 'Opted out', 'Do not contact', 'إلغاء الاشتراك'])(
  'a yes, a tick or a day that has come is clear under %s',
  (header) => {
    const yes = [
      'Yes',
      'y',
      'TRUE',
      '1',
      '١',
      'نعم',
      'x',
      '✓',
      '✅',
      day,
      '13/09/2026',
      'Withdrawn',
    ];
    const no = [
      ...[...plainNoes, 'Pending', 'in May', 'Not relevant to me', 'Active', '2026-04-02'],
      ...['2028-09-01', '20260901', '0000-00-00', '24 months', ''],
    ];

    expect(yes.filter((value) => !isClear(header)(value))).toEqual([]);
    expect(no.filter(isClear(header))).toEqual([]);
  },
);

test('only a day of expiry that is over is clear in a column about the end', () => {
  const header = 'Consent expires on';
  const over = ['2026-09-01', '30/06/2026', '2026-11-30'];
  const open = [
    ...['2026-12-01', '2028-09-01', 'Never', 'Expired', 'Yes', 'No', '24 months', '2026-04-02'],
    ...['30/06/25', '2025-01-01', ''],
  ];

  expect(over.filter((value) => !isClear(header)(value))).toEqual([]);
  expect(open.filter(isClear(header))).toEqual([]);
});

test.each(['Opt-in/opt-out', 'Consent (yes/no/pending)', 'Agreed/Not agreed'])(
  'neither yes, no nor a day is clear under %s, but a withdrawal is',
  (header) => {
    expect(['Yes', 'No', '0', '1', day, '2026-09-01'].filter(isClear(header))).toEqual([]);
    expect(isClear(header)('Opted out')).toBe(true);
  },
);

test('a row is from the day when somebody withdrew, or else from the day when they agreed', () => {
  expect(readRow({ Status: 'Unsubscribed' })).toEqual({ on: day });
  expect(readRow({ Status: 'Unsubscribed' }, { on: null })).toEqual({ on: null });
  expect(readRow({ 'Withdrawn on': '2026-09-01' })).toEqual({ on: '2026-09-01' });
  expect(readRow({ 'Withdrawn on': '2026-09-01' }, { on: null })).toEqual({ on: '2026-09-01' });
  expect(
    readRow({ Status: 'Unsubscribed', 'Withdrawn on': '2026-09-01', 'Opted out on': '2026-10-01' }),
  ).toEqual({ on: '2026-10-01' });
  expect(readRow({ Status: 'Unsubscribed', 'Withdrawn on': '2026-03-01' })).toEqual({ on: day });
});

test('the day of an expiry counts only when the row has no other day', () => {
  const expiry = { 'Consent expires on': '2026-09-01' };

  expect(readRow(expiry)).toEqual({ on: day });
  expect(readRow(expiry, { on: null })).toEqual({ on: '2026-09-01' });
  expect(readRow({ ...expiry, Status: 'Unsubscribed' }, { on: null })).toEqual({ on: null });
});

test('a day that can be read in two ways is clear only when both ways are, and the later one counts', () => {
  const header = 'Consent withdrawn on';
  const read = (value: string, options: Options) => readRow({ [header]: value }, options);

  expect(read('05/06/2026', {})).toEqual({ on: '2026-06-05' });
  expect(read('05/06/2026', { order: 'day_first' })).toEqual({ on: '2026-06-05' });
  expect(read('05/03/2026', {})).toBeUndefined();
  expect(read('05/03/2026', { order: 'month_first' })).toEqual({ on: '2026-05-03' });
  expect(read('05/03/2026', { order: 'day_first' })).toBeUndefined();
});

test('the other days of a column decide how to read it, before those of the agreement', () => {
  const columns = [
    { index: 0, kinds: ['ended'] as const, isNamed: true, order: 'day_first' as const },
  ];
  const places = { answerAt: null, dateAt: null, now };

  for (const order of ['month_first', null] as const) {
    const read = createWithdrawalReader(columns, { ...places, order });
    expect(read(['01/09/2026'], day)).toEqual({ on: '2026-09-01' });
    expect(read(['09/01/2026'], day)).toBeUndefined();
  }
});

test('the answer and the day itself can say no as well', () => {
  const read = createWithdrawalReader([], { answerAt: 1, dateAt: 0, now, order: null });

  expect(read([day, 'No'], day)).toEqual({ on: day });
  expect(read([day, 'Unsubscribed'], day)).toEqual({ on: day });
  expect(read([day, 'Pop-up with 10% off'], day)).toBeUndefined();
  expect(read([day, 'Tick box'], day)).toBeUndefined();
  expect(read(['Withdrawn', 'Tick box'], null)).toEqual({ on: null });
  expect(read(['No', ''], null)).toEqual({ on: null });
  expect(['0', '', '-', 'last spring', '❌'].map((value) => read([value, ''], null))).toEqual(
    Array.from({ length: 5 }, () => undefined),
  );
});
