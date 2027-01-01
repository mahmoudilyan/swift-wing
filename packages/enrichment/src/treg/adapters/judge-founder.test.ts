import { expect, test } from 'vitest';
import { pickFounder } from './judge-founder.ts';

const person = (title: string | null, name = 'Ada Example') => ({
  name,
  title,
  linkedin: 'https://www.linkedin.com/in/ada-example',
});
const ada = {
  founder_name: 'Ada Example',
  founder_linkedin: 'https://www.linkedin.com/in/ada-example',
};

test.each([
  'Founder',
  'Founder & CEO',
  'CEO and Co-Founder',
  'Cofounder',
  'Founding Partner',
  'Business Owner',
  'Co-owner',
  'مؤسس',
  'المؤسس والرئيس التنفيذي',
  'مالكة متجر',
  'صاحب المتجر',
])('counts %j as a founder', (title) => {
  expect(pickFounder([person(title)])).toEqual(ada);
});

test.each([
  null,
  '',
  'Store Manager',
  'Chief Executive Officer',
  'Former Founder',
  'Ex-Owner',
  'Assistant to the Founder',
  "Founder's Office",
  'Product Owner',
  'مدير مؤسسة',
  'مساعد المالك',
])('does not count %j as a founder', (title) => {
  expect(pickFounder([person(title)])).toEqual({});
});

test('takes a founder before an owner', () => {
  expect(pickFounder([person('Owner', 'Bob Example'), person('Founder')])).toEqual(ada);
});

test('needs a name and a profile', () => {
  expect(pickFounder([person('Founder', ' ')])).toEqual({});
  expect(pickFounder([{ ...person('Founder'), linkedin: 'linkedin.com/company/acme' }])).toEqual(
    {},
  );
  expect(pickFounder([{ ...person('Founder'), linkedin: null }])).toEqual({});
});
