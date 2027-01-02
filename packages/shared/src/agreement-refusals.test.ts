import { expect, test } from 'vitest';
import { countRefusals, createRefusalReader, findRefusalColumns } from './agreement-refusals.ts';

const now = new Date('2026-12-01T00:00:00Z');
const day = '2026-04-03';
const alone = { dateAt: null, answerAt: null };

function isRefused(
  row: Record<string, string>,
  { ignored = [], on = day }: { ignored?: readonly number[]; on?: string | null } = {},
) {
  const headers = ['Agreed to ads on', ...Object.keys(row)];
  const refuses = createRefusalReader(headers, { dateAt: 0, answerAt: null, ignored, now });
  return refuses([on ?? '', ...Object.values(row)], on);
}

const under =
  (header: string, on: string | null = day) =>
  (value: string) =>
    isRefused({ [header]: value }, { on });

const noes = [
  ...['No', 'false', '0', 'n', 'لا', ' NO ', 'none', 'Never', 'Withdrawn', 'opted out', '❌', '☐'],
  ...['not given', 'مرفوض', 'Not accepted', 'لم توافق', 'Never subscribed', 'Do not agree'],
  ...['No, thanks', 'رفضت', 'Unsubscribed', 'NOT_SUBSCRIBED'],
];
const unclear = [
  ...['Pending', 'unknown', 'Maybe', '?', 'Yes?', 'yes, but only emails', '❌ yes', '-1', '2'],
  ...['Form at our fair', 'last spring', '0000-00-00', '1970-01-01', '46115', '1448-03-15'],
];

test.each([
  ...['Ads consent', 'Consent', 'ads_agreement', 'Opt-in', 'Marketing consent', 'Agreed'],
  ...['Permission', 'Accepts marketing', 'adsConsent', 'الموافقة', 'Consent status', 'Subscribed'],
  ...['Ads consent (yes/no)', 'Ok with ads', 'Allows SMS ads', 'Email opt-in', 'الاشتراك'],
])('only a clear yes, a date or nothing keeps the date under %s', (header) => {
  const yes = [
    ...['Yes', 'y', 'TRUE', '1', 'x', '✓', '✔️', '✅', 'Agreed', 'accepted', 'Consented'],
    ...['Opted in', 'OPTED_IN', 'opt-in', 'Subscribed', 'granted', 'Given', 'active', 'Confirmed'],
    ...['allowed', 'نعم', 'موافق', 'موافقة', 'مشترك', 'أوافق'],
    ...['', ' ', '-', 'n/a', '\u200F', day, '03/04/2026', '2026-04-03T10:00:00Z', '2027-02-01'],
  ];

  expect(yes.filter(under(header))).toEqual([]);
  expect([...noes, ...unclear].filter((value) => !under(header)(value))).toEqual([]);
});

const reasons = [
  ...['Yes', 'true', '1', 'x', '✗', 'in May', 'Withdrawn', 'Not relevant to me', 'No more ads'],
  ...['Do not contact', 'No time', 'Could not unsubscribe', 'لا ترسل', 'غير مهتم', 'Active'],
  ...['24 months', '1448-03-15', '30/06/26', '3 months ago'],
];

test.each([
  ...['Ads consent withdrawn on', 'Consent revoked date', 'Ads opt-in cancelled at'],
  ...['Unsubscribed', 'Opted out', 'Opt-out reason', 'No consent', "Didn't agree to ads"],
  ...['consentWithdrawnAt', 'Consent expired', 'تاريخ سحب الموافقة', 'إلغاء الاشتراك'],
  ...['Declined ads on', 'Ads consent terminated on', 'Ads consent inactive since'],
  ...['Ads consent lost on', 'Ads consent void since', 'Do not contact', 'Do Not Email'],
  ...['Global opt-outs', 'Ads consent off since', 'Consent missing', 'Do not sell or share', 'DNC'],
  ...[
    'Unsubscribed via link on',
    'No marketing',
    'UNSUB_TIME',
    'Withdrawn on',
    'No longer subscribed',
    'Email Opt Out',
  ],
  ...['تاريخ إيقاف الموافقة على الإعلانات', 'تاريخ حذف الموافقة على الإعلانات'],
  ...['Consent withdrawn by phone on', 'Opted out via WhatsApp', 'Opt-out text received on'],
])('only a clear no, an old day or nothing keeps the date under %s', (header) => {
  const fine = [
    ...['', '-', 'n/a', 'No', 'N', '0', 'false', 'Never', 'none', 'Not withdrawn', 'not yet', 'لا'],
    ...['0000-00-00 00:00:00', '00/00/0000', '٠٠٠٠-٠٠-٠٠', '0001-01-01T00:00:00Z', '01/01/1900'],
    ...['1970-01-01 00:00:00', '2026-04-02', '2028-09-01', 'Opted in'],
  ];

  expect(fine.filter(under(header))).toEqual([]);
  expect(reasons.filter((value) => !under(header)(value))).toEqual([]);
  expect([day, '2026-09-01', '01/09/2026', '20260901'].filter(under(header))).toHaveLength(4);
});

