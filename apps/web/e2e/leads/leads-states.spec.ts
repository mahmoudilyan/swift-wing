import type { Page } from '@playwright/test';
import { toMicros } from '@swift-wing/shared';
import { chooseFile } from '../import-leads.ts';
import { changeAnswers, readRequests } from './example-api.ts';
import type { Answers } from './example-api.ts';
import { exampleLeads, idOf } from './example-leads.ts';
import {
  answerList,
  answerShell,
  emailColumn,
  emailColumnId,
  enrichmentOptions,
  estimate,
  importCheck,
  importResult,
  listAddress,
  makeBar,
  makeColumn,
  makeHead,
  makeRecord,
  makeRun,
  makeWorkspace,
  queuedLeads,
  ruthDetail,
  ruthId,
  textColumns,
  usage,
  usedUp,
} from './example-lists.ts';
import { expect, expectAccessible, findBar, findRow, phone, test, wide } from './open-leads.ts';

function describeBuild(requestedCount: number) {
  return {
    status: 'running',
    requestedCount,
    addedCount: 0,
    finishedAt: null,
    companies: null,
  } as const;
}

function isOnTop(element: Element) {
  const { left, top, height, width } = element.getBoundingClientRect();
  return element.contains(document.elementFromPoint(left + width - 2, top + height / 2));
}

async function expectAccessibleEverywhere(page: Page) {
  for (const size of [wide, { width: 768, height: 900 }, phone]) {
    await page.setViewportSize(size);
    await expectAccessible(page);
  }
  await page.setViewportSize(wide);
}

const notRun = { state: 'not_run', done: 0, total: 0, found: 0 } as const;
const cellId = `${emailColumnId}/retry`;

for (const { name, answers, title, buttons } of [
  { name: 'running', answers: answerList(makeHead()), title: 'Running', buttons: ['Pause run'] },
  {
    name: 'stopped by someone',
    answers: answerList(makeHead({ runBar: makeBar({ status: 'stopped' }) }), queuedLeads),
    title: 'Paused',
    buttons: ['Resume run'],
  },
  {
    name: 'paused at its limit',
    answers: answerList(
      makeHead({ runBar: makeBar({ status: 'paused', pauseReason: 'spending_limit' }) }),
      queuedLeads,
    ),
    title: 'Paused at your 20 credit limit',
    buttons: ['End run', 'Raise limit'],
  },
  {
    name: 'paused for a problem on our side',
    answers: answerList(
      makeHead({ runBar: makeBar({ status: 'paused', pauseReason: 'provider_unavailable' }) }),
      queuedLeads,
    ),
    title: 'Paused, a problem on our side',
    buttons: ['End run'],
  },
  {
    name: 'finished',
    answers: answerList(makeHead({ runBar: makeBar({ status: 'finished' }) })),
    title: 'Finished',
    buttons: ['Retry 3 failed'],
  },
  {
    name: 'ended',
    answers: answerList(makeHead({ runBar: makeBar({ status: 'ended' }) })),
    title: 'Ended',
    buttons: [],
  },
]) {
  test(`shows a run that is ${name}`, async ({ page, open }) => {
    await open(answers, listAddress);
    const bar = findBar(page);
    await expect(bar.getByRole('status')).toHaveText(title);
    await expect(bar.getByRole('button')).toHaveText(buttons);
    await expect(bar).toContainText('23 found');
    await expect(bar).toContainText('18.4 credits used');
    await expectAccessibleEverywhere(page);
  });
}

test('a run without credits leads to more of them', async ({ page, open }) => {
  const runBar = makeBar({ status: 'paused', pauseReason: 'workspace_allowance' });
  const { credits } = makeWorkspace();
  const workspace = makeWorkspace({ credits: { ...credits, left: 0, used: 10_000 } });
  await open(
    { ...answerList(makeHead({ runBar, usage: usedUp }), queuedLeads), ...answerShell(workspace) },
    listAddress,
  );
  await expect(findBar(page).getByRole('status')).toHaveText('Paused, no credits left this month');
  await expect(findBar(page).getByRole('link', { name: 'Get more credits' })).toHaveAttribute(
    'href',
    '/settings/plan/buy',
  );
  await expectAccessibleEverywhere(page);
});

