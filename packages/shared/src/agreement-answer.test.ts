import { expect, test } from 'vitest';
import { readAgreementAnswer, saysRefused, saysStillAgrees } from './agreement-answer.ts';

test.each([
  ['Tick box in our plugin', 'Tick box in our plugin'],
  [' Yes, in the form on our website ', 'Yes, in the form on our website'],
  ['No condition, tick box at checkout', 'No condition, tick box at checkout'],
  ['نموذج في موقعنا', 'نموذج في موقعنا'],
  ['https://shop.example/terms', 'https://shop.example/terms'],
  ['https://shop.example/no/decline-or-accept', 'https://shop.example/no/decline-or-accept'],
])('reads %j as the way they agreed', (value, answer) => {
  expect(readAgreementAnswer(value)).toBe(answer);
});

test.each([
  ...['', ' ', '-', 'n/a', 'none'],
  ...['\u200F', '\u200B', ' \u200B\uFEFF ', '\u200F-\u200F', '✓'],
  ...['Withdrawn', 'Opted out', 'Not given', 'declined', 'مرفوض'],
  ...['no', 'No.', 'FALSE', '0', 'N', 'yes', 'True', '1', 'y', 'لا', 'نعم', '\u200Fلا\u200F'],
])('takes %j for no answer', (value) => {
  expect(readAgreementAnswer(value)).toBeNull();
});

const ways = [
  ...[
    'Notice at checkout',
    'Newsletter form',
    'Nobody was asked twice, tick box',
    'Note at the till',
  ],
  ...['Unticked box, ticked by them', 'Contact form, no. 5', 'Revocable consent in the form'],
  ...[
    'Tick box, not pre-ticked',
    'Not a condition, tick box',
    'No purchase needed, form at our fair',
  ],
  ...[
    'Form with an unsubscribe link',
    'Tick box, can withdraw at any time',
    'Valid until revoked, form',
  ],
  ...['Accept or decline banner', 'No objection, asked at the till', 'Agreed to ads, not to SMS'],
  ...['I agree to ads. If I do not agree, I leave the box blank.', 'Form about our objectives'],
  ...[
    'Order form',
    'Stopped by our stand, signed a form',
    'Off-site event form',
    'Knows us from a fair',
  ],
  ...['Cookie banner with accept and reject buttons', 'Banner with Accept and Decline buttons'],
  ...[
    'Cookie banner: accept/reject',
    'Cookie banner with a reject button',
    'Banner: Decline / Accept all',
  ],
  ...['Lead form, no longer online', 'No. 5 form at our stand', 'Signed up, no double opt-in'],
  ...['Tick box (they did not tick the SMS box)', 'Ads yes, SMS no', 'Tick box, SMS: no'],
  ...['Stand opposite the hall', 'Tick box, as opposed to a pre-ticked one'],
  ...['Asked to stop by our stand, signed a form', 'Form, said no problem with ads'],
  ...['مربع اختيار، بدون شرط', 'نموذج السحب في المعرض', 'نموذج مع رابط إلغاء الاشتراك'],
];

test.each(ways)('reads %j as a way of agreeing, not as a no', (value) => {
  expect(saysRefused(value)).toBe(false);
  expect(readAgreementAnswer(value)).toBe(value);
});