test('the day decides whether an end belongs to this agreement', () => {
  const header = 'Consent withdrawn on';

  expect(under(header, '2026-03-20')('03/04/2026')).toBe(true);
  expect(under(header, '2026-05-20')('03/04/2026')).toBe(false);
  expect(under(header, null)('2026-04-02')).toBe(true);
});

test.each([
  ...['Consent expires on', 'Consent expiry date', 'Ads consent valid until'],
  ...['Ads consent end date', 'تاريخ انتهاء الموافقة'],
])('only a day to come or a clear never keeps the date under %s', (header) => {
  const fine = [
    ...['', '-', '0', '0000-00-00', '1970-01-01', 'Never', 'No expiry', 'Unlimited', 'none'],
    ...['Does not expire', '2028-09-01', '1 June 2028', '01/06/2028', 'غير محدودة'],
  ];
  const over = [
    ...['2026-09-01', '2025-01-01', '30/06/2025', 'Expired', 'Withdrawn', 'Yes', 'No', '24 months'],
    ...['2028', '30/06/25', '46266', 'two years later', 'منتهية', '1448-03-15'],
  ];

  expect(fine.filter(under(header))).toEqual([]);
  expect(over.filter((value) => !under(header)(value))).toEqual([]);
});

test.each(['Consent not withdrawn', 'Opt-in/opt-out', 'Do not contact (unsubscribed)'])(
  'neither yes nor no is clear under %s, which says both',
  (header) => {
    expect(['Yes', 'No', 'true', '0', day, 'Opted out'].map(under(header))).toEqual(
      Array.from({ length: 6 }, () => true),
    );
    expect(['', '-', 'Opted in'].map(under(header))).toEqual([false, false, false]);
  },
);

test.each([
  ...['Name', 'Company', 'Notes', 'Runs Meta ads', 'Ad group', 'Ads budget', 'Created at'],
  ...['Phone', 'Phone No', 'Phone No (WhatsApp)', 'Contact no.', 'Email', 'Expiry date', 'Contact'],
  ...['Unsubscribe link', 'Consent URL', 'optin_ip', 'Consent ID', 'Consent version'],
  ...['Consent source', 'Opt-in method', 'Subscriber name'],
])('a column named %s is not read', (header) => {
  expect(findRefusalColumns([header], alone)).toEqual([]);
  expect(isRefused({ [header]: 'No' })).toBe(false);
});

test.each([
  ...['SMS consent', 'Accepts SMS Marketing', 'Opted out of texts', 'Accepts phone orders'],
  ...['Agreed ads budget', 'Price agreed', 'Permission level', 'Subscription cancelled at'],
  ...['Ads stopped on', 'Agreement end date', 'Meeting accepted by email', 'End user consent'],
])('a column named %s is read until the customer unticks it', (header) => {
  const value = 'something';

  expect(findRefusalColumns(['Agreed to ads on', header], { ...alone, dateAt: 0 })).toEqual([1]);
  expect(isRefused({ [header]: value })).toBe(true);
  expect(isRefused({ [header]: value }, { ignored: [1] })).toBe(false);
});

test('an unticked column leaves the other ones in place', () => {
  const row = { 'SMS consent': 'No', 'Ads consent': 'No' };

  expect(isRefused(row, { ignored: [1] })).toBe(true);
  expect(isRefused(row, { ignored: [1, 2] })).toBe(false);
});

test('a no in the answers counts, and the date and the answers are no columns to untick', () => {
  const headers = ['Ads consent withdrawn on', 'How they agreed to ads', 'Ads consent'];
  const places = { dateAt: 0, answerAt: 1 };
  const refuses = createRefusalReader(headers, { ...places, ignored: [], now });

  expect(refuses([day, 'No', ''], day)).toBe(true);
  expect(refuses([day, 'Accept/reject banner', ''], day)).toBe(true);
  expect(refuses([day, 'Tick box', ''], day)).toBe(false);
  expect(refuses([day, 'Yes', ''], day)).toBe(false);
  expect(refuses([day, '', 'No'], day)).toBe(true);
  expect(findRefusalColumns(headers, places)).toEqual([2]);
});

test('counts the rows that a column can take a date from', () => {
  expect(countRefusals('Ads consent', ['Yes', 'No', '', 'Pending'], now)).toBe(2);
  expect(countRefusals('Consent withdrawn on', ['', day, 'No', '2028-01-01'], now)).toBe(1);
  expect(countRefusals('Consent expires on', ['Never', '2028-01-01'], now)).toBe(0);
  expect(countRefusals('Notes', ['No'], now)).toBe(0);
});
