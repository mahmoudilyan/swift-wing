import { expect, test } from 'vitest';
import { findCompanyOfEmail } from './company-of-email.ts';

test('takes the company from a work email', () => {
  expect(findCompanyOfEmail(' Sara@Noor.example ')).toBe('noor.example');
  expect(findCompanyOfEmail('sara@mail.noor.example')).toBe('mail.noor.example');
  expect(findCompanyOfEmail('sara@yahoo.noor.example')).toBe('yahoo.noor.example');
});

test.each([
  'a@gmail.com',
  'a@outlook.com',
  'a@outlook.sa',
  'a@hotmail.co.uk',
  'a@yahoo.com.sa',
  'a@icloud.com',
  'a@windowslive.com',
  'a@qq.com',
  'nobody',
  'a@localhost',
])('finds no company in %s', (email) => {
  expect(findCompanyOfEmail(email)).toBeNull();
});
