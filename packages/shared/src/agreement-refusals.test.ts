import { expect, test } from 'vitest';
import { countRefusals, createRefusalReader, readRefusalKinds } from './agreement-refusals.ts';

const now = new Date('2026-12-01T00:00:00Z');
const day = '2026-04-03';

function isRefused(row: Record<string, string>, { on = day }: { on?: string | null } = {}) {
  const columns = Object.entries(row).map(([header, value], index) => ({
    ...{ index, kinds: readRefusalKinds(header, [value]) },
  }));
  return createRefusalReader(columns, { answerAt: null, now })(Object.values(row), on);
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

test.each([
  ...[
    'Consent not withdrawn',
    'Opt-in/opt-out',
    'Opt-in/out',
    'Opted in or out',
    'Do not contact (unsubscribed)',
  ],
  ...['Consent or no consent', 'Agreed/Not agreed', 'موافق / غير موافق', 'Accepted/declined ads'],
  ...['No: not agreed, yes: agreed', 'Ads, not emails', 'Agree / Disagree', 'موافق / رافض'],
  ...['Consent (yes/no/pending)', 'Consent: yes, no, pending', 'Ads consent yes/no/unconfirmed'],
  ...['Consent (yes / no / withdrawn)', 'Consent (yes/withdrawn/no)', 'Consent (1/0/pending)'],
  ...['Consent (true/false/pending)', 'الموافقة (نعم/لا/ملغي)', 'الموافقة (نعم / لا / رفض)'],
  ...[
    'I agree to receive ads, I can unsubscribe at any time',
    'Ads on/off',
    'Ads approved/blocked',
  ],
  ...['I consent to ads. Withdraw at any time.', 'I want offers and may unsubscribe later'],
  ...['أوافق على استلام الإعلانات ويمكنني إلغاء الاشتراك في أي وقت', 'Ads active/inactive'],
  ...['أريد العروض ويمكنني إلغاء الاشتراك', 'مشترك / ملغي', 'Ads enabled/disabled'],
])('neither yes nor no is clear under %s, which says both', (header) => {
  expect(['Yes', 'No', 'true', '0', day, 'Opted out'].map(under(header))).toEqual(
    Array.from({ length: 6 }, () => true),
  );
  expect(['', '-', 'Opted in'].map(under(header))).toEqual([false, false, false]);
});

test.each([
  ...['Name', 'Company', 'Notes', 'Runs Meta ads', 'Ad group', 'Ads budget', 'Created at'],
  ...['Phone', 'Phone No', 'Phone No (WhatsApp)', 'Contact no.', 'Email', 'Expiry date', 'Contact'],
  ...['Unsubscribe link', 'Consent URL', 'optin_ip', 'Consent ID', 'Consent version'],
  ...[
    'Consent source',
    'Opt-in method',
    'Subscriber name',
    'Meta ads',
    'Runs ads',
    'Active Meta ads',
  ],
  ...['Budget for ads', 'Email for invoices', 'Phone for delivery', 'Social media', 'إذاعة'],
])('a column named %s is not read', (header) => {
  expect(readRefusalKinds(header, ['No', 'Yes', ''])).toEqual([]);
  expect(isRefused({ [header]: 'No' })).toBe(false);
});

test.each([
  ...['SMS consent', 'Accepts SMS Marketing', 'Opted out of texts', 'Accepts phone orders'],
  ...['Agreed ads budget', 'Price agreed', 'Permission level', 'Subscription cancelled at'],
  ...['Ads stopped on', 'Agreement end date', 'Meeting accepted by email', 'End user consent'],
])('a column named %s is read until the customer unticks it', (header) => {
  expect(isRefused({ [header]: 'something' })).toBe(true);
});

test.each([
  ...['الموافقة (نعم/لا)', 'الموافقة (لا / نعم)', 'موافق على الإعلانات نعم / لا'],
  ...['هل وافق على الإعلانات أم لا', 'موافق أم لا', 'الموافقة: نعم أو لا', 'Agreed to ads or not'],
  ...['Consent (1 = yes, 0 = no)', 'Consent (yes=1, no=0)', 'Consent Y/N', 'Consent (no/yes)'],
  ...['الموافقة (1 نعم، 0 لا)', 'Consent: yes, no or unknown', 'Ads (yes/no)'],
])('reads %s, which spells out both answers, as a question about a yes', (header) => {
  expect(['No', 'لا', '0', 'false'].map(under(header))).toEqual([true, true, true, true]);
  expect(['Yes', 'نعم', '1', ''].map(under(header))).toEqual([false, false, false, false]);
});

test.each([
  ...['Opted out (true/false)', 'Consent withdrawn for ads', 'Opt out of receiving ads'],
  ...['إلغاء استقبال الرسائل', 'غير مصرح بالإعلانات', 'لا إذن بالإعلانات'],
  ...['Opted out (yes/no)', 'Unsubscribed Y/N', 'إلغاء الاشتراك (نعم/لا)', 'Withdrew or not'],
  ...['Exclude from ads', 'Exclude from marketing', 'Excluded', 'Suppressed', 'Blacklisted'],
  ...['Email Suppressions', 'emailBlacklisted', 'Declined', 'Refused', 'Rejected', 'Objected on'],
  ...['رفض', 'مرفوض', 'مستبعد من الإعلانات', 'optedout', 'OPTEDOUT', 'email_optedout'],
  ...['Not for ads', 'ليس للإعلانات', 'Does not want ads', 'لا يريد إعلانات', 'لا يرغب بالإعلانات'],
  ...['No ads', 'بدون إعلانات', 'Not interested in ads', 'غير مهتم بالإعلانات', 'No emails'],
  ...['Do not contact', 'عدم التواصل', 'لا تتواصل', 'Do not call', 'لا تتصل', 'عدم الاتصال'],
  ...['Do not disturb', 'عدم الإزعاج', 'Do not send ads', 'لا ترسل إعلانات', 'Pending consent'],
  ...['Consent withdrawn (yes/no)', 'Consent revoked (true/false)', 'Email opted out (yes/no)'],
  ...['Marketing opt-out (yes/no)', 'Has opted out of receiving ads', 'هل ألغى الاشتراك أم لا'],
  ...['تم إلغاء الاشتراك (نعم/لا)', 'تم سحب الموافقة (نعم/لا)'],
])('a yes under %s takes the date away, and a no keeps it', (header) => {
  expect(['Yes', 'TRUE', 'نعم', 'UNSUBSCRIBED'].filter((value) => !under(header)(value))).toEqual(
    [],
  );
  expect(['No', 'لا', ''].filter(under(header))).toEqual([]);
});

test.each([
  ...['Ads allowed', 'السماح بالإعلانات', 'يسمح بالإعلانات', 'Wants ads', 'يرغب بالإعلانات'],
  ...['يريد الإعلانات', 'Receives marketing emails', 'استقبال الإعلانات', 'استلام الرسائل'],
  ...['Interested in ads', 'Newsletter signup', 'Can contact', 'Contactable', 'optedin'],
  ...['Ads', 'Marketing', 'Newsletter', 'E-mail marketing', 'النشرة البريدية', 'الإعلانات'],
  ...[
    'إذن بالإعلانات',
    'الإذن',
    'إذن التسويق',
    'مصرح بالإعلانات',
    'تصريح الإعلانات',
    'بإذن العميل',
  ],
  ...[
    'Social media ads',
    'For ads',
    'For Meta ads',
    'Ads enabled',
    'Marketing enabled',
    'Retargeting',
  ],
  ...[
    'Email enabled',
    'Use for ads',
    'Ads on social networks',
    'Remarketing allowed',
    'Use for Meta',
  ],
  ...['Custom audiences allowed', 'Custom audience', 'Gets newsletter', 'Get offers', 'Ads active'],
  ...['إعلانات وسائل التواصل الاجتماعي', 'إعادة الاستهداف', 'يستخدم للإعلانات', 'تفعيل الإعلانات'],
  ...['Email status', 'Ads status', 'Marketing status', 'Email Marketing Status', 'حالة البريد'],
])('a no under %s takes the date away, and a yes keeps it', (header) => {
  expect(['No', 'لا', 'Unsubscribed', '0'].filter((value) => !under(header)(value))).toEqual([]);
  expect(['Yes', 'نعم', 'Subscribed', ''].filter(under(header))).toEqual([]);
});

test.each([
  ...['Unsubscribed', 'UNSUBSCRIBED', 'Opted out', 'opted_out', 'optedout', 'Withdrawn'],
  ...['Consent withdrawn', 'Never subscribed', 'NEVER_SUBSCRIBED', 'Not subscribed', 'Suppressed'],
  ...['Do not contact', 'DNC', 'No consent', 'Refused', 'ألغى الاشتراك', 'انسحب', 'انسحبت'],
  ...['غير مشترك', 'غير موافق', 'رفض', 'عدم التواصل', 'لا أوافق', 'لم أوافق', 'ملغي', 'رافضة'],
  ...['مرفوضة', 'لا يريد إعلانات', 'لا ترسل إعلانات', 'لا إذن', 'الغى الاشتراك', 'سحب الموافقة'],
  ...['Withdrew consent', 'Disagreed', 'Opted out of ads', 'No longer subscribed', 'Excluded'],
  ...['Unsubscribed from emails', 'Does not agree', 'Did not consent', 'Revoked consent', 'No ads'],
  ...['Do not send ads', 'Not interested in ads', 'Permission denied', 'Unsubscribed from Netflix'],
  ...[
    'Never opted in',
    'Not agreed',
    'Declined',
    'Rejected',
    'Objected',
    'Blacklisted',
    'No marketing',
  ],
  ...['Do not email', 'Do not call', `${' '.repeat(40)}Unsubscribed`],
  ...['Refused ads', 'Declined ads', 'رفض الإعلانات', 'Rejected marketing'],
])('one cell with %s is enough to read a column under any name', (left) => {
  for (const header of ['Status', 'Lifecycle', 'الحالة', 'Consent source', '']) {
    expect(readRefusalKinds(header, ['', 'Lead', ` ${left} `])).toEqual(['given']);
    expect(isRefused({ [header]: left })).toBe(true);
  }
});

test('a cell that only mentions a withdrawal does not make a column about consent', () => {
  const cells = [
    ...['Told us that she unsubscribed from Netflix last year', 'Subscribed', 'No', 'Active'],
    ...['Cancelled', 'Not contacted', 'No email', 'Not running ads', 'Uses no newsletter tool'],
  ];

  expect(readRefusalKinds('Notes', cells)).toEqual([]);
  expect(readRefusalKinds('Opted out', ['Unsubscribed'])).toEqual(['ended']);
});

test('reads only the columns that it gets, and a no in the answers', () => {
  const kinds = readRefusalKinds('Ads consent', []);
  const refuses = createRefusalReader([{ index: 2, kinds }], { answerAt: 1, now });

  expect(refuses([day, 'No', ''], day)).toBe(true);
  expect(refuses([day, 'Accept/reject banner', ''], day)).toBe(true);
  expect(refuses([day, 'Tick box', ''], day)).toBe(false);
  expect(refuses([day, 'Yes', ''], day)).toBe(false);
  expect(refuses([day, '', 'No'], day)).toBe(true);
  expect(refuses([day, '', '', 'No'], day)).toBe(false);
});

test('counts the rows that a column can take a date from', () => {
  expect(countRefusals('Ads consent', ['Yes', 'No', '', 'Pending'], now)).toBe(2);
  expect(countRefusals('Consent withdrawn on', ['', day, 'No', '2028-01-01'], now)).toBe(1);
  expect(countRefusals('Consent expires on', ['Never', '2028-01-01'], now)).toBe(0);
  expect(countRefusals('Status', ['Subscribed', 'Unsubscribed', 'Cleaned', ''], now)).toBe(2);
  expect(countRefusals('Ads consent', [''], now)).toBe(0);
  expect(countRefusals('Notes', ['No'], now)).toBeNull();
});
