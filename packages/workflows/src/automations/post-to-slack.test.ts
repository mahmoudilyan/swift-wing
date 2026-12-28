import type { ClaimedDigest } from '@swift-wing/database';
import { expect, test } from 'vitest';
import { writeLeadMessage } from './post-to-slack.ts';

const step: ClaimedDigest['step'] = {
  id: '0199c3b0-0000-7000-8000-000000000001',
  type: 'post_to_slack',
  channel: { id: 'C1', name: 'sales' },
  each: 'lead',
  message: '',
};

type Lead = Parameters<typeof writeLeadMessage>[1];

function write(fields: Lead['facts']['fields']) {
  const facts = { fields, columns: {}, isEmailVerified: false };
  return writeLeadMessage(step, { facts });
}

test.each([
  [{ name: 'Ada Lane', company: 'Acme <UK>' }, 'Ada Lane, Acme &lt;UK&gt;'],
  [{ name: 'Ada Lane', company_domain: 'acme.example' }, 'Ada Lane'],
  [{ company: 'Noor Store', company_domain: 'noor.example' }, 'Noor Store'],
  [{ company_domain: 'noor.example' }, 'noor.example'],
  [{}, 'Unnamed lead'],
])('names the lead %j in a message without words', (fields, words) => {
  expect(write(fields)).toBe(words);
});
