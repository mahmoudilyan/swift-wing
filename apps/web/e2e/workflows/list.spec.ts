import { changeAnswers, readRequests } from '../leads/example-api.ts';
import { expect, expectAccessible, phone, test } from '../leads/open-leads.ts';
import {
  answerWorkflow,
  answerWorkflows,
  failedWorkflow,
  makeList,
  now,
  workflowAddress,
} from './example-workflows.ts';

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(now);
});

test('every workflow says when it starts and how it is doing', async ({ open, page }) => {
  await open(answerWorkflows(), '/workflows');

  await expect(page.getByText('5 workflows, 4 in use')).toBeVisible();
  const row = page.getByRole('row').filter({ hasText: 'Enrich and route new leads' });
  await expect(row).toContainText('A lead joins Clinic owners');
  await expect(row).toContainText('Finished, 4 minutes ago');
  await expect(row).toContainText('89.7');
  await expect(page.getByRole('row').filter({ hasText: 'Tidy up' })).toContainText('Off');
  await expectAccessible(page);
});

test('search and filter ask the server and stay in the address', async ({ open, page }) => {
  await open(answerWorkflows(), '/workflows');

  await page.getByRole('searchbox', { name: 'Search workflows' }).fill('sales');
  await expect(page).toHaveURL(/search=sales/u);
  await page.getByRole('button', { name: 'Filter' }).click();
  await page.getByRole('checkbox', { name: 'Failed' }).click();
  await expect(page.getByRole('checkbox', { name: 'Failed' })).toBeChecked();
  await expect(page).toHaveURL(/state=failed/u);
  await expectAccessible(page);

  const queries = (await readRequests('GET /workflows')).map(({ query }) => query);
  expect(queries.at(-1)).toContain('search=sales');
  expect(queries.at(-1)).toContain('state=failed');
});

test('a search that finds nothing can be cleared', async ({ open, page }) => {
  const none = { ...makeList(), matching: 0, workflows: [] };
  await open(answerWorkflows(none), '/workflows?search=nobody');

  await expect(page.getByText('No workflow matches "nobody".')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('main').getByRole('button', { name: 'Clear search' }).last().click();
  await expect(page).not.toHaveURL(/search=/u);
});

test('the switch saves at once and goes back when it is refused', async ({ open, page }) => {
  await open(
    {
      ...answerWorkflows(),
      [`PATCH ${workflowAddress}`]: {
        status: 422,
        body: {
          error: 'This workflow cannot be turned on yet.',
          problems: [
            { stepId: null, field: 'sheetId', blocks: 'use', message: 'The list was deleted.' },
          ],
        },
      },
    },
    '/workflows',
  );
  const control = page.getByRole('switch', { name: 'Enrich and route new leads in use' });

  await page.getByRole('cell').filter({ has: control }).click();
  await expect(page.getByRole('alert')).toContainText('The list was deleted.');
  await expect(page.getByRole('alert')).toContainText('Open the workflow to fix it.');
  await expect(control).toBeChecked();
  await expectAccessible(page);

  await changeAnswers({
    [`PATCH ${workflowAddress}`]: {
      body: { name: 'Enrich and route new leads', enabled: false, onTheirWay: 3 },
    },
  });
  await control.press('Space');
  await expect(page.getByText('3 leads already on their way will finish.')).toBeVisible();
  expect((await readRequests(`PATCH ${workflowAddress}`)).at(-1)?.body).toEqual({ enabled: false });
});

test('a failed workflow opens at the step that failed', async ({ open, page }) => {
  const [first, ...others] = makeList().workflows;
  if (first === undefined) {
    throw new Error('The example has no workflow.');
  }
  const list = makeList([{ ...first, state: failedWorkflow.state }, ...others]);
  await open({ ...answerWorkflow(failedWorkflow), ...answerWorkflows(list) }, '/workflows');

  await page.getByRole('row').filter({ hasText: 'HubSpot needs a country' }).click();
  await expect(page.getByRole('complementary', { name: 'Send to HubSpot' })).toContainText(
    '6 of 96 leads refused',
  );
});

test('a workspace with no workflows offers three to start from', async ({ open, page }) => {
  await open(answerWorkflows(makeList([])), '/workflows');

  await expect(page.getByRole('heading', { name: 'No workflows yet' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('link', { name: 'Keep an ad audience up to date' }).click();
  await expect(page).toHaveURL('/workflows/new?from=keep-an-ad-audience-up-to-date');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Keep an ad audience up to date' }),
  ).toBeVisible();
});

test.describe('on a phone', () => {
  test.use({ viewport: phone, hasTouch: true, isMobile: true });

  test('each row says what needs somebody', async ({ open, page }) => {
    await open(answerWorkflows(), '/workflows');

    const row = page.getByRole('link', { name: /Call the ones with no email/u });
    await expect(row).toContainText('Failed, Slack signed out');
    await expect(page.getByRole('link', { name: /Tidy up/u })).toContainText('Off');
    await expect(page.getByRole('link', { name: 'New workflow' })).toBeHidden();
    await expectAccessible(page);
  });

  test('the empty page fits', async ({ open, page }) => {
    await open(answerWorkflows(makeList([])), '/workflows');

    await expect(page.getByText('Workflows are built on a bigger screen.')).toBeVisible();
    await expectAccessible(page);
  });
});
