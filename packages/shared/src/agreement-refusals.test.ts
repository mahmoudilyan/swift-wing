import { expect, test } from 'vitest';
import { createRefusalReader, findRefusalColumns, holdsRefusals } from './agreement-refusals.ts';

const now = new Date('2026-12-01T00:00:00Z');
const day = '2026-04-03';

function isRefused(
  row: Record<string, string>,
  { date = 'Agreed to ads on', on = day }: { date?: string; on?: string | null } = {},
) {
  const headers = [date, ...Object.keys(row)];
  const refuses = createRefusalReader(headers, { dateAt: 0, answerAt: null, now });
  return refuses([on ?? '', ...Object.values(row)], on);
}

test.each([
  ...['Ads consent', 'Consent', 'ads_agreement', 'Opt-in', 'Marketing consent', 'Agreed'],
  ...['Permission', 'Accepts marketing', 'adsConsent', 'الموافقة', 'Consent status'],
])('a row that says no under %s did not agree', (header) => {
  expect(
    [
      ...['No', 'false', '0', 'n', 'لا', ' NO ', 'Withdrawn', 'opted out', 'not given', 'مرفوض'],
      ...['Not accepted', 'لم توافق', 'Never subscribed', 'Do not agree', 'No, thanks', 'رفضت'],
    ].map((value) => isRefused({ [header]: value })),
  ).toEqual(Array.from({ length: 16 }, () => true));
  expect(
    ['Yes', 'true', '1', '', '-', 'Form at our fair', day].map((value) =>
      isRefused({ [header]: value }),
    ),
  ).toEqual(Array.from({ length: 7 }, () => false));
});

test.each([
  ...['Ads consent withdrawn on', 'Consent revoked date', 'Ads opt-in cancelled at'],
  ...['Unsubscribed', 'Opted out', 'No consent', "Didn't agree to ads", 'Consent expired'],
  ...['consentWithdrawnAt', 'تاريخ سحب الموافقة', 'إلغاء الاشتراك', 'Declined ads on'],
])('a row with a value under %s withdrew', (header) => {
  const read = (value: string) => isRefused({ [header]: value });

  expect(['Yes', 'true', '1', 'x', day, '2026-09-01', '01/09/2026', 'in May'].map(read)).toEqual(
    Array.from({ length: 8 }, () => true),
  );
  expect(['', '-', 'No', '0', 'false', 'لا', 'Active', 'Opted in'].map(read)).toEqual(
    Array.from({ length: 8 }, () => false),
  );
});

const reasons = [
  ...['Not relevant to me', 'Do not contact', 'No more ads', 'No ads', 'No marketing', 'No time'],
  ...['No more emails', 'Do not email', 'Do not use for ads', 'Never contact again', 'Not useful'],
  ...['لا ترسل', 'غير مهتم', 'غير مناسب'],
];

test.each(['Opt-out reason', 'Opted out', 'Ads consent withdrawn', 'سبب سحب الموافقة'])(
  'a sentence with a no under %s is a withdrawal',
  (header) => {
    expect(reasons.filter((value) => !isRefused({ [header]: value }))).toEqual([]);
    expect(reasons.filter((value) => !holdsRefusals(header, [value], now))).toEqual([]);
  },
);

const never = [
  ...['0000-00-00 00:00:00', '0000-00-00', '00/00/0000', '٠٠٠٠-٠٠-٠٠', '0001-01-01T00:00:00Z'],
  ...['1970-01-01 00:00:00', '01/01/1900', 'Never', 'Not withdrawn', 'No expiry', 'Unlimited'],
  ...['24 months', 'still valid', 'Not yet'],
];

test.each([
  ...[
    'Consent withdrawn at',
    'Consent expired on',
    'Consent expires on',
    'Ads consent valid until',
  ],
  ...['Consent expiry date', 'Opted out', 'Ads consent end date', 'تاريخ انتهاء الموافقة'],
])('an empty date or a never under %s ends nothing', (header) => {
  expect(never.filter((value) => isRefused({ [header]: value }))).toEqual([]);
  expect(isRefused({ [header]: '2026-09-01' })).toBe(true);
  expect(isRefused({ [header]: '2028-09-01' })).toBe(false);
});

test.each(['Consent expires on', 'Consent expiry date', 'Ads consent valid until'])(
  'only a day that has passed or clear words end the agreement under %s',
  (header) => {
    const read = (value: string) => isRefused({ [header]: value });

    expect(['Yes', 'x', 'two years later', '2028', '12/2026', '2025'].filter(read)).toEqual([]);
    expect(['Expired', 'Withdrawn', 'Not valid', 'منتهية'].filter(read)).toHaveLength(4);
    expect(isRefused({ [header]: '09/2025' }, { on: '2024-04-03' })).toBe(true);
  },
);

const agreedIn2024 = { on: '2024-04-03' };

