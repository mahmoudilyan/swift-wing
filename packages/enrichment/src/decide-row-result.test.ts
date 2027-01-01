import { expect, test } from 'vitest';
import { decideRowStatus, findInputToPrepare, findMissingInput } from './decide-row-result.ts';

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
  { output: 'industry', inputs: {}, missing: 'domain' },
  { output: 'meta_ads', inputs: person, missing: 'domain' },
  { output: 'instagram_followers', inputs: {}, missing: 'domain' },
  { output: 'instagram_followers', inputs: person, missing: 'instagram' },
  { output: 'tiktok_followers', inputs: person, missing: 'tiktok' },
  { output: 'google_rating', inputs: person, missing: 'country' },
] as const)('names $missing as missing for $output', ({ inputs, missing, output }) => {
  expect(findMissingInput(output, inputs)).toBe(missing);
});

const { company, domain } = person;

test.each([
  { output: 'work_email', inputs: { company }, needed: 'domain' },
  { output: 'work_email', inputs: person, needed: null },
  { output: 'job_title', inputs: {}, needed: null },
  { output: 'company_domain', inputs: { company }, needed: null },
  { output: 'whatsapp', inputs: { company }, needed: null },
  { output: 'google_rating', inputs: { company }, needed: null },
  { output: 'instagram_followers', inputs: { domain }, needed: 'instagram' },
  { output: 'instagram_followers', inputs: { domain, instagram: '@noor' }, needed: null },
  { output: 'tiktok_followers', inputs: { domain, instagram: '@noor' }, needed: 'tiktok' },
  { output: 'tiktok_followers', inputs: {}, needed: null },
] as const)('prepares $needed for $output', ({ inputs, needed, output }) => {
  expect(findInputToPrepare(output, inputs)).toBe(needed);
});
