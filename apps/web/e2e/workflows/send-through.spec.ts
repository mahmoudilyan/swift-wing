import { handWorkflowsSchema } from '@swift-wing/shared';
import { changeAnswers, readRequests } from '../leads/example-api.ts';
import { idOf } from '../leads/example-leads.ts';
import { answerList, listAddress, makeHead } from '../leads/example-lists.ts';
import { expect, expectAccessible, test } from '../leads/open-leads.ts';
import { workflowAddress, workflowId } from './example-workflows.ts';

const byHand = handWorkflowsSchema.parse([{ id: workflowId, name: 'Weekly handover to sales' }]);
const starts = `POST ${workflowAddress}/starts`;

test('selected leads are sent through a workflow', async ({ open, page }) => {
  await open(
    { ...answerList(makeHead()), 'GET /workflow-options/by-hand': { body: byHand } },
    listAddress,
  );
  const button = page.getByRole('button', { name: 'Send through a workflow' });
  await page.getByRole('gridcell', { name: /lead 2$/u }).click();
  await page.getByRole('gridcell', { name: /lead 3$/u }).click();

  await button.click();
  const workflow = page.getByRole('menuitem', { name: 'Weekly handover to sales' });
  await expect(workflow).toBeVisible();
  await expectAccessible(page);
  await workflow.click();
  await expect(page.getByText('The leads were not sent')).toBeVisible();

  await changeAnswers({ [starts]: { body: { started: 1, skipped: 1 } } });
  await button.click();
  await workflow.click();
  await expect(page.getByText('1 lead sent through Weekly handover to sales')).toBeVisible();
  await expect(page.getByText('1 lead was left out, already on its way or deleted.')).toBeVisible();
  await expectAccessible(page);
  const [first, second] = await readRequests(starts);
  expect(first?.body).toMatchObject({ rowIds: [idOf(1, 2), idOf(1, 3)] });
  expect(second?.body).toEqual(first?.body);
});

test('a list with no workflow to start by hand says so', async ({ open, page }) => {
  await open(
    { ...answerList(makeHead()), 'GET /workflow-options/by-hand': { body: [] } },
    listAddress,
  );
  await page.getByRole('gridcell', { name: /lead 2$/u }).click();
  const button = page.getByRole('button', { name: 'Send through a workflow' });
  await button.click();
  await expect(
    page.getByText('No workflow for this list is started by hand and turned on.'),
  ).toBeVisible();
  await expectAccessible(page);
  await page.keyboard.press('Escape');

  await page.getByRole('gridcell', { name: /lead 2$/u }).focus();
  await page.keyboard.press('ControlOrMeta+a');
  await expect(button).toBeDisabled();
});