test('pauses a run, and shows the new state without a reload', async ({ page, open }) => {
  await open(answerList(makeHead()), listAddress);
  const place = `POST /runs/${idOf(3, 1)}/pause`;
  const [first, second] = [idOf(3, 1), idOf(3, 2)];
  const { [`GET ${listAddress}/live`]: live } = answerList(
    makeHead({ runBar: makeBar({ status: 'stopping' }) }),
  );
  await changeAnswers({
    [`POST /runs/${first}/pause`]: { body: makeRecord({ id: first, status: 'stopping' }) },
    [`POST /runs/${second}/pause`]: { body: makeRecord({ id: second, status: 'stopping' }) },
    [`GET ${listAddress}/live`]: { body: live?.body },
  });
  await findBar(page).getByRole('button', { name: 'Pause run' }).click();
  await expect(findBar(page).getByRole('status')).toHaveText('Pausing');
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await readRequests(place)).toHaveLength(1);
});

test('says when it cannot refresh, and catches up later', async ({ page, open }) => {
  test.slow();
  const answers = answerList(makeHead());
  await open(answers, listAddress);
  await changeAnswers({ [`GET ${listAddress}/live`]: { status: 503, body: { error: 'Down.' } } });
  await expect(findBar(page)).toContainText('Not up to date. Trying again.', { timeout: 20_000 });

  await changeAnswers(answers);
  await expect(findBar(page)).not.toContainText('Not up to date', { timeout: 20_000 });
});

test('asks for a new limit when a run reached the last one', async ({ page, open }) => {
  const runBar = makeBar({ status: 'paused', pauseReason: 'spending_limit' });
  await open(
    {
      ...answerList(makeHead({ runBar }), queuedLeads),
      [`POST ${listAddress}/columns/${emailColumnId}/estimate`]: { body: estimate },
    },
    listAddress,
  );
  await findBar(page).getByRole('button', { name: 'Raise limit' }).click();
  const dialog = page.getByRole('dialog', { name: 'Raise the limit' });
  await expect(dialog.getByRole('textbox', { name: 'Work email' })).toHaveValue('70');
  await expect(dialog).toContainText('Left this month4,347 of 10,000');
  await expectAccessible(page);
  await dialog.getByRole('textbox', { name: 'Work email' }).fill('20');
  await dialog.getByRole('button', { name: 'Raise and resume' }).click();
  await expect(dialog).toContainText('Enter more than 20 credits.');
  await expect(dialog.getByRole('textbox', { name: 'Work email' })).toBeFocused();
});

test('opens the start panel for leads that failed in an earlier run', async ({ page, open }) => {
  const runBar = {
    runs: [makeRun({ status: 'finished', failed: 0 })],
    leadCount: 15,
    doneCount: 15,
  };
  await open(
    {
      ...answerList(makeHead({ runBar, columns: [...textColumns, emailColumn] })),
      [`POST ${listAddress}/columns/${emailColumnId}/estimate`]: { body: estimate },
    },
    listAddress,
  );
  await page.getByRole('columnheader', { name: 'Work email' }).getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Retry 1 failed' }).click();

  const panel = page.getByRole('complementary', { name: 'Run Work email' });
  await expect(panel.getByRole('combobox', { name: 'Leads' })).toHaveValue('1 failed lead');
  expect(await readRequests(`POST /runs/${idOf(3, 1)}/retry`)).toEqual([]);
});

test('warns before a lookup that may be charged twice', async ({ page, open }) => {
  const place = `POST ${listAddress}/rows/${idOf(1, 8)}/cells/${cellId}`;
  await open(
    {
      ...answerList(makeHead({ runBar: makeBar({ status: 'finished' }) })),
      [place]: { status: 409, body: { error: 'Ask first.', code: 'may_charge_again', count: 1 } },
    },
    listAddress,
  );
  await findRow(page, 'Dominic Farrell')
    .getByRole('button', { name: 'Retry Work email for Dominic Farrell' })
    .click();
  const dialog = page.getByRole('dialog', { name: 'This may already have been charged' });
  await expect(dialog).toBeVisible();
  await changeAnswers({ [place]: { body: { runId: idOf(3, 1) } } });
  await dialog.getByRole('button', { name: 'Try again' }).click();
  await expect(dialog).toHaveCount(0);
  expect((await readRequests(place)).map(({ body }) => body)).toEqual([
    { acceptRepeatCharge: false },
    { acceptRepeatCharge: true },
  ]);
});

