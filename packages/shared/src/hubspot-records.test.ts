import { expect, test } from 'vitest';
import { asksHubspot, chooseHubspotKeys, findHubspotObstacle } from './hubspot-records.ts';
import type { IfElseStep, WorkflowRule } from './workflow-definition.ts';

test.each([
  [{ work_email: ' Ada@Engines.example ' }, 'ada@engines.example', null],
  [
    { work_email: 'ada@engines.example', company_domain: 'pumps.example' },
    'ada@engines.example',
    null,
  ],
  [{ work_email: ' ', company_domain: 'https://www.Pumps.example/about' }, null, 'pumps.example'],
  [{ work_email: 'n/a', company_domain: 'pumps.example' }, null, 'pumps.example'],
  [{ company_domain: 'gmail.com' }, null, null],
  [{ company_domain: 'not a website' }, null, null],
  [{}, null, null],
])('looks for %j', (fields, email, domain) => {
  expect(chooseHubspotKeys({ fields })).toEqual({ email, domain });
});

test('says what keeps us from reading HubSpot', () => {
  const find = (state: Parameters<typeof findHubspotObstacle>[0]['state'], readsCompanies = true) =>
    findHubspotObstacle({ state, readsCompanies });
  expect(find('connected')).toBeNull();
  expect(find('connected', false)).toBe('needs_sign_in');
  expect(find('signed_out', false)).toBe('signed_out');
  expect(find('not_connected', false)).toBe('not_connected');
  expect(find('not_set_up', false)).toBe('not_set_up');
});

test('knows which steps ask HubSpot', () => {
  const step = (field: WorkflowRule['field']): IfElseStep => ({
    ...{ id: 'step', type: 'if_else', join: 'or', yes: [], no: [] },
    rules: [{ id: 'rule', field, operator: 'is', value: { kind: 'state', state: 'known' } }],
  });
  expect(asksHubspot(step({ kind: 'hubspot' }))).toBe(true);
  expect(asksHubspot(step({ kind: 'field', field: 'name' }))).toBe(false);
  expect(asksHubspot({ id: 'hook', type: 'call_webhook', url: '' })).toBe(false);
});
