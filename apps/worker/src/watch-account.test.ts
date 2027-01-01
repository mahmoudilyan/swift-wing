import { createFakeTreg } from '@swift-wing/enrichment/fake-treg';
import type { FakeTreg } from '@swift-wing/enrichment/fake-treg';
import { companySearchId, createTregClient } from '@swift-wing/enrichment/treg';
import { expect, test, vi } from 'vitest';
import { watchAccount } from './watch-account.ts';
import type { ReportProblem } from './watch-account.ts';

const endpointId = 'crawl4ai.people.email.find';

function open({ handle }: FakeTreg, reportProblem: ReportProblem) {
  const client = createTregClient({
    url: 'https://treg.example',
    token: 'sample',
    fetch: handle,
    now: () => new Date(),
    log: () => undefined,
  });
  const watched = watchAccount(client, reportProblem);
  let count = 0;
  return () => {
    count += 1;
    return watched.lookUp({
      endpointId,
      output: 'work_email',
      inputs: { name: 'Ada Example', domain: 'acme.example' },
      workspaceId: 'workspace',
      lookupId: `lookup-${String(count)}`,
      maximumMicros: 990,
    });
  };
}

const refuse = (code: string) => ({ kind: 'refusal', status: 402, code }) as const;

test('reports a problem once, and clears it with the first answer', async () => {
  const treg = createFakeTreg();
  const report = vi.fn<ReportProblem>().mockResolvedValue(true);
  const lookUp = open(treg, report);
  treg.script(endpointId, [refuse('insufficient_balance'), refuse('insufficient_balance')]);

  expect(await lookUp()).toMatchObject({ kind: 'account_problem', reason: 'balance_empty' });
  await lookUp();
  expect(report.mock.calls).toEqual([['balance_empty']]);

  await lookUp();
  await lookUp();
  expect(report.mock.calls).toEqual([['balance_empty'], [null]]);
});

test('says nothing about the limit of one workspace or a busy provider', async () => {
  const treg = createFakeTreg();
  const report = vi.fn<ReportProblem>().mockResolvedValue(true);
  const lookUp = open(treg, report);
  treg.script(endpointId, [refuse('tag_blocked'), { ...refuse('share_busy'), status: 429 }]);

  await lookUp();
  await lookUp();

  expect(report).not.toHaveBeenCalled();
});

test('reports again what could not be saved', async () => {
  const treg = createFakeTreg();
  const report = vi.fn<ReportProblem>().mockResolvedValueOnce(false).mockResolvedValue(true);
  const lookUp = open(treg, report);

  await lookUp();
  await lookUp();
  await lookUp();

  expect(report.mock.calls).toEqual([[null], [null]]);
});

test('watches the search for companies too', async () => {
  const treg = createFakeTreg();
  const report = vi.fn<ReportProblem>().mockResolvedValue(true);
  treg.script(companySearchId, [refuse('insufficient_balance')]);
  const client = createTregClient({
    url: 'https://treg.example',
    token: 'sample',
    fetch: treg.handle,
    now: () => new Date(),
    log: () => undefined,
  });

  await watchAccount(client, report).searchCompanies({
    workspaceId: 'workspace',
    filters: { terms: ['media.zid.store'], mode: 'entry', conditions: [] },
    cursor: null,
    seenBefore: 0,
    limit: 10,
    purpose: 'preview',
    idempotencyKey: 'preview',
  });

  expect(report.mock.calls).toEqual([['balance_empty']]);
});
