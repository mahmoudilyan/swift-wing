import { expect, test } from 'vitest';
import { openTestClient } from './open-test-client.ts';

const endpointId = 'crawl4ai.companies.enrich';
const request = { endpointId, inputs: { domain: 'noor.example' }, maximumMicros: 740 } as const;

function answerWith(data: Readonly<Record<string, unknown>>) {
  const opened = openTestClient();
  const answer = {
    kind: 'provider',
    status: 200,
    costMicros: 740,
    body: { data: { domain: 'noor.example', ...data } },
  } as const;
  opened.treg.script(endpointId, [answer, answer]);
  return opened;
}

test('gives the asked fact and keeps the other one', async () => {
  const { lookUp } = answerWith({ industry: 'retail', people_count: 12 });
  const facts = { industry: 'retail', company_size: '12' };

  expect(await lookUp({ ...request, output: 'industry' })).toMatchObject({
    kind: 'found',
    value: { value: 'retail', verification: null, facts },
    charge: { micros: 740 },
  });
  expect(await lookUp({ ...request, output: 'company_size', lookupId: 'two' })).toMatchObject({
    kind: 'found',
    value: { value: '12', facts },
  });
});

test('keeps the paid facts when the asked one is unknown', async () => {
  const { lookUp } = answerWith({ industry: null, people_count: 12 });

  expect(await lookUp({ ...request, output: 'industry' })).toMatchObject({
    kind: 'not_found',
    facts: { company_size: '12' },
    charge: { micros: 740 },
  });
});

test('a company nobody knows is free and has no facts', async () => {
  const { lookUp, treg } = openTestClient();
  treg.script(endpointId, [{ kind: 'provider', status: 404, costMicros: 0, body: {} }]);

  const outcome = await lookUp({ ...request, output: 'industry' });

  expect(outcome).toMatchObject({ kind: 'not_found', charge: { micros: 0, source: 'treg' } });
  expect(outcome).not.toHaveProperty('facts');
});
