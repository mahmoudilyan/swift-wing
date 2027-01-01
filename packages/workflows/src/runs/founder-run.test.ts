import { addToDoNotContact, countDoNotContact, findLead } from '@swift-wing/database';
import { createFakeTreg } from '@swift-wing/enrichment/fake-treg';
import { createTregClient, tokenFingerprint } from '@swift-wing/enrichment/treg';
import { leadKeys } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { openRunFixture } from '../../tests/run-fixture.ts';

const { createList, database, runToRest, withWorker } = await openRunFixture();
const freeSearch = 'quickenrich.people.search';
const mailboxSource = 'forager.people.email.find.personal';
const profile = 'https://www.linkedin.com/in/ada-example';

function openSource() {
  const fake = createFakeTreg();
  const treg = createTregClient({
    url: 'https://treg.example',
    token: 'sample',
    fetch: fake.handle,
    now: () => new Date(),
    log: () => undefined,
  });
  return {
    fake,
    source: { mode: 'sample', treg, tokenFingerprint: tokenFingerprint('sample') },
  } as const;
}

const answer = (costMicros: number, body: unknown) =>
  ({ kind: 'provider', status: 200, costMicros, body }) as const;

const quickPerson = (title: string) => ({
  ...{ first_name: 'Ada', last_name: 'Example', title },
  ...{ employee_linkedin: profile, company_url: 'noor.example' },
});

test('names the founder and fills the profile from the same answer', async () => {
  const { fake, source } = openSource();
  fake.script(freeSearch, [answer(0, { data: [quickPerson('Founder & CEO')] })]);
  const list = await createList({ leads: [['Noor', 'noor.example']], output: 'founder_name' });
  const link = await list.addColumn('founder_linkedin');

  await withWorker({ source }, async () => {
    await runToRest(await list.startRun());
    await runToRest(await link.startRun());
  });

  expect(await list.readLeads()).toMatchObject([{ status: 'found', value: 'Ada Example' }]);
  expect(await link.readLeads()).toMatchObject([{ status: 'found', value: profile }]);
  expect(fake.calls.map(({ endpointId }) => endpointId)).toEqual([freeSearch]);
  const [lead] = await list.readLeads();
  const { sheetId, workspaceId } = list;
  const detail = await findLead(database, { workspaceId, sheetId, rowId: lead?.id ?? '' });
  expect(detail?.lookups.map(({ source: name }) => name)).toEqual(['QuickEnrich', 'QuickEnrich']);
});

test('passes over a manager and asks the next source', async () => {
  const { fake, source } = openSource();
  const owner = { name: 'Ada Example', title: 'Owner', linkedin_url: profile };
  fake.script(freeSearch, [answer(0, { data: [quickPerson('Store Manager')] })]);
  fake.script('crawl4ai.people.search', [
    answer(950, { data: [{ ...owner, company: { domain: 'noor.example' } }] }),
  ]);
  const list = await createList({ leads: [['Noor', 'noor.example']], output: 'founder_name' });

  const { run } = await withWorker({ source }, async () => runToRest(await list.startRun()));

  expect(run).toMatchObject({ status: 'finished', spentMicros: 950 });
  expect(await list.readLeads()).toMatchObject([{ status: 'found', value: 'Ada Example' }]);
});

test('finds a personal email, and never takes a work address for one', async () => {
  const { fake, source } = openSource();
  const mailbox = (email: string) => ({ email, validation_status: 'valid' });
  fake.script(mailboxSource, [
    answer(66_650, [mailbox('ada@noor.example'), mailbox('sample_ada@gmail.com')]),
  ]);
  const list = await createList({
    leads: [
      ['Ada Example', profile],
      ['Lina Example', ''],
    ],
    output: 'personal_email',
  });

  const { run } = await withWorker({ source }, async () => runToRest(await list.startRun()));

  expect(run).toMatchObject({ status: 'finished', spentMicros: 66_650 });
  expect(await list.readLeads()).toMatchObject([
    { status: 'found', value: 'sample_ada@gmail.com' },
    { status: 'missing_input', reason: 'linkedin_url' },
  ]);
});

test('does not look up a personal email of someone on Do not contact', async () => {
  const { fake, source } = openSource();
  const list = await createList({ leads: [['Ada', profile]], output: 'personal_email' });
  const { sheetId, workspaceId } = list;
  await addToDoNotContact(database, {
    workspaceId,
    leadKeys: leadKeys({ linkedin_url: profile }),
  });

  const { run } = await withWorker({ source }, async () => runToRest(await list.startRun()));

  expect(run).toMatchObject({ status: 'finished', spentMicros: 0 });
  const [lead] = await list.readLeads();
  expect(lead).toMatchObject({ status: 'no_match' });
  expect(await findLead(database, { workspaceId, sheetId, rowId: lead?.id ?? '' })).toMatchObject({
    lookups: [{ note: 'do_not_contact', costMicros: 0 }],
  });
  expect(fake.calls).toEqual([]);
  expect(await countDoNotContact(database, workspaceId)).toBe(1);
});

test('reads visits and the tools in job posts', async () => {
  const { fake, source } = openSource();
  fake.script('forager.companies.tech_stack', [
    answer(13_330, { domain: 'noor.example', similarweb_traffic: 18_240 }),
  ]);
  const technology = { name: 'Zapier', parent_category: 'Software and tools' };
  fake.script('jobspipe.companies.technologies', [
    answer(5880, { company: { domain: 'noor.example' }, data: [{ technology, jobs: 3 }] }),
  ]);
  const list = await createList({ leads: [['Noor', 'noor.example']], output: 'monthly_visits' });
  const tools = await list.addColumn('team_tools');

  const spent = await withWorker({ source }, async () => [
    (await runToRest(await list.startRun())).run.spentMicros,
    (await runToRest(await tools.startRun())).run.spentMicros,
  ]);

  expect(spent).toEqual([13_330, 5880]);
  expect(await list.readLeads()).toMatchObject([{ status: 'found', value: '18240' }]);
  expect(await tools.readLeads()).toMatchObject([{ status: 'found', value: 'Zapier' }]);
});

test('never asks a source that costs more than the limit for one lead', async () => {
  const { fake, source } = openSource();
  const list = await createList({
    leadLimitMicros: 25_000,
    leads: [['Ada', profile]],
    output: 'personal_email',
  });

  const { run } = await withWorker({ source }, async () => runToRest(await list.startRun()));

  expect(run).toMatchObject({ status: 'finished', spentMicros: 0 });
  expect(await list.readLeads()).toMatchObject([{ status: 'capped' }]);
  expect(fake.calls).toEqual([]);
});
