import { randomUUID } from 'node:crypto';
import {
  createSite,
  createTrackedSignal,
  readSignalFeed,
  recordVisitHits,
  storeVisit,
} from '@swift-wing/database';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { make } from '../../tests/automation-steps.ts';
import { openAutomations } from '../../tests/open-automations.ts';

const automations = await openAutomations();
const { database, fake, receiver } = automations;
const bodySchema = z.object({ lead: z.unknown(), signal: z.unknown() });

it('tells Slack and a webhook what happened, once', async () => {
  const workspaceId = await automations.createWorkspace();
  await automations.connect(workspaceId, 'slack');
  const sheetId = await automations.createList(workspaceId);
  const owner = { workspaceId, userId: 'user_1' };
  const site = await createSite(database, {
    ...{ ...owner, domain: 'acme.example', consent: 'always' },
  });
  const siteId = site.status === 'created' ? site.siteId : '';
  const signalId = randomUUID();
  await createTrackedSignal(database, {
    ...{ ...owner, findProblems: () => [] },
    signal: {
      ...{ requestId: signalId, name: 'Contact form', sheetId, actions: [] },
      ...{
        restDays: 7,
        mostPerDay: 50,
        monthlyLimitMicros: null,
        leaveOutSheetIds: [],
        leaveOutCustomers: false,
      },
      settings: { kind: 'form_sent', siteId, pathContains: '' },
    },
  });
  const automation = await automations.createAutomation(workspaceId, {
    ...{ schema: 1, timeZone: 'UTC' },
    start: { type: 'signal_happens', sheetId: null, signalId: null },
    steps: [make.webhook(receiver.url), make.slack('lead', '{{company}}')],
  });
  const at = new Date();
  await storeVisit(database, {
    ...{ workspaceId, siteId, visitorId: randomUUID(), at },
    events: [
      {
        ...{ id: randomUUID(), kind: 'form', path: '/contact' },
        ...{ email: 'sara@noor.example', name: 'Sara Ali', company: 'Noor & Sons' },
      },
    ],
  });
  await recordVisitHits(database, { at: new Date(at.getTime() + 10 * 60_000), limit: 20 });
  fake.messages.length = 0;

  await automations.withWorker(async () => {
    await Promise.all([automations.dispatchOnce(), automations.dispatchOnce()]);
    await automations.finishAll(automation);
  });

  expect(receiver.calls).toHaveLength(1);
  expect(bodySchema.parse(JSON.parse(receiver.calls[0]?.body ?? ''))).toMatchObject({
    lead: { fields: { company: 'Noor & Sons', work_email: 'sara@noor.example' } },
    signal: {
      ...{ id: signalId, name: 'Contact form', kind: 'form_sent' },
      details: { path: '/contact' },
      description: 'Sent a form on /contact',
      happened_at: at.toISOString(),
    },
  });
  expect(fake.messages).toMatchObject([{ text: 'Noor &amp; Sons\nSent a form on /contact' }]);
  const { hits } = await readSignalFeed(database, {
    ...{ ...owner, search: '', filters: [], limit: 50, offset: 0, at },
  });
  expect(hits.map(({ outcome }) => outcome)).toEqual([
    { state: 'done', results: ['webhook_called', 'posted_to_slack'] },
  ]);
});