test.each(['Consent expires on', 'Consent expiry date', 'Ads consent valid until'])(
  'a day or month that has passed ends the agreement under %s, however it is written',
  (header) => {
    const isOver = (value: string) => isRefused({ [header]: value }, agreedIn2024);

    const passed = [
      ...['30/06/25', '30.6.25', '06/30/25', '25-06-30', '20250630', '20250630 10:00', '1 Jun 25'],
      ...['Jun 1, 25', '01-Jun-25', '30/06/2025', '46266', '46266.5', '٣٠/٠٦/٢٥', '٢٠٢٥٠٦٣٠'],
      ...['09/2026', '2026-09', 'Sep 2026', 'September 2026', 'Sep-26', '09/26', '2025'],
    ];
    expect(passed.filter((value) => !isOver(value))).toEqual([]);
    const toCome = [
      ...['30/06/28', '20280630', '1 Jun 28', '47000', '12/2026', 'Dec 2026', 'Dec-26', '2026-12'],
      ...['12/26', '2026', '2028', 'end of 2028', 'Q3 2028', '24 months', '12-month', '2 yrs'],
      ...['24 months after the form', '٢٤ شهرًا', '00000000', '19700101', 'No end', 'No limit'],
    ];
    expect(toCome.filter(isOver)).toEqual([]);
  },
);

test('an expiry with digits that nobody can read gives no date', () => {
  const values = ['30/06', '1 Jun', '30062025', '1751241600', '1448-03-15', '31/02/2026', 'Q3 26'];
  const read = (value: string) => isRefused({ 'Consent expires on': value }, agreedIn2024);

  expect([...values, '3 months ago', 'until 30/06/2025', 'from 2024 to 2028'].every(read)).toBe(
    true,
  );
});

test('an expiry before they agreed belongs to an earlier agreement', () => {
  const read = (value: string) => isRefused({ 'Consent expires on': value });

  expect(['30/06/25', '20250630', '03/2026', 'Mar-26', '2025'].filter(read)).toEqual([]);
  expect(['04/2026', '30/04/26'].filter(read)).toHaveLength(2);
});

test('a day in the Islamic calendar is no empty date', () => {
  expect(isRefused({ 'Consent withdrawn on': '1448-03-15' })).toBe(true);
});

test('somebody who agreed again after they withdrew agreed, and a day to come changes nothing', () => {
  expect(isRefused({ 'Consent withdrawn on': '2026-04-02' })).toBe(false);
  expect(isRefused({ 'Consent withdrawn on': '03/04/2026' }, { on: '2026-03-20' })).toBe(true);
  expect(isRefused({ 'Consent expires on': '2028-01-01' })).toBe(false);
  expect(isRefused({ 'Consent withdrawn on': '2026-04-02' }, { on: null })).toBe(true);
});

test.each([
  ...['Runs Meta ads', 'Ads stopped on', 'Name', 'Price agreed', 'Subscription cancelled at'],
  ...['Agreement end date', 'Permission level', 'Unsubscribe link', 'Notes', 'Expiry date'],
])('a column named %s says nothing about it', (header) => {
  expect(['No', '0', 'Yes', day].some((value) => isRefused({ [header]: value }))).toBe(false);
});

test('a no to emails does not touch a date that names ads', () => {
  const row = { 'Email opt-in': 'No', 'Unsubscribed from emails': 'Yes' };

  expect(isRefused(row)).toBe(false);
  expect(isRefused(row, { date: 'Facebook opt-in date' })).toBe(false);
  expect(isRefused(row, { date: 'Consent date' })).toBe(true);
  expect(isRefused(row, { date: 'Email opt-in date' })).toBe(true);
});

test.each([
  ...['Accepts phone orders', 'Agreed ads budget', 'Agreed price for ads', 'Accepts calls'],
  ...['Accepts SMS Marketing', 'WhatsApp opt-in', 'Allows push notifications'],
  ...['ميزانية الإعلانات الموافق عليها', 'الموافقة على طلبات الواتساب'],
  ...['SMS consent', 'SMS opt-out', 'Opted out of texts', 'Push notification opt-out'],
  ...['Consent to online orders', 'Ads budget approved', 'Agreed monthly ads spend'],
  ...['Ads budget declined', 'Accepts email orders', 'Phone orders accepted'],
])('a no under %s does not touch a date of another matter', (header) => {
  for (const date of ['Consent date', 'Agreed to ads on', 'Email opt-in date']) {
    expect(isRefused({ [header]: 'No' }, { date })).toBe(false);
    expect(isRefused({ [header]: '0' }, { date })).toBe(false);
  }
});

test.each([
  ...['Accepts marketing', 'Ads consent at order', 'Agreed to ads and calls'],
  ...['Accepts email and SMS marketing', 'Agreed to ads by phone'],
])('a no under %s still counts', (header) => {
  expect(isRefused({ [header]: 'No' }, { date: 'Consent date' })).toBe(true);
});

