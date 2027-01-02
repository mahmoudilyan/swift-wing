import { expect, test } from 'vitest';
import { findNo, readAgreementAnswer, saysNo } from './agreement-answer.ts';

test.each([
  ...['Tick box in our plugin', 'Notice at checkout', 'Newsletter form', 'Note at the till'],
  ...['Yes, in the form on our website', 'https://shop.example/terms', 'Ticked a box, form 10'],
  ...['Tick box, can change it at any time', 'Form about our objectives', 'Order form v2.0'],
  ...['Event 10:00 in Riyadh', 'Form, signed on 2026-04-03', 'Knows us from a fair'],
  ...['نموذج في موقعنا', 'مربع اختيار في صفحة الدفع'],
])('reads %j as the way they agreed', (value) => {
  expect(readAgreementAnswer(` ${value} `)).toBe(value);
  expect(saysNo(value)).toBe(false);
});

test.each([
  ...['', ' ', '-', 'n/a', 'null', '\u200F', '\u200B', ' \u200B\uFEFF ', '\u200F-\u200F', '✓'],
  ...['yes', 'Yes!', 'True', '1', 'y', 'نعم'],
])('takes %j for no answer, and for no refusal', (value) => {
  expect(readAgreementAnswer(value)).toBeNull();
  expect(saysNo(value)).toBe(false);
});

const noes = [
  ...['no', 'No.', 'FALSE', '0', 'N', 'none', 'لا', '\u200Fلا\u200F', 'Not given', 'Not accepted'],
  ...['Never subscribed', 'NEVER_SUBSCRIBED', 'Not allowed', 'Do not agree', "Didn't agree"],
  ...['Didn’t agree', 'Dont agree', 'No permission', 'No, thanks', 'No thanks', 'Wants no ads'],
  ...['I do not want ads', 'User did not consent', 'Has not opted in', 'Ads consent: no'],
  ...['Said no at the till', 'No, declined', 'No (withdrawn)', 'No longer agrees', 'Not valid'],
  ...['Decline', 'Declined', 'Customer declined ads', 'Refuse', 'Disagree', 'Rejected', 'Denied'],
  ...['Withdrawn', 'Withdrew in May', 'Revoked by email', 'Objected', 'Objects', 'Opposed to ads'],
  ...['Opt out', 'Opted out', 'Opted-out', 'OPTED_OUT', 'Unsubscribed via link', 'Without consent'],
  ...['Clicked the unsubscribe link', 'Not yet', 'Never', 'Expired', 'Terminated', 'Inactive'],
  ...['Suspended', 'Stop', 'Stop emailing me', 'Off', 'Take me off', 'Unchecked', 'Against ads'],
  ...['Consent was not obtained', 'Permission was not received', 'Non-subscribed', 'Cancelled'],
  ...['Asked to be removed', 'Asked us to stop', 'Requested removal', 'Please remove me'],
  ...['Ads: 0', 'Ads: 0, SMS: 1', 'Ads: N', 'Ads = N', 'Ads: N, SMS: Y', 'Ads no, SMS yes'],
  ...['Tick box, withdrew by SMS', 'Accept/decline: declined', 'Cookie banner: reject'],
  ...['Form, no longer agrees', 'Agreed, no longer', 'No. 12/04/2026', '❌', '✗', '☐', '☒'],
  ...['رفضت', 'رفض', 'لا توافق', 'لا أوافق', 'لم توافق', 'لم يوافق', 'غير موافقة', 'غير موافق'],
  ...['مرفوضة', 'مرفوض', 'ملغاة', 'انسحبت', 'سحب الموافقة', 'لا، شكرا', 'العميل لم يوافق'],
  ...['ألغت الاشتراك', 'رافض', 'عدم الموافقة', 'إلغاء الاشتراك', 'معترض', 'ما وافق', 'كلا'],
  ...['Void', 'Voided', 'Disabled', 'Withheld', 'Paused', 'Lost', 'Missing', 'Invalid', 'Denying'],
  ...['Pending', 'Unconfirmed', 'optedout', 'OPTEDOUT', 'Excluded', 'Suppressed', 'Blacklisted'],
  ...['Banned', 'Halted', 'Retracted', 'Forget me', 'Unauthorised', 'Unwilling', 'Nah'],
  ...['مستبعد', 'محظور', 'ممنوع', 'عدم التواصل', 'بلا موافقة'],
  ...['طلب الحذف', 'ليس موافقا', 'لن يوافق', 'مش موافق', 'مو موافق', 'بدون موافقة', 'منتهية'],
];

test.each(noes)('takes %j for a no', (value) => {
  expect(readAgreementAnswer(value)).toBeNull();
  expect(saysNo(value)).toBe(true);
});

test.each([
  ...['Accept/reject banner', 'Tick box, can withdraw at any time', 'Contract no. 12'],
  ...['No condition, tick box at checkout', 'Tick box, not pre-ticked', 'Ads yes, SMS no'],
  ...['Form with an unsubscribe link', 'Valid until revoked, form', 'Order cancellation page'],
  ...['https://shop.example/no/decline-or-accept', 'Not withdrawn', 'نموذج مع رابط إلغاء الاشتراك'],
])('asks for other words than %j, because it makes no exceptions', (value) => {
  expect(readAgreementAnswer(value)).toBeNull();
  expect(saysNo(value)).toBe(true);
});

test.each([
  ['Pop-up with 10% off', 'off'],
  ['Kick-off event form', 'off'],
  ['One-stop shop form', 'stop'],
  ['Form, he didn’t mind', 'didn’t'],
  ['Opt-out form', 'opt out'],
  ['https://shop.example/NO/terms', 'NO'],
  ['Form at our fair, 0 to 5 stars', '0'],
  ['Stars: ٠', '٠'],
  ['2 × tick box', '×'],
  ['نموذج ما بعد الشراء', 'ما'],
  ['صفحة إلغاء الطلب', 'إلغاء'],
  ['Tick box in our plugin', undefined],
])('finds what makes %j read like a no', (value, found) => {
  expect(findNo(value)).toBe(found);
});
