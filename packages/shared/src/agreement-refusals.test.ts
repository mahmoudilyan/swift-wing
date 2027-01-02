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
  ...['ميزانية الإعلانات الموافق عليها'],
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
