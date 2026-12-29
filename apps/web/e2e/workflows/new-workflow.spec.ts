import { workflowDefinitionSchema } from '@swift-wing/shared';
import { z } from 'zod';
import { changeAnswers, readRequests } from '../leads/example-api.ts';
import { expect, expectAccessible, test } from '../leads/open-leads.ts';
import { choose, findButton, findPanel } from './builder-page.ts';
import {
  answerWorkflow,
  answerWorkflows,
  clinicsId,
  makeOptions,
  makeWorkflow,
  workflowAddress,
  workflowId,
} from './example-workflows.ts';

const createdSchema = z.object({ name: z.string(), definition: workflowDefinitionSchema });

test('a workflow is built and saved with the keyboard alone', async ({ open, page }) => {
  await open({ ...answerWorkflow(), ...answerWorkflows() }, '/workflows/new');
  await expect(findPanel(page, 'What starts it?')).toBeVisible();
  await expect(findButton(page, 'Save workflow')).toBeDisabled();
  await expect(page.getByRole('switch', { name: 'New workflow in use' })).toBeDisabled();
  await expectAccessible(page);

  await page.getByRole('button', { name: 'A lead joins a list' }).focus();
  await page.keyboard.press('Enter');
  const list = findPanel(page, /joins a list/u).getByRole('combobox', { name: 'List' });
  await list.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expectAccessible(page);

  await findButton(page, 'Add a step after the start').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('searchbox', { name: 'Search steps' })).toBeFocused();
  await page.keyboard.type('phone');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Find phone' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(findPanel(page, 'Find phone')).toBeVisible();
  expect(await readRequests('POST /workflows')).toEqual([]);

  await changeAnswers({
    'POST /workflows': { body: { id: workflowId, version: 1 } },
    [`GET ${workflowAddress}`]: { body: makeWorkflow({ enabled: false, name: 'New workflow' }) },
  });
  await findButton(page, 'Save workflow').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(workflowAddress);
  await expect(page.getByText("Saved. Turn it on when you're ready.")).toBeVisible();
  const [request] = await readRequests('POST /workflows');
  const { definition, name } = createdSchema.parse(request?.body);
  expect(name).toBe('New workflow');
  expect(definition.start).toEqual({ type: 'lead_joins_list', sheetId: clinicsId });
  expect(definition.steps).toMatchObject([{ type: 'find', output: 'phone_number' }]);
});

for (const [slug, title, step] of [
  ['enrich-every-new-lead', 'Enrich every new lead', 'Find work email'],
  ['hand-verified-leads-to-sales', 'Hand verified leads to sales', 'Send to HubSpot'],
  ['keep-an-ad-audience-up-to-date', 'Keep an ad audience up to date', 'Add to ad audience'],
  [
    'reach-companies-that-view-your-pricing',
    'Reach companies that view your pricing',
    'Post to Slack',
  ],
  ['win-stores-that-start-using-a-tool', 'Win stores that start using a tool', 'Send to HubSpot'],
] as const) {
  test(`"${title}" opens with its steps and saves nothing`, async ({ open, page }) => {
    await open(answerWorkflow(), `/workflows/new?from=${slug}`);

    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(page.getByRole('button', { name: step }).first()).toBeVisible();
    await expectAccessible(page);
    expect(await readRequests('POST /workflows')).toEqual([]);
  });
}

test('a workflow starts with a signal, and keeps the one that is chosen', async ({
  open,
  page,
}) => {
  const pricing = {
    id: 'a0000000-0000-4000-8000-000000000001',
    name: 'Pricing visits',
    kind: 'page_viewed' as const,
    watches: 'kestrel.example, pages with /pricing in the address, twice in 7 days',
    restDays: 30,
    enabled: true,
    month: { wentIn: 38, leftOut: 7 },
  };
  const stores = {
    ...pricing,
    id: 'a0000000-0000-4000-8000-000000000002',
    name: 'Starts using Zid',
    kind: 'technology_changed' as const,
    watches: 'Clinic owners, north west, checked every week',
    enabled: false,
    month: { wentIn: 2, leftOut: 0 },
  };
  const options = makeOptions({ signals: [pricing, stores] });
  await open(
    {
      ...{ ...answerWorkflow(), ...answerWorkflows() },
      'GET /workflow-options': { body: options },
    },
    '/workflows/new',
  );

  await page.getByRole('button', { name: 'A signal comes in' }).click();
  const panel = findPanel(page, /signal/iu);
  const signal = panel.getByRole('combobox', { name: 'Signal' });
  await expect(signal).toHaveValue('Any signal');
  await expect(panel.getByText('Starts with every signal you track.')).toBeVisible();
  await expect(panel.getByText('40 companies')).toBeVisible();
  await expectAccessible(page);

  await choose(page, signal, 'Starts using Zid');
  await expect(panel.getByText('This signal is off, so nothing starts.')).toBeVisible();
  await choose(page, signal, 'Pricing visits');
  await expect(panel.getByText(pricing.watches)).toBeVisible();
  await expect(panel.getByText('38 companies')).toBeVisible();

  await expect(page.getByText('A deleted signal')).toHaveCount(0);

  await findButton(page, 'Add a step after the start').click();
  await page.getByRole('button', { name: 'Find phone' }).click();
  await changeAnswers({ 'POST /workflows': { body: { id: workflowId, version: 1 } } });
  await findButton(page, 'Save workflow').click();
  await expect(page).toHaveURL(workflowAddress);
  const [request] = await readRequests('POST /workflows');
  expect(createdSchema.parse(request?.body).definition.start).toEqual({
    type: 'signal_happens',
    sheetId: null,
    signalId: pricing.id,
  });
});

test('saving with no list goes to the list and says so', async ({ open, page }) => {
  await open(answerWorkflow(), '/workflows/new?from=enrich-every-new-lead');

  await findButton(page, 'Save workflow').click();
  const list = page.getByRole('combobox', { name: 'List' });
  await expect(list).toBeFocused();
  await expect(list).toHaveAccessibleDescription('Choose a list');
  await expectAccessible(page);
  expect(await readRequests('POST /workflows')).toEqual([]);

  await choose(page, list, 'Clinic owners, north west');
  await expect(list).not.toHaveAccessibleDescription('Choose a list');
});

test('an unsaved new workflow is only thrown away on purpose', async ({ open, page }) => {
  await open({ ...answerWorkflow(), ...answerWorkflows() }, '/workflows/new');

  await page.getByRole('button', { name: 'By hand' }).click();
  await findButton(page, 'Discard').click();
  const question = page.getByRole('dialog', { name: 'Discard your changes?' });
  await expect(question).toBeVisible();
  await expectAccessible(page);
  await question.getByRole('button', { name: 'Keep editing' }).click();
  await expect(question).toBeHidden();

  await findButton(page, 'Discard').click();
  await question.getByRole('button', { name: 'Discard changes' }).click();
  await expect(page).toHaveURL('/workflows');
});
