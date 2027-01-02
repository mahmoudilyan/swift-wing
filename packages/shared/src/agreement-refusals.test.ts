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
    ['No', 'false', '0', 'n', 'لا', ' NO ', 'Withdrawn', 'opted out', 'not given', 'مرفوض'].map(
      (value) => isRefused({ [header]: value }),
    ),
  ).toEqual(Array.from({ length: 10 }, () => true));
  expect(
    ['Yes', 'true', '1', '', '-', 'Form at our fair', day].map((value) =>
      isRefused({ [header]: value }),
    ),
  ).toEqual(Array.from({ length: 7 }, () => false));
});

test.each([
  ...['Ads consent withdrawn on', 'Consent revoked date', 'Ads opt-in cancelled at'],
  ...['Unsubscribed', 'Opted out', 'No consent', "Didn't agree to ads", 'Consent expires on'],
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
});
