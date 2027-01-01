import { randomUUID } from 'node:crypto';
import { finishPeopleSearch, indexLeadChanges, savePeopleCount } from '@swift-wing/database';
import { createdSchema, leadPreviewSchema, searchPreviewSchema } from '@swift-wing/shared';
import { afterEach, expect, test } from 'vitest';
import { createImportForm, openListApi, titleRules } from '../../tests/open-list-api.ts';

const { database, signals, temporal, openWorkspace } = await openListApi({ longestWaitMs: 600 });

afterEach(() => {
  signals.length = 0;
  temporal.isReachable = true;
  temporal.onSignal = () => Promise.resolve();
});

const people = Array.from({ length: 20 }, (_, index) => ({
  name: `Person ${String(index)}`,
  jobTitle: 'CEO',
  company: `Company ${String(index)}`,
  linkedinUrl: `https://www.linkedin.com/in/person-${String(index)}`,
  industry: '',
  companySize: '',
}));

function describeSearch(...titles: string[]) {
  return { rules: titleRules(...titles), leaveOutKnown: true, leaveOutDoNotContact: true };
}

function answerWith(matchCount: number, delayMs = 0) {
  temporal.onSignal = (workflowId) => {
    const searchId = workflowId.replace('people-search-', '');
    const found = { searchId, matchCount, isExact: true };
    setTimeout(() => {
      void savePeopleCount(database, { ...found, people: matchCount === 0 ? [] : people }).then(
        () =>
          matchCount === 0
            ? finishPeopleSearch(database, { searchId, advice: { kind: 'only_rule' } })
            : undefined,
      );
    }, delayMs);
    return Promise.resolve();
  };
}

test('waits for the count, and answers the same question from memory', async () => {
  const workspace = await openWorkspace();
  answerWith(1864, 100);

  const send = (...titles: string[]) =>
    workspace.read(searchPreviewSchema, 'POST', '/people-searches', describeSearch(...titles));
  const first = await send('CEO', 'Chef');
  const second = await send('chef', 'ceo');

  expect(first).toMatchObject({ status: 'done', matchCount: 1864, isExact: true, advice: null });
  expect(first.status === 'done' && first.people).toHaveLength(14);
  expect(second).toEqual(first);
  expect(signals).toEqual([`people-search-${first.id}`]);
});

test('answers that it is still counting, and can be asked again', async () => {
  const workspace = await openWorkspace();
  answerWith(0, 900);

  const preview = await workspace.read(
    searchPreviewSchema,
    'POST',
    '/people-searches',
    describeSearch('CEO'),
  );
  expect(preview).toEqual({ status: 'counting', id: preview.id });
  const path = `/people-searches/${preview.id}?leaveOutKnown=true&leaveOutDoNotContact=false`;

  expect(await workspace.read(searchPreviewSchema, 'GET', path)).toEqual({
    status: 'done',
    id: preview.id,
    matchCount: 0,
    companyCount: null,
    isExact: true,
    people: [],
    advice: { kind: 'only_rule' },
  });
  expect(await (await openWorkspace()).send('GET', path)).toMatchObject({ status: 404 });
  expect(await workspace.send('GET', '/people-searches/one')).toMatchObject({ status: 404 });
});

test('says so when nothing can count, and starts again on the next try', async () => {
  const workspace = await openWorkspace();
  temporal.isReachable = false;
  const send = () => workspace.send('POST', '/people-searches', describeSearch('CEO'));

  expect(await send()).toEqual({
    status: 503,
    body: { error: 'We could not count the people. Try again.' },
  });
  temporal.isReachable = true;
  answerWith(5);

  expect(await send()).toMatchObject({ status: 200, body: { status: 'done', matchCount: 5 } });
});

test('allows thirty new searches a minute', async () => {
  const workspace = await openWorkspace();
  answerWith(5);
  const answers: Awaited<ReturnType<typeof workspace.send>>[] = [];
  for (let index = 0; index < 31; index += 1) {
    const search = describeSearch(`Title ${String(index)}`);
    answers.push(await workspace.send('POST', '/people-searches', search));
  }

  expect(answers.filter(({ status }) => status === 200)).toHaveLength(30);
  expect(answers.at(-1)).toMatchObject({ status: 429, body: { code: 'too_many_searches' } });
});

test('previews the leads that match, at once', async () => {
  const workspace = await openWorkspace();
  const form = createImportForm('Name,Company,Title\nAda,Acme,CEO\nBob,Beta,Chef', {
    requestId: randomUUID(),
    name: 'Leads',
    columns: (['name', 'company', 'job_title'] as const).map((field, index) => ({
      index,
      target: { kind: 'field', field },
    })),
  });
  await workspace.read(createdSchema, 'POST', '/imports', form);
  await indexLeadChanges(database);
  const preview = (rules: object) => workspace.send('POST', '/leads/preview', { rules });

  const { body } = await preview(titleRules('CEO'));

  expect(leadPreviewSchema.parse(body)).toMatchObject({
    totalCount: 2,
    matchCount: 1,
    people: [{ name: 'Ada', jobTitle: 'CEO', company: 'Acme' }],
  });
  expect(await preview(titleRules())).toMatchObject({ status: 400 });
});
