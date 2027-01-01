import { findStep } from '@swift-wing/shared';
import { changeAnswers, readRequests } from '../leads/example-api.ts';
import { answerShell, makeWorkspace } from '../leads/example-lists.ts';
import { expect, expectAccessible, test } from '../leads/open-leads.ts';
import { findButton, findPanel, findStepButton, keepSaved, saveAndRead } from './builder-page.ts';
import {
  answerWorkflow,
  failedWorkflow,
  finishedTest,
  makeWorkflow,
  now,
  statistics,
  steps,
  testAddress,
  workflowAddress,
  workflowId,
} from './example-workflows.ts';

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(now);
});

test('a test runs one lead and shows where it went', async ({ open, page }) => {
  await open(answerWorkflow(), workflowAddress);

  await findButton(page, 'Test with a lead').click();
  const panel = findPanel(page, 'Test with a lead');
  await expect(panel).toContainText('Nothing is sent or saved');
  await expect(panel.getByRole('combobox', { name: 'Lead' })).toHaveValue(
    'Helen Strand, Brookfield Physio',
  );
  await expectAccessible(page);
  expect(await readRequests('POST /workflow-tests')).toEqual([]);

  await changeAnswers({
    [`GET ${testAddress}`]: { body: { ...finishedTest, status: 'running', steps: [] } },
  });
  await panel.getByRole('button', { name: /^(Run|Start|Test)/u }).click();
  await expect.poll(() => readRequests(`GET ${testAddress}`)).not.toEqual([]);
  await changeAnswers({ [`GET ${testAddress}`]: { body: finishedTest } });

  await expect(panel).toContainText('Found h.strand@brookfieldphysio.com');
  await expect(panel).toContainText('Would join Verified contacts');
  await expect(panel).toContainText('0.9 credits');
  await expect(findStepButton(page, steps.phone)).toHaveAccessibleName(/Not taken\.$/u);
  await expect(page.getByText('Helen Strand took Yes')).toBeVisible();
  await expectAccessible(page);
  expect((await readRequests('POST /workflow-tests'))[0]?.body).toMatchObject({ workflowId });
});

test('the credits left follow what leads and a test spend', async ({ open, page }) => {
  const navigation = page.getByRole('navigation', { name: 'Main' });
  const { credits } = makeWorkspace();
  const answerWith = (left: number) =>
    answerShell(makeWorkspace({ hasActiveRun: false, credits: { ...credits, left } }));
  const state = { ...failedWorkflow.state, onTheirWay: 2 };
  await open({ ...answerWorkflow(makeWorkflow({ state })), ...answerWith(4347) }, workflowAddress);
  await expect(navigation).toContainText('4,347 credits left');

  await changeAnswers({
    ...answerWorkflow(makeWorkflow({ statistics: { ...statistics, creditMicros: 900_000 } })),
    ...answerWith(4344),
  });
  await expect(navigation).toContainText('4,344 credits left', { timeout: 10_000 });

  await changeAnswers({ [`GET ${testAddress}`]: { body: finishedTest }, ...answerWith(4335) });
  await findButton(page, 'Test with a lead').click();
  const panel = findPanel(page, 'Test with a lead');
  await panel.getByRole('button', { name: 'Run test' }).click();
  await expect(panel).toContainText('0.9 credits');
  await expect(navigation).toContainText('4,335 credits left');
});

test('leads that were refused are fixed and sent again', async ({ open, page }) => {
  await open(answerWorkflow(failedWorkflow), workflowAddress);

  await expect(
    page.getByRole('status').filter({ hasText: '6 leads stopped at Send to HubSpot' }),
  ).toBeVisible();
  await expect(page.getByText('The other 90 went through').filter({ visible: true })).toBeVisible();
  await findStepButton(page, steps.hubspot).click();
  const panel = findPanel(page, 'Send to HubSpot');
  await expect(panel).toContainText('6 of 96 leads refused');
  await expect(panel.getByRole('link', { name: 'Rosalind Hesketh' })).toBeVisible();
  await expectAccessible(page);

  await panel.getByRole('button', { name: 'Change what is sent' }).click();
  await expect(panel.getByRole('textbox', { name: 'Value' })).toBeFocused();
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await findButton(page, 'Discard changes').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Discard changes' }).click();

  await changeAnswers({
    [`POST ${workflowAddress}/steps/${steps.hubspot}/send-again`]: {
      body: { sent: 6, skipped: 0 },
    },
  });
  await findStepButton(page, steps.hubspot).click();
  await page.clock.install();
  await panel.getByRole('button', { name: 'Send 6 leads again' }).click();
  await expect(page.getByText('6 leads are on their way again.')).toBeVisible();
  expect(
    await readRequests(`POST ${workflowAddress}/steps/${steps.hubspot}/send-again`),
  ).toMatchObject([{ body: { version: 3 } }]);
  await page.clock.runFor(11_000);
  await expect(page.getByText('6 leads are on their way again.')).toBeHidden();
});

test('a fixed value fills what HubSpot asked for', async ({ open, page }) => {
  await open(answerWorkflow(failedWorkflow), `${workflowAddress}?step=${steps.hubspot}`);

  await findButton(page, 'Change what is sent').click();
  await expect(page.getByRole('group', { name: 'Country' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Value' }).fill('United Kingdom');
  const { definition } = await saveAndRead(page);
  await keepSaved(definition);
  expect(findStep(definition, steps.hubspot)).toMatchObject({
    mapping: [{ property: 'email' }, { property: 'country', fixed: 'United Kingdom' }],
  });
});