test('an empty list says how to fill it and turns off what needs a lead', async ({
  page,
  open,
}) => {
  const columns = [...textColumns, { ...emailColumn, failedCount: 0, progress: notRun }];
  await open(answerList(makeHead({ columns, leadCount: 0, runBar: null }), []), listAddress);
  await expect(page.getByRole('heading', { name: 'This list is empty' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Find people' })).toHaveAttribute(
    'href',
    `/lists/new?into=${idOf(4, 1)}`,
  );
  await expect(page.getByRole('button', { name: 'Run enrichment' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Filter' })).toBeDisabled();
  await expect(page.getByRole('searchbox', { name: 'Search leads' })).toBeDisabled();
  await expect(findBar(page)).toHaveCount(0);
  await expectAccessibleEverywhere(page);
});

test('a view without a match can be cleared', async ({ page, open }) => {
  await open(
    {
      ...answerList(makeHead()),
      [`GET ${listAddress}/rows`]: { body: { leads: [], matchCount: 0 } },
    },
    `${listAddress}?q=nobody`,
  );
  await expect(page.getByRole('heading', { name: 'No leads match' })).toBeVisible();
  await expect(page.getByText('0 of 120 leads').first()).toBeVisible();
  await expectAccessibleEverywhere(page);
  await changeAnswers(answerList(makeHead()));
  await page.getByRole('button', { name: 'Clear search and filters' }).click();
  await expect(findRow(page, 'Judith Whitlock')).toBeVisible();
  await expect(page).toHaveURL(listAddress);
});

test('a filter typed just before its window closes is kept', async ({ page, open }) => {
  await open(answerList(makeHead(), exampleLeads), listAddress);
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  await page.getByRole('textbox', { name: 'Value' }).fill('Judith');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('textbox', { name: 'Value' })).toBeHidden();
  await expect(page.getByRole('button', { name: '1 filter' })).toBeVisible();
  await expect(page).toHaveURL(/Judith/);

  await page.getByRole('button', { name: '1 filter' }).click();
  await page.getByRole('button', { name: 'Clear all' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Filter', exact: true })).toBeVisible();
  await expect(page).toHaveURL(listAddress);
});

test('the column of a run or an opened cell comes into view on a wide list', async ({
  page,
  open,
}) => {
  const others = ['City', 'Country', 'Team', 'Source', 'Owner', 'Notes'].map((name, index) =>
    makeColumn(10 + index, { name }),
  );
  await open(
    {
      ...answerList(makeHead({ columns: [...textColumns, ...others, emailColumn] }), exampleLeads),
      [`GET ${listAddress}/rows/${ruthId}`]: { body: ruthDetail },
    },
    listAddress,
  );
  const header = page.getByRole('columnheader', { name: emailColumn.name });
  await expect(header).not.toBeInViewport();
  await page.goto(`${listAddress}/run/${emailColumn.id}`);
  const panel = page.getByRole('complementary').filter({ hasText: `Run ${emailColumn.name}` });
  await expect(panel).toBeVisible();
  await expect(header).toBeInViewport({ ratio: 1 });
  const corner = page.getByRole('gridcell', { name: 'Select every lead' });
  await expect(corner).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  expect(await corner.evaluate(isOnTop)).toBe(true);
  expect(await header.evaluate(isOnTop)).toBe(true);

  await panel.getByRole('button', { name: 'Close' }).click();
  await expect(panel).toHaveCount(0);
  await header.evaluate((element) => {
    element.closest('[role=grid]')?.parentElement?.parentElement?.scrollTo({ left: 760 });
  });
  await expect(header).toBeInViewport({ ratio: 1 });
  await findRow(page, 'Ruth Okafor').getByRole('gridcell', { name: 'ruth@ospreytile.co' }).click();
  await expect(page.getByRole('heading', { name: 'Ruth Okafor' })).toBeVisible();
  await expect.poll(() => header.evaluate(isOnTop)).toBe(true);
});

test('a live list cannot be changed by hand', async ({ page, open }) => {
  await open(answerList(makeHead({ isLive: true, runBar: null }), exampleLeads), listAddress);
  await expect(page.getByText('This list keeps itself up to date.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run enrichment' })).toBeDisabled();
  await expect(page.getByRole('link', { name: 'Import leads' })).toBeDisabled();
  await findRow(page, 'Judith Whitlock').getByRole('gridcell').nth(1).dblclick();
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expectAccessibleEverywhere(page);

  await page.setViewportSize(phone);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  for (const name of ['Add enrichment column', 'Import leads', 'Find people']) {
    await expect(page.getByRole('menuitem', { name })).toBeDisabled();
  }
  await expect(page.getByRole('menuitem', { name: 'Rename list' })).toBeEnabled();
});

test('shows the people of a search as they are added', async ({ page, open }) => {
  const build = { ...describeBuild(500), addedCount: 150 };
  const others = exampleLeads.slice(1);
  const before = makeHead({ build, leadCount: others.length, runBar: null });
  await open(answerList(before, others), listAddress);
  await expect(page.getByText('Adding people, 150 of 500')).toBeVisible();
  await expect(findRow(page, 'Judith Whitlock')).toHaveCount(0);
  await expectAccessible(page);

  const after = makeHead({ build: null, leadCount: exampleLeads.length, runBar: null });
  await changeAnswers(answerList(after, exampleLeads));
  await expect(findRow(page, 'Judith Whitlock')).toBeVisible();
  await expect(page.getByText('Adding people')).toHaveCount(0);
});

test('a list waits for its first people instead of calling itself empty', async ({
  page,
  open,
}) => {
  const build = describeBuild(40);
  await open(answerList(makeHead({ build, leadCount: 0, runBar: null }), []), listAddress);
  await expect(page.getByRole('heading', { name: 'Adding the first people' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'This list is empty' })).toHaveCount(0);
  await expectAccessibleEverywhere(page);

  await changeAnswers(answerList(makeHead({ runBar: null })));
  await expect(findRow(page, 'Judith Whitlock')).toBeVisible();
});

test('says how a search for companies ended', async ({ page, open }) => {
  const counts = {
    checkedCount: 90,
    goneCount: 12,
    outsideCount: 3,
    knownCount: 0,
    unfitCount: 0,
    unconfirmedCount: 2,
    changedCount: 0,
    uncheckedCount: 0,
    endedEarly: false,
    waiting: null,
  };
  const running = { ...describeBuild(60), addedCount: 20, companies: counts };
  const head = (build: typeof running) => makeHead({ build, runBar: null });
  await open(answerList(head(running)), listAddress);
  await expect(page.getByText('Adding companies, 20 of 60')).toBeVisible();

  const finished = { status: 'finished', finishedAt: new Date().toISOString() } as const;
  await changeAnswers(
    answerList(makeHead({ build: { ...running, ...finished, addedCount: 60 }, runBar: null })),
  );
  await expect(page.getByText('60 companies were added')).toBeVisible();
  await expect(
    page.getByText(
      'Left out at no cost: 12 that are gone and 3 in another country. 2 could not be confirmed.',
    ),
  ).toBeVisible();
  await expectAccessibleEverywhere(page);
  await page.getByRole('button', { name: 'Dismiss' }).click();
  await expect(page.getByText('60 companies were added')).toHaveCount(0);

  const failed = { ...running, ...finished, status: 'failed' } as const;
  await open(answerList(makeHead({ build: failed, runBar: null })), listAddress);
  await expect(page.getByText('The search stopped after 20 of 60 companies')).toBeVisible();
  await expectAccessible(page);
});

test('the credits left follow a run and what is added to a list', async ({ page, open }) => {
  const navigation = page.getByRole('navigation', { name: 'Main' });
  const { credits } = makeWorkspace();
  const answerWith = (runBar: ReturnType<typeof makeBar>, left: number) => ({
    ...answerList(
      makeHead({
        runBar,
        usage: { ...usage, spentMicros: usage.allowanceMicros - toMicros(left) },
      }),
    ),
    ...answerShell(makeWorkspace({ hasActiveRun: false, credits: { ...credits, left } })),
  });
  await open(answerWith(makeBar(), 4347), listAddress);
  await expect(navigation).toContainText('4,347 credits left');

  await changeAnswers(answerWith(makeBar({ status: 'finished' }), 4200));
  await expect(findBar(page).getByRole('status')).toHaveText('Finished');
  await expect(navigation).toContainText('4,200 credits left');
});

test('keeps the import open when the connection drops, and shows the leads after it', async ({
  page,
  context,
  open,
}) => {
  const others = exampleLeads.slice(1);
  const importId = idOf(6, 1);
  const before = makeHead({ leadCount: others.length, runBar: null });
  await open(
    {
      ...answerList(before, others),
      'POST /imports/check': { body: importCheck },
      'POST /imports': { status: 201, body: { id: importId } },
      [`GET /imports/${importId}`]: { body: importResult },
    },
    listAddress,
  );
  await page.getByRole('link', { name: 'Import leads' }).click();
  const dialog = page.getByRole('dialog');
  await chooseFile(page, {
    name: 'one.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Name,Company\nJudith Whitlock,Alder & Rowe\n'),
  });
  const start = dialog.getByRole('button', { name: 'Import 1 row' });
  await expect(start).toBeVisible();
  await context.setOffline(true);
  await start.click();
  await expect(dialog.getByRole('alert')).toContainText('We lost the connection');
  await context.setOffline(false);

  await changeAnswers(answerList(makeHead({ runBar: null }), exampleLeads));
  await start.click();
  await expect(page.getByRole('dialog', { name: '1 lead imported' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(findRow(page, 'Judith Whitlock')).toBeVisible();
});

const panels: { name: string; address: string; heading: string; answers: Answers }[] = [
  {
    name: 'add a column',
    address: `${listAddress}/add-column`,
    heading: 'Add enrichment column',
    answers: { [`GET ${listAddress}/enrichment-options`]: { body: enrichmentOptions } },
  },
  {
    name: 'start a run',
    address: `${listAddress}/run/${emailColumnId}`,
    heading: 'Run Work email',
    answers: { [`POST ${listAddress}/columns/${emailColumnId}/estimate`]: { body: estimate } },
  },
];

for (const { address, answers, heading, name } of panels) {
  test(`the panel to ${name} can be used at every size`, async ({ page, open }) => {
    await open({ ...answerList(makeHead()), ...answers }, address);
    await expect(page.getByRole('heading', { name: heading })).toBeVisible();
    await expect(page.getByText('credits').first()).toBeVisible();
    await expectAccessibleEverywhere(page);
    await page.setViewportSize(phone);
    await expect(page.getByRole('heading', { name: heading })).toBeInViewport();
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(page).toHaveURL(listAddress);
  });
}

test('the start panel shows the cost and refuses a limit of nothing', async ({ page, open }) => {
  const place = `POST ${listAddress}/columns/${emailColumnId}/runs`;
  await open(
    {
      ...answerList(makeHead()),
      [`POST ${listAddress}/columns/${emailColumnId}/estimate`]: { body: estimate },
      [place]: { status: 409, body: { error: 'Some of these leads are in another run.' } },
    },
    `${listAddress}/run/${emailColumnId}`,
  );
  const panel = page.getByRole('complementary', { name: 'Run Work email' });
  await expect(panel).toContainText('104 will run.');
  await expect(panel).toContainText('Most for 104 leads93.6 credits');
  await expect(panel).toContainText('Left this month4,347 of 10,000');
  const limit = panel.getByRole('textbox', { name: 'Spending limit' });
  await expect(limit).toHaveValue('50');
  await limit.fill('');
  await panel.getByRole('button', { name: 'Run 104 leads' }).click();
  await expect(limit).toBeFocused();
  await expect(limit).toHaveAttribute('aria-invalid', 'true');
  await expectAccessible(page);
  expect(await readRequests(place)).toEqual([]);

  await limit.fill('30.5');
  await panel.getByRole('button', { name: 'Run 104 leads' }).click();
  await expect(panel.getByText('Some of these leads are in another run.')).toBeVisible();
  expect((await readRequests(place)).at(0)?.body).toMatchObject({
    limitMicros: 305_000,
    include: { failed: true, notFound: false, found: false, typed: false },
  });
});

test('nothing can be started while lookups are off', async ({ page, open }) => {
  await open(
    {
      ...answerList(makeHead({ isEnrichmentAvailable: false, runBar: null })),
      ...answerShell(makeWorkspace(), { mode: 'off', isSample: false }),
      [`POST ${listAddress}/columns/${emailColumnId}/estimate`]: {
        status: 503,
        body: { error: 'Lookups are not set up.', code: 'lookups_not_set_up' },
      },
    },
    `${listAddress}/run/${emailColumnId}`,
  );
  const panel = page.getByRole('complementary', { name: 'Run Work email' });
  await expect(panel.getByRole('status').or(panel.getByRole('alert')).first()).toBeVisible();
  await expect(panel.getByRole('button', { name: /^Run/u })).toBeDisabled();
  await expectAccessibleEverywhere(page);
});
