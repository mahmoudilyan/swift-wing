import { randomUUID } from 'node:crypto';
import { expect, test } from 'vitest';
import { findWorkflowProblems } from './find-workflow-problems.ts';
import type { WorkflowContext } from './workflow-context.ts';
import { workflowDefinitionSchema } from './workflow-definition.ts';
import { describeFailure, workflowFailureCodes } from './workflow-failures.ts';
import { createStarter } from './workflow-starters.ts';
import type { workflowStarterSlugs } from './workflow-starters.ts';

const context: WorkflowContext = {
  now: new Date('2026-12-27T00:00:00Z'),
  isSample: false,
  lists: [],
  audiences: [],
  accounts: {
    hubspot: { state: 'connected', readsCompanies: true },
    slack: { state: 'connected' },
  },
  webhooks: { setUp: true, allowsPrivate: false },
};

test.each([
  ['enrich-every-new-lead', ['Choose a list']],
  ['hand-verified-leads-to-sales', []],
  ['keep-an-ad-audience-up-to-date', ['Choose a list', 'Choose an audience']],
  ['reach-companies-that-view-your-pricing', ['Choose a channel']],
  ['win-stores-that-start-using-a-tool', ['Choose a channel']],
] as const)('%s opens with only its choices missing', (slug, messages) => {
  const { definition } = createStarter(slug, { timeZone: 'Asia/Tokyo', makeId: randomUUID });

  expect(workflowDefinitionSchema.parse(definition)).toEqual(definition);
  expect(findWorkflowProblems(definition, context).map(({ message }) => message)).toEqual(messages);
});

test('a starter about signals begins with the first signal of its kind', () => {
  const signals = [
    { id: 'form', kind: 'form_sent' },
    { id: 'page', kind: 'page_viewed' },
    { id: 'tool', kind: 'technology_changed' },
  ] as const;
  const readStart = (slug: (typeof workflowStarterSlugs)[number], given = signals.slice(0)) =>
    createStarter(slug, { timeZone: 'UTC', makeId: randomUUID, signals: given }).definition.start;

  expect(readStart('reach-companies-that-view-your-pricing')).toMatchObject({ signalId: 'page' });
  expect(readStart('win-stores-that-start-using-a-tool')).toMatchObject({ signalId: 'tool' });
  expect(readStart('win-stores-that-start-using-a-tool', [])).toMatchObject({ signalId: null });
  expect(readStart('enrich-every-new-lead')).not.toHaveProperty('signalId');
});

test('has words for every failure', () => {
  const step = {
    id: randomUUID(),
    type: 'call_webhook',
    url: 'https://a.example.com/x?key=1',
  } as const;

  for (const code of workflowFailureCodes) {
    const words = describeFailure({ code, detail: { label: 'Industry' }, step });
    expect(`${words.short} ${words.heading} ${words.text}`).not.toMatch(/undefined|key=1/);
  }
  expect(
    describeFailure({ code: 'missing_property', detail: { label: 'Industry' }, step }),
  ).toMatchObject({
    short: 'HubSpot needs an Industry',
  });
  expect(
    describeFailure({ code: 'address_refused', detail: { httpStatus: 410 }, step }),
  ).toMatchObject({
    heading: 'a.example.com refused these leads',
    text: 'It answered with status 410.',
  });
});
