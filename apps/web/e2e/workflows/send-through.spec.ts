import { handWorkflowsSchema } from '@swift-wing/shared';
import { changeAnswers, readRequests } from '../leads/example-api.ts';
import { exampleLeads, idOf } from '../leads/example-leads.ts';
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
  expect(first?.body).toMatchObject({
    selection: { kind: 'rows', rowIds: [idOf(1, 2), idOf(1, 3)] },
  });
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
});

test('every lead of a list is sent at once, up to the most a workflow takes', async ({
  open,
  page,
}) => {
  const answers = {
    'GET /workflow-options/by-hand': { body: byHand },
    [starts]: { status: 202, body: { started: 12, skipped: 0 } },
  };
  await open({ ...answerList(makeHead()), ...answers }, listAddress);
  const button = page.getByRole('button', { name: 'Send through a workflow' });
  await page.getByRole('checkbox', { name: 'Select every lead' }).click();
  await button.click();
  await page.getByRole('menuitem', { name: 'Weekly handover to sales' }).click();
  await expect(page.getByText('12 leads sent through Weekly handover to sales')).toBeVisible();
  const [request] = await readRequests(starts);
  expect(request?.body).toMatchObject({ selection: { kind: 'view', exceptRowIds: [] } });

  const large = answerList(makeHead({ leadCount: 5001 }));
  const rows = `GET ${listAddress}/rows`;
  await open(
    { ...large, [rows]: { body: { leads: exampleLeads, matchCount: 5001 } } },
    listAddress,
  );
  await page.getByRole('checkbox', { name: 'Select every lead' }).click();
  await expect(button).toBeDisabled();
});
