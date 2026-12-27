import { expect, test } from 'vitest';
import { createLeadKeyIndex } from './lead-key-index.ts';
import { areSamePerson, leadKeys } from './lead-keys.ts';
import type { LeadValues } from './lead-keys.ts';

const ada = { name: 'Ada Example', company: 'Acme GmbH' };
const people: LeadValues[] = [
  ada,
  { ...ada, linkedin_url: 'linkedin.com/in/ada' },
  { ...ada, linkedin_url: 'linkedin.com/in/other-ada' },
  { ...ada, work_email: 'ada@acme.com' },
  { name: 'Ada E.', work_email: 'ADA@acme.com', linkedin_url: 'linkedin.com/in/ada' },
  { name: 'Ada Example', company_domain: 'acme.com', work_email: 'ada@home.com' },
  { name: 'Bob Example', company: 'Acme' },
];

test('finds an owner exactly when the two are the same person', () => {
  for (const known of people) {
    const index = createLeadKeyIndex<string>();
    index.add('known', leadKeys(known));
    for (const wanted of people) {
      expect(index.find(leadKeys(wanted)) !== undefined).toBe(
        areSamePerson(leadKeys(known), leadKeys(wanted)),
      );
    }
  }
});

test('prefers a strong key over a weak one', () => {
  const index = createLeadKeyIndex<string>();
  index.add('weak', leadKeys(ada));
  index.add('strong', leadKeys({ name: 'A. Example', work_email: 'ada@acme.com' }));

  expect(index.find(leadKeys({ ...ada, work_email: 'ada@acme.com' }))).toBe('strong');
});

test('finds every owner of a strong key, and only the one left after a merge', () => {
  const index = createLeadKeyIndex<string>();
  index.add('first', leadKeys({ linkedin_url: 'linkedin.com/in/ada' }));
  index.add('second', leadKeys({ work_email: 'ada@acme.com' }));
  const both = leadKeys({ linkedin_url: 'linkedin.com/in/ada', work_email: 'ada@acme.com' });
  expect(index.findByStrongKey(both)).toEqual(['first', 'second']);

  index.merge('second', 'first');

  expect(index.findByStrongKey(both)).toEqual(['first']);
  expect(index.find(leadKeys({ work_email: 'ada@acme.com' }))).toBe('first');
});
