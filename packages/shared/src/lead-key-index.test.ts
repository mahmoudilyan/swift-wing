import { expect, test } from 'vitest';
import { createLeadKeyIndex } from './lead-key-index.ts';
import { leadKeys } from './lead-keys.ts';

const ada = { name: 'Ada Example', company: 'Acme GmbH' };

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