test.each([
  ...[
    'Agreed to ads in online orders',
    'Ads consent at online order',
    'Agreed to ads at phone order',
  ],
  ...[
    'Marketing consent (online orders)',
    'Consent from online orders',
    'Consent from phone orders',
  ],
  ...[
    'Accepts ads and price offers',
    'Accepts price offers by email',
    'Online orders: ads consent',
    'Agreed to ads (price list)',
    'Marketing accepted, online orders',
  ],
  ...['موافقة على الاعلانات عند الطلبات', 'Consent by phone', 'Opted in via WhatsApp'],
])('a no under %s counts, because it only says where they were asked', (header) => {
  for (const date of ['Consent date', 'Agreed to ads on']) {
    expect(isRefused({ [header]: 'No' }, { date })).toBe(true);
  }
});

test.each([
  ...['Consent withdrawn by phone on', 'Opted out by phone', 'Consent revoked by phone'],
  ...[
    'Withdrew consent via WhatsApp on',
    'Consent withdrawn over the phone',
    'Opted out on WhatsApp',
  ],
  ...['Opted out through SMS or email', 'Consent withdrawn by email on', 'Unsubscribed by email'],
  ...[
    'Opt-out notification date',
    'Opt-out text received on',
    'Withdrawal notification received',
    'Consent withdrawn (phone)',
    'Opted-out SMS notification date',
    'Withdrew by text',
  ],
  ...['Opt-out email received on', 'Text about opt-out', 'Consent withdrawn in online orders'],
  ...[
    'تاريخ سحب الموافقة عبر الاتصال',
    'تاريخ سحب الموافقة عبر الواتساب',
    'سحب الموافقة عن طريق البريد',
  ],
])('a day under %s ends the agreement, whatever way they used', (header) => {
  for (const date of ['Consent date', 'Agreed to ads on']) {
    expect(isRefused({ [header]: '2026-09-01' }, { date })).toBe(true);
    expect(findRefusalColumns([date, header], { dateAt: 0, answerAt: null })).toHaveLength(1);
  }
});

test('how somebody answered about another matter says nothing', () => {
  expect(isRefused({ 'Meeting accepted by email': 'No' })).toBe(false);
  expect(isRefused({ 'Order refused by phone': 'Yes' }, { date: 'Consent date' })).toBe(false);
});

test('a no to SMS counts when the date is about SMS', () => {
  expect(isRefused({ 'SMS consent': 'No' }, { date: 'SMS opt-in date' })).toBe(true);
});

const endings = [
  ...['Ads consent terminated on', 'Ads consent deactivated on', 'Ads consent disabled at'],
  ...['Ads consent inactive since', 'Ads consent suspended on', 'Ads consent lost on'],
  ...['Ads consent deleted on', 'Ads consent void since', 'تاريخ إيقاف الموافقة على الإعلانات'],
  ...['تاريخ إزالة الموافقة على الإعلانات', 'تاريخ حذف الموافقة على الإعلانات'],
];

test.each(endings)('a day under %s ends the agreement', (header) => {
  expect(isRefused({ [header]: '2026-09-01' }, { date: 'Consent date' })).toBe(true);
});

test('a column with opt in and opt out says it with its value', () => {
  const read = (value: string) => isRefused({ 'Opt-in/opt-out': value });

  expect([read('Opted in'), read('Opted out'), read('out'), read('in')]).toEqual([
    false,
    true,
    true,
    false,
  ]);
});

test('reads the answers too, and never the date itself', () => {
  const headers = ['Ads consent withdrawn on', 'How'];
  const places = { dateAt: 0, answerAt: 1 };
  const refuses = createRefusalReader(headers, { ...places, now });

  expect(refuses([day, 'No'], day)).toBe(true);
  expect(refuses([day, 'Tick box'], day)).toBe(false);
  expect(findRefusalColumns(headers, places).map(({ index }) => index)).toEqual([1]);
  expect(findRefusalColumns(headers, { dateAt: null, answerAt: null })).toMatchObject([
    { index: 0 },
  ]);
});

test('says whether a column holds such a row', () => {
  const holds = (header: string, ...values: string[]) => holdsRefusals(header, values, now);

  expect(holds('Ads consent', 'Yes', 'No')).toBe(true);
  expect(holds('Ads consent', 'Yes', '')).toBe(false);
  expect(holds('Consent withdrawn on', '', day)).toBe(true);
  expect(holds('Consent withdrawn on', '', 'No')).toBe(false);
  expect(holds('How', 'Tick box', 'لا')).toBe(true);
  expect(holds('Ads consent', 'Yes', 'Not accepted')).toBe(true);
  expect(holds('Consent withdrawn on', '0000-00-00 00:00:00', 'Never')).toBe(false);
  expect(holds('Consent expires on', '24 months', 'Never')).toBe(false);
});
