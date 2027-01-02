import { expect, test } from 'vitest';
import { readAgreementAnswer } from './agreement-answer.ts';

test.each([
  ['Tick box in our plugin', 'Tick box in our plugin'],
  [' Yes, in the form on our website ', 'Yes, in the form on our website'],
  ['No condition, tick box at checkout', 'No condition, tick box at checkout'],
  ['نموذج في موقعنا', 'نموذج في موقعنا'],
  ['https://shop.example/terms', 'https://shop.example/terms'],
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
