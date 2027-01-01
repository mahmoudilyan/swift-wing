import { readRequests } from '../leads/example-api.ts';
import { expect, expectAccessible, phone, test } from '../leads/open-leads.ts';
import { findButton, findPanel, findStepButton, saveAndRead } from './builder-page.ts';
import {
  answerWorkflow,
  failedWorkflow,
  now,
  steps,
  workflowAddress,
} from './example-workflows.ts';

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(now);
});

test.describe('on a phone', () => {
  test.use({ viewport: phone, hasTouch: true, isMobile: true });

  test('Yes and No swap the steps, and the switch works', async ({ open, page }) => {
    await open(
      {
        ...answerWorkflow(),
        [`PATCH ${workflowAddress}`]: {
          body: { name: 'Enrich and route new leads', enabled: false, onTheirWay: 0 },
        },
      },
      workflowAddress,
    );
    const step = (stepId: string) =>
      page.locator(`button[data-step="${stepId}"]`).filter({ visible: true });

    await expect(page.getByText('120 leads and 89.7 credits this month')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Add/u }).filter({ visible: true })).toHaveCount(
      0,
    );
    await expect(page.getByText('Send to HubSpot').filter({ visible: true })).toBeVisible();
    await expectAccessible(page);

    await page.getByText('No, 24').tap();
    await expect(page.getByText('Find phone').filter({ visible: true })).toBeVisible();
    await expect(page.getByText('Send to HubSpot').filter({ visible: true })).toHaveCount(0);
    await expect(step(steps.phone)).toHaveCount(0);
    await page.evaluate(async () => {
      await Promise.allSettled(document.getAnimations().map(({ finished }) => finished));
    });
    await expectAccessible(page);

    await page.getByRole('switch').filter({ visible: true }).press('Space');
    await expect.poll(() => readRequests(`PATCH ${workflowAddress}`)).toHaveLength(1);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('a failure opens from its line', async ({ open, page }) => {
    await open(answerWorkflow(failedWorkflow), workflowAddress);

    await findButton(page, /6 leads stopped at Send to HubSpot/u).tap();
    const panel = findPanel(page, 'Send to HubSpot');
    await expect(panel.getByRole('button', { name: 'Send 6 leads again' })).toBeVisible();
    await expectAccessible(page);
    await panel.getByRole('button', { name: 'Close' }).tap();
    await expect(panel).toBeHidden();
  });

  test('a new workflow asks for a bigger screen', async ({ open, page }) => {
    await open(answerWorkflow(), '/workflows/new');

    await expect(page.getByText('Workflows are built on a bigger screen.')).toBeVisible();
    await expectAccessible(page);
  });
});

test.describe('at 400% zoom', () => {
  test.use({ viewport: { width: 320, height: 225 } });

  test('a step is still added and saved', async ({ open, page }) => {
    await open(answerWorkflow(), workflowAddress);
    await expectAccessible(page);

    await findButton(page, 'Add a step after Find work email').click();
    await expectAccessible(page);
    await findPanel(page, 'Add a step').getByRole('button', { name: 'Wait' }).click();
    const panel = findPanel(page, 'Wait');
    await expect(panel).toBeVisible();
    await expectAccessible(page);
    await panel.getByRole('button', { name: 'Close' }).click();
    await expect(findStepButton(page, steps.email)).toBeVisible();
    const { definition } = await saveAndRead(page);
    expect(definition.steps[1]).toMatchObject({ type: 'wait' });
  });
});