const noes = [
  ...['Not accepted', 'Never subscribed', 'NEVER_SUBSCRIBED', 'Decline', 'Declined', 'Refuse'],
  ...['Disagree', 'Not allowed', 'Do not agree', 'Does not agree', "Didn't agree", 'Didn’t agree'],
  ...[
    'Dont agree',
    'No permission',
    'No, thanks',
    'No thanks',
    'Objected',
    'Objects',
    'I do not want ads',
    'Wants no ads',
  ],
  ...[
    'User did not consent',
    'Has not opted in',
    'Customer declined ads',
    'Ads consent: no',
    'Said no',
  ],
  ...['No, declined', 'No (withdrawn)', 'No. Refused', 'No longer agrees', 'Not valid', 'Opt out'],
  ...['Opted-out', 'OPTED_OUT', 'Withdrew in May', 'Revoked by email', 'Rejected', 'Denied'],
  ...[
    'Unsubscribed via link',
    'Clicked the unsubscribe link',
    'Without consent',
    'Not yet',
    'Never',
  ],
  ...['Expired', 'Terminated', 'Inactive', 'Suspended', 'Stop', 'Off', 'Unchecked', '❌', '✗', '☐'],
  ...['رفضت', 'رفض', 'لا توافق', 'لا أوافق', 'لم توافق', 'لم يوافق', 'غير موافقة', 'غير موافق'],
  ...[
    'مرفوضة',
    'مرفوض',
    'ملغاة',
    'انسحبت',
    'سحب الموافقة',
    'لا، شكرا',
    'العميل لم يوافق',
    'لا، رفض',
  ],
  ...['Consent was not obtained', 'Consent not provided', 'Permission was not received'],
  ...[
    'Said no at the till',
    'Said no thanks',
    'Opposes ads',
    'Non-subscribed',
    'Non-consenting',
    'Opposed',
    'Opposed to ads',
  ],
  ...[
    'Asked to be removed',
    'Asked us to stop',
    'Requested removal',
    'Please remove me',
    'Take me off',
    'Stop emailing me',
    'Against ads',
    'Ads: 0',
    'طلب الحذف',
  ],
  ...['Ads: N', 'Ads = N', 'Ads: N, SMS: Y', 'Ads no, SMS yes', 'Ads, SMS: no'],
  ...['Form, ads and SMS: no', 'Tick box, withdrew by SMS', 'Did not tick the SMS box'],
  ...['Accept/decline: declined', 'Accept or decline: decline', 'Cookie banner: reject'],
  ...['Form, no longer agrees', 'Agreed, no longer', 'No. 12/04/2026', 'No. 3 April 2026'],
  ...['ألغت الاشتراك', 'رافض', 'رافضة'],
  ...['عدم الموافقة', 'إلغاء الاشتراك', 'معترض', 'ما وافق'],
];

test.each(noes)('takes %j for a no', (value) => {
  expect(saysRefused(value)).toBe(true);
  expect(readAgreementAnswer(value)).toBeNull();
});

const lasting = [
  ...[
    'Never',
    'Not withdrawn',
    'Has not withdrawn',
    "Hasn't withdrawn",
    'Never withdrew',
    'Not yet',
  ],
  ...['No withdrawal', 'No objection', 'Not revoked', 'Has not been revoked', 'Not unsubscribed'],
  ...[
    'No expiry',
    'No expiration date',
    'Does not expire',
    'Never expires',
    'Unlimited',
    'Not expired',
  ],
  ...[
    '24 months',
    '2 years',
    'still valid',
    'Still agrees',
    'Active',
    'Opted in',
    'Not applicable',
    '❌',
  ],
  ...[
    'لم يسحب',
    'لم ينسحب',
    'لم يتم سحب الموافقة',
    'غير ملغي',
    'لا ينتهي',
    'لا يوجد',
    'لا مانع',
    'لم يعترض',
    'غير محدود',
    'سارية',
  ],
  ...['No', 'No, never', 'No, still active', 'Until withdrawn', 'Nothing', 'كلا', 'ليس بعد'],
];

test.each(lasting)(
  'takes %j for somebody who still agrees when a column names the end',
  (value) => {
    expect(saysStillAgrees(value)).toBe(true);
  },
);

test.each([
  ...['Yes', 'x', '✓', 'in May', 'Withdrawn', 'Not consented', 'No longer agrees', 'No, declined'],
  ...['Never agreed', 'Not valid any more', '3 months ago', 'Still unsubscribed', 'لم يوافق'],
])('does not take %j for somebody who still agrees', (value) => {
  expect(saysStillAgrees(value)).toBe(false);
});

const leaving = [
  ...['Not relevant to me', 'Do not contact', 'No more ads', 'No ads', 'No marketing'],
  ...['No more emails', 'Do not email', 'Do not use for ads', 'Never contact again'],
  ...['Not useful', 'No time', 'No thanks', 'Not interested', 'Too many emails, never again'],
  ...['Could not unsubscribe', "Can't opt out", 'No purchase', 'Not a condition', 'No pressure'],
  ...['Still annoyed by ads', 'Not relevant, still active', '❌ do not contact'],
  ...['If I get more emails I complain', 'No. 5 in the survey', 'Never unsubscribed fast enough'],
  ...['لا ترسل', 'غير مهتم', 'غير مناسب', 'لا أريد الإعلانات', 'لا يمكن إلغاء الاشتراك'],
];

test.each(leaving)('takes %j for somebody who left when a column names the end', (value) => {
  expect(saysStillAgrees(value)).toBe(false);
});

test.each(['Not withdrawn', 'Never unsubscribed', 'No objection'])(
  'takes %j neither for a no nor for a way of agreeing',
  (value) => {
    expect(saysRefused(value)).toBe(false);
    expect(readAgreementAnswer(value)).toBeNull();
  },
);
