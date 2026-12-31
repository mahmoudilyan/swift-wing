import { expect, test } from 'vitest';
import { decideRowStatus, findMissingInput } from './decide-row-result.ts';

const attempt = (outcome: string, reason: string | null = null) => ({ outcome, reason });
const unavailable = attempt('failed', 'source_unavailable');

test.each([
  { attempts: [attempt('failed', 'timed_out'), attempt('accepted')], status: 'found' },
  { attempts: [attempt('not_found'), attempt('failed', 'provider_failed')], status: 'error' },
  { attempts: [attempt('not_found'), unavailable], status: 'not_found' },
  { attempts: [attempt('rejected')], status: 'not_found' },
  { attempts: [attempt('opted_out')], status: 'not_found' },
  { attempts: [unavailable, attempt('missing_input', 'name')], status: 'error' },
  { attempts: [attempt('missing_input', 'name')], status: 'skipped' },
  { attempts: [attempt('over_row_limit'), attempt('missing_input')], status: 'skipped' },
  { attempts: [], status: 'skipped' },
])('decides $status from the attempts', ({ attempts, status }) => {
  expect(decideRowStatus(attempts)).toBe(status);
});

const person = { name: 'Ada Lovelace', company: 'Analytical Engines', domain: 'example.com' };

test.each([
  { output: 'work_email', inputs: {}, missing: 'name' },
  { output: 'work_email', inputs: { ...person, name: 'Ada' }, missing: 'name' },
  { output: 'work_email', inputs: { name: person.name }, missing: 'company' },
  {
    output: 'job_title',
    inputs: { name: person.name, company: person.company },
    missing: 'domain',
  },
  { output: 'phone_number', inputs: person, missing: 'linkedin_url' },
  { output: 'company_domain', inputs: { company: ' - ' }, missing: 'company' },
  { output: 'company_domain', inputs: person, missing: 'company' },
  { output: 'whatsapp', inputs: {}, missing: 'domain' },
  { output: 'tools', inputs: person, missing: 'domain' },
] as const)('names $missing as missing for $output', ({ inputs, missing, output }) => {
  expect(findMissingInput(output, inputs)).toBe(missing);
});
