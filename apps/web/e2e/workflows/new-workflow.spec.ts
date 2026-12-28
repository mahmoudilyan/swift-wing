import { workflowDefinitionSchema } from '@swift-wing/shared';
import { z } from 'zod';
import { changeAnswers, readRequests } from '../leads/example-api.ts';
import { expect, expectAccessible, test } from '../leads/open-leads.ts';
import { choose, findButton, findPanel } from './builder-page.ts';
import {
  answerWorkflow,
  answerWorkflows,
  clinicsId,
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
] as const) {
  test(`"${title}" opens with its steps and saves nothing`, async ({ open, page }) => {
    await open(answerWorkflow(), `/workflows/new?from=${slug}`);

    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(page.getByRole('button', { name: step }).first()).toBeVisible();
    await expectAccessible(page);
    expect(await readRequests('POST /workflows')).toEqual([]);
  });
}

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
