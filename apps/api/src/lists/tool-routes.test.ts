import { randomUUID } from 'node:crypto';
import {
  closeToolSearch,
  findListBuild,
  saveToolCompanyCount,
  savePeopleCount,
} from '@swift-wing/database';
import { createdSchema, searchPreviewSchema, toolChoicesSchema } from '@swift-wing/shared';
import type { Rule, RuleGroup } from '@swift-wing/shared';
import { afterEach, expect, test } from 'vitest';
import { openListApi } from '../../tests/open-list-api.ts';

const { database, openWorkspace, signals, temporal } = await openListApi({ longestWaitMs: 600 });

afterEach(() => {
  signals.length = 0;
  temporal.isReachable = true;
  temporal.onSignal = () => Promise.resolve();
});

function rule(id: string, values: string[], field: Rule['field'] = 'company_uses'): Rule {
  return { kind: 'rule', id, field, operator: 'any_of', values };
}

function rulesFor(match: RuleGroup['match'], ...rules: Rule[]): RuleGroup {
  return { kind: 'group', id: 'top', match, rules };
}

function answerTools(text: string, delayMs: number) {
  temporal.onSignal = () => {
    setTimeout(() => {
      const tools = [{ name: 'Clay', slug: 'clay', companyCount: 6012 }];
      void closeToolSearch(database, { text, attempt: 1, tools });
    }, delayMs);
    return Promise.resolve();
  };
}

const leaveOut = { leaveOutKnown: true, leaveOutDoNotContact: true };
const found = { status: 'done', tools: [{ name: 'Clay', companyCount: 6012 }] };

test('suggests tools, and asks about the same text once', async () => {
  const workspace = await openWorkspace();
  answerTools('clay', 100);

  expect(await workspace.read(toolChoicesSchema, 'GET', '/tools?text=%20CLAY')).toEqual(found);
  expect(await workspace.read(toolChoicesSchema, 'GET', '/tools?text=clay')).toEqual(found);
  expect(signals).toEqual(['tool-search-clay-1']);
});

test('answers that it is still looking, and can be asked again', async () => {
  const workspace = await openWorkspace();
  answerTools('cl', 900);
  const ask = () => workspace.read(toolChoicesSchema, 'GET', '/tools?text=cl');

  expect(await ask()).toEqual({ status: 'counting' });
  expect(await ask()).toEqual(found);
});

test('refuses an empty or a very long text, and says when nothing can look', async () => {
  const workspace = await openWorkspace();
  for (const text of ['', '%20', 'a'.repeat(61)]) {
    expect(await workspace.send('GET', `/tools?text=${text}`)).toMatchObject({ status: 400 });
  }
  temporal.isReachable = false;

  expect(await workspace.send('GET', '/tools?text=notion')).toEqual({
    status: 503,
    body: { error: 'We could not look up the tools. Try again.' },
  });
});

test('previews how many companies use the tool', async () => {
  const workspace = await openWorkspace();
  temporal.onSignal = async (workflowId) => {
    const searchId = workflowId.replace('people-search-', '');
    const counted = { matchCount: 115, companyCount: 115, isExact: true, people: [] };
    await savePeopleCount(database, { searchId, ...counted });
  };
  const rules = rulesFor('all', rule('tool', ['Clay']));

  expect(
    await workspace.read(searchPreviewSchema, 'POST', '/people-searches', { rules, ...leaveOut }),
  ).toMatchObject({ status: 'done', matchCount: 115, companyCount: 115 });
});

test('names the rule when the tool does not count for everyone', async () => {
  const workspace = await openWorkspace();
  const rules = rulesFor('any', rule('tool', ['Clay']), rule('title', ['CEO'], 'job_title'));

  expect(await workspace.send('POST', '/people-searches', { rules, ...leaveOut })).toMatchObject({
    status: 400,
    body: { code: 'rule_refused', ruleId: 'tool' },
  });
});

test('stops a workspace after twenty new questions about tools in a day', async () => {
  const workspace = await openWorkspace();
  const ask = (name: string) => ({ tools: [name], countryCodes: [], domains: [], employees: {} });
  for (let index = 0; index < 20; index += 1) {
    await saveToolCompanyCount(database, ask(`Tool ${String(index)}`), {
      ...{ workspaceId: workspace.workspaceId, total: 1 },
      ...{ domains: [], costMicros: 27_000 },
    });
  }
  const send = (name: string) =>
    workspace.send('POST', '/people-searches', {
      ...leaveOut,
      rules: rulesFor('all', rule('tool', [name])),
    });

  expect(await send('Tool 20')).toEqual({
    status: 429,
    body: {
      error: 'This workspace asked about many different tools today. Try again tomorrow.',
      code: 'too_many_tools',
    },
  });
  expect(await send('Tool 3')).toMatchObject({ status: 200 });
});

test('needs a number of companies for a tool, and ignores it without one', async () => {
  const workspace = await openWorkspace();
  const describe = (changes: object) => ({
    ...{ source: 'people_search', requestId: randomUUID(), name: 'Clay users', peopleCount: 200 },
    rules: rulesFor('all', rule('tool', ['Clay'])),
    ...leaveOut,
    ...changes,
  });

  expect(await workspace.send('POST', '/lists', describe({}))).toMatchObject({
    status: 400,
    body: { error: 'Enter how many companies to look in.' },
  });
  for (const companyLimit of [0, 1001]) {
    expect(await workspace.send('POST', '/lists', describe({ companyLimit }))).toMatchObject({
      status: 400,
    });
  }
  const { id } = await workspace.read(
    createdSchema,
    'POST',
    '/lists',
    describe({ companyLimit: 20 }),
  );
  const { workspaceId } = workspace;
  expect(await findListBuild(database, { workspaceId, sheetId: id })).toMatchObject({
    requestedCount: 200,
  });
  const titles = rulesFor('all', rule('title', ['CEO'], 'job_title'));
  expect(
    await workspace.send('POST', '/lists', describe({ companyLimit: 20, rules: titles })),
  ).toMatchObject({ status: 201 });
});
