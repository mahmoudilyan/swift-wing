import { findStep } from '@swift-wing/shared';
import type { Page } from '@playwright/test';
import { readRequests } from '../leads/example-api.ts';
import { expect, expectAccessible, test } from '../leads/open-leads.ts';
import {
  choose,
  findButton,
  findPanel,
  findStepButton,
  keepSaved,
  readBranch,
  saveAndRead,
} from './builder-page.ts';
import {
  answerWorkflow,
  answerWorkflows,
  definition,
  makeOptions,
  makeWorkflow,
  now,
  steps,
  workflowAddress,
} from './example-workflows.ts';

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(now);
});

async function addStep(page: Page, name: string) {
  await findButton(page, 'Add a step after Find work email').click();
  await findPanel(page, 'Add a step').getByRole('button', { name }).click();
  await expect(findPanel(page, 'Add a step')).toBeHidden();
}

test('the canvas shows every step with its month', async ({ open, page }) => {
  await open(answerWorkflow(), `${workflowAddress}?step=${steps.fork}`);

  await expect(page.getByText('All leads through')).toBeVisible();
  await expect(page.getByText('89.7 credits used this month')).toBeVisible();
  await expect(findStepButton(page, steps.fork)).toHaveAccessibleName(
    'If / else. Verified email and a job title. 120 leads this month.',
  );
  await expect(findStepButton(page, steps.fork)).toHaveAttribute('aria-expanded', 'true');
  await expect(findPanel(page, 'If / else')).toContainText('96 leads');
  await expectAccessible(page);
});

test('the panel of every step can be used by everybody', async ({ open, page }) => {
  await open(answerWorkflow(), workflowAddress);
  await expectAccessible(page);

  await findStepButton(page, 'start').click();
  await expect(findPanel(page, /joins a list/u)).toBeVisible();
  await expectAccessible(page);
  for (const [stepId, name] of [
    [steps.email, 'Find work email'],
    [steps.audience, 'Add to ad audience'],
    [steps.hubspot, 'Send to HubSpot'],
    [steps.phone, 'Find phone'],
    [steps.list, 'Add to list'],
  ] as const) {
    await findStepButton(page, stepId).click();
    await expect(findPanel(page, name)).toBeVisible();
    await expectAccessible(page);
  }
});

test('waits, messages and webhooks are added and filled in', async ({ open, page }) => {
  await open(answerWorkflow(), workflowAddress);

  await addStep(page, 'Wait');
  await expect(findPanel(page, 'Wait')).toBeVisible();
  await expectAccessible(page);

  await addStep(page, 'Post to Slack');
  const slack = findPanel(page, 'Post to Slack');
  await expectAccessible(page);
  await choose(page, slack.getByRole('combobox', { name: 'Channel' }), '#sales');
  await slack.getByRole('textbox', { name: 'Message' }).fill('A new lead is here');

  await addStep(page, 'Call a webhook');
  const webhook = findPanel(page, 'Call a webhook');
  await expectAccessible(page);
  await webhook.getByRole('textbox', { name: /address/iu }).fill('https://example.com/leads');

  const saved = await saveAndRead(page);
  expect(saved.baseVersion).toBe(3);
  expect(saved.definition.steps.slice(0, 4)).toMatchObject([
    { type: 'find' },
    { type: 'call_webhook', url: 'https://example.com/leads' },
    { type: 'post_to_slack', channel: { name: 'sales' }, message: 'A new lead is here' },
    { type: 'wait' },
  ]);
  await expect(findButton(page, 'Save workflow')).toBeDisabled();
});

test('a step moves the same way by keyboard, by button and by dragging', async ({ open, page }) => {
  const target = 'Move here, after Find phone';
  const audience = () => findStepButton(page, steps.audience);

  await open(answerWorkflow(), workflowAddress);
  await audience().focus();
  await page.keyboard.press('Enter');
  await findButton(page, 'Move step').focus();
  await page.keyboard.press('Enter');
  await expect(findPanel(page, 'Move Add to ad audience')).toBeVisible();
  await expectAccessible(page);
  await findButton(page, target).focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByText('Add to ad audience moved. It now comes after Find phone.'),
  ).toBeAttached();
  await expect(audience()).toBeFocused();
  const byKeyboard = await saveAndRead(page);

  await open(answerWorkflow(), workflowAddress);
  await audience().click();
  await findButton(page, 'Move step').click();
  await findButton(page, target).click();
  const byButton = await saveAndRead(page);

  await open(answerWorkflow(), workflowAddress);
  await audience().hover();
  await page.mouse.down();
  await page.mouse.move(700, 480, { steps: 5 });
  const place = page.locator(`[data-accepts="${steps.fork}:no:1"]`).filter({ visible: true });
  const box = await place.boundingBox();
  if (box === null) {
    throw new Error('There is nowhere to drop the step.');
  }
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(findPanel(page, 'Add to ad audience')).toBeHidden();
  const byDragging = await saveAndRead(page);

  expect(readBranch(byKeyboard.definition, steps.fork)).toEqual({
    yes: ['send_to_hubspot'],
    no: ['find', 'add_to_audience', 'change_list'],
  });
  expect(byButton.definition).toEqual(byKeyboard.definition);
  expect(byDragging.definition).toEqual(byKeyboard.definition);
});

test('a panel takes the focus, and Escape gives it back', async ({ open, page }) => {
  await open(answerWorkflow(), workflowAddress);
  const step = findStepButton(page, steps.email);
  const panel = findPanel(page, 'Find work email');

  await step.focus();
  await page.keyboard.press('Enter');
  await expect(panel.getByRole('heading', { name: 'Find work email' })).toBeFocused();
  await panel.getByRole('combobox', { name: 'Take the name from' }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listbox')).toBeHidden();
  await expect(panel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(step).toBeFocused();

  const plus = findButton(page, 'Add a step after Find work email');
  await plus.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('searchbox', { name: 'Search steps' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(plus).toBeFocused();

  await step.click();
  await findButton(page, 'Move step').click();
  await page.keyboard.press('Escape');
  await expect(findPanel(page, 'Move Find work email')).toBeHidden();
  await expect(step).toBeFocused();
});

test('Alt and an arrow move a step one place at a time', async ({ open, page }) => {
  await open(answerWorkflow(), workflowAddress);
  const audience = findStepButton(page, steps.audience);

  await audience.focus();
  await page.keyboard.press('Alt+ArrowDown');
  await expect(
    page.getByText('Add to ad audience moved. It now comes after Send to HubSpot.'),
  ).toBeAttached();
  await expect(audience).toBeFocused();
  await page.keyboard.press('Alt+ArrowDown');
  await expect(
    page.getByText('Add to ad audience moved. It now comes first under No.'),
  ).toBeAttached();
  await expect(audience).toBeFocused();
  await page.keyboard.press('Alt+ArrowUp');
  await expect(audience).toBeFocused();
  await page.keyboard.press('Alt+ArrowUp');
  await expect(audience).toBeFocused();
  await expect(findButton(page, 'Save workflow')).toBeDisabled();
});

test('Escape stops a drag and nothing moves', async ({ open, page }) => {
  await open(answerWorkflow(), workflowAddress);

  await findStepButton(page, steps.audience).hover();
  await page.mouse.down();
  await page.mouse.move(700, 480, { steps: 5 });
  await expect(page.locator('[data-accepts]').first()).toBeAttached();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-accepts]')).toHaveCount(0);
  await page.mouse.up();
  await expect(findButton(page, 'Save workflow')).toBeDisabled();
});

test('a step is dragged out of the panel', async ({ open, page }) => {
  await open(answerWorkflow(), workflowAddress);
  await findButton(page, 'Add a step after Find work email').click();

  await findPanel(page, 'Add a step').getByRole('button', { name: 'Wait' }).hover();
  await page.mouse.down();
  await page.mouse.move(700, 600, { steps: 5 });
  const place = page.locator(`[data-accepts="${steps.fork}:no:2"]`).filter({ visible: true });
  const box = await place.boundingBox();
  if (box === null) {
    throw new Error('There is nowhere to drop the step.');
  }
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(findPanel(page, 'Wait')).toBeVisible();
  const saved = await saveAndRead(page);
  expect(readBranch(saved.definition, steps.fork).no).toEqual(['find', 'change_list', 'wait']);
});

test('an If / else takes in what follows it and gives it back', async ({ open, page }) => {
  await open(answerWorkflow(), workflowAddress);

  await addStep(page, 'If / else');
  const added = await saveAndRead(page);
  await keepSaved(added.definition);
  const [, fork] = added.definition.steps;
  expect(fork).toMatchObject({ type: 'if_else', yes: [{ id: steps.fork }], no: [] });

  await findPanel(page, 'If / else').getByRole('button', { name: 'Remove step' }).click();
  const removed = await saveAndRead(page);
  expect(removed.definition.steps).toEqual(definition.steps);
});

test('removing an If / else asks before it removes the steps under No', async ({ open, page }) => {
  await open(answerWorkflow(), `${workflowAddress}?step=${steps.fork}`);

  await findButton(page, 'Remove step').click();
  const question = page.getByRole('dialog', { name: 'Remove If / else?' });
  await expect(question).toContainText(
    'The steps under Yes stay. The 2 steps under No are removed.',
  );
  await expectAccessible(page);
  await question.getByRole('button', { name: 'Remove step' }).click();
  await expect(question).toBeHidden();
  const saved = await saveAndRead(page);
  expect(saved.definition.steps.map(({ type }) => type)).toEqual([
    'find',
    'add_to_audience',
    'send_to_hubspot',
  ]);
});

test('a rule is added, changed and removed', async ({ open, page }) => {
  await open(answerWorkflow(), `${workflowAddress}?step=${steps.fork}`);
  const panel = findPanel(page, 'If / else');

  await panel.getByRole('button', { name: 'Add rule' }).click();
  await expectAccessible(page);
  const added = await saveAndRead(page);
  await keepSaved(added.definition);
  expect(findStep(added.definition, steps.fork)).toMatchObject({ rules: { length: 3 } });

  await panel
    .getByRole('button', { name: /^Remove rule/u })
    .last()
    .click();
  const removed = await saveAndRead(page);
  expect(removed.definition).toEqual(definition);
});

test('a rule can ask whether HubSpot has the lead already', async ({ open, page }) => {
  await open(answerWorkflow(), `${workflowAddress}?step=${steps.fork}`);
  const panel = findPanel(page, 'If / else');

  await choose(page, panel.getByRole('combobox', { name: 'Rule 2, field' }), 'HubSpot');
  await choose(
    page,
    panel.getByRole('combobox', { name: 'Rule 2, compare' }),
    'has this lead already',
  );
  await expect(panel).toContainText('HubSpot is asked by work email');
  await expectAccessible(page);

  const saved = await saveAndRead(page);
  expect(findStep(saved.definition, steps.fork)).toMatchObject({
    rules: [
      { field: { kind: 'field', field: 'work_email' } },
      { field: { kind: 'hubspot' }, operator: 'is', value: { kind: 'state', state: 'known' } },
    ],
  });
});

test('a HubSpot rule says when an admin has to sign in once more', async ({ open, page }) => {
  const options = makeOptions();
  await open(
    answerWorkflow(
      makeWorkflow({
        definition: {
          ...definition,
          steps: [
            {
              id: steps.fork,
              type: 'if_else',
              join: 'and',
              rules: [
                {
                  id: steps.email,
                  field: { kind: 'hubspot' },
                  operator: 'is',
                  value: { kind: 'state', state: 'known' },
                },
              ],
              yes: [],
              no: [],
            },
          ],
        },
      }),
      makeOptions({
        accounts: {
          ...options.accounts,
          hubspot: { ...options.accounts.hubspot, readsCompanies: false },
        },
      }),
    ),
    `${workflowAddress}?step=${steps.fork}`,
  );
  const panel = findPanel(page, 'If / else');
  await expect(panel).toContainText('An admin has to sign in to HubSpot once more');
  await expect(panel.getByRole('link', { name: 'Sign in to HubSpot again' })).toBeVisible();
  await expectAccessible(page);
});

test('somebody else saved first, so nothing is lost without a question', async ({ open, page }) => {
  await open(
    {
      ...answerWorkflow(),
      [`PUT ${workflowAddress}`]: {
        status: 409,
        body: { error: 'Somebody else saved this workflow.', code: 'changed' },
      },
    },
    workflowAddress,
  );
  await addStep(page, 'Wait');
  await findButton(page, 'Save workflow').click();

  const question = page.getByRole('dialog', { name: 'Someone else saved this workflow' });
  await expect(question).toBeVisible();
  await expectAccessible(page);
  await question.getByRole('button', { name: 'Keep editing' }).click();
  await expect(
    page.getByRole('button', { name: /^Wait/u }).filter({ visible: true }),
  ).toBeVisible();

  await keepSaved({ ...definition, steps: definition.steps.slice(0, 1) }, 5);
  await findButton(page, 'Save workflow').click();
  await question.getByRole('button', { name: 'Load the new version' }).click();
  await expect(question).toBeHidden();
  await expect(page.getByRole('button', { name: /^Wait/u })).toHaveCount(0);
  await expect(findButton(page, 'Save workflow')).toBeDisabled();
});

test('leaving asks only when something changed', async ({ open, page }) => {
  await open({ ...answerWorkflow(), ...answerWorkflows() }, workflowAddress);
  const crumb = page.getByRole('main').getByRole('link', { name: 'Workflows' });

  await addStep(page, 'Wait');
  await crumb.filter({ visible: true }).click();
  const question = page.getByRole('dialog', { name: 'Discard your changes?' });
  await question.getByRole('button', { name: 'Keep editing' }).click();
  await expect(question).toBeHidden();
  await expect(page).toHaveURL(new RegExp(workflowAddress, 'u'));

  await findButton(page, 'Discard changes').click();
  await question.getByRole('button', { name: 'Discard changes' }).click();
  await expect(question).toBeHidden();
  await crumb.filter({ visible: true }).click();
  await expect(page).toHaveURL('/workflows');
});

test('the question stays on a slow connection', async ({ open, page }) => {
  await open({ ...answerWorkflow(), ...answerWorkflows() }, workflowAddress);
  const asked: string[] = [];
  await page.route(/\.data(?:\?|$)/u, async (route) => {
    asked.push(route.request().url());
    await new Promise((resolve) => {
      setTimeout(resolve, 1500);
    });
    await route.continue();
  });

  await addStep(page, 'Wait');
  const crumb = page.getByRole('main').getByRole('link', { name: 'Workflows' });
  await crumb.filter({ visible: true }).click();
  const question = page.getByRole('dialog', { name: 'Discard your changes?' });
  await expect(question).toBeVisible();
  expect(asked).toEqual([]);
  await question.getByRole('button', { name: 'Discard changes' }).click();
  await expect(page).toHaveURL('/workflows');
});

test('turning on lists what is missing and opens the first of it', async ({ open, page }) => {
  const options = makeOptions({
    accounts: {
      hubspot: { state: 'not_connected', name: null, since: null, readsCompanies: false },
      slack: { state: 'connected', name: 'Kestrel', since: null },
    },
  });
  await open(
    {
      ...answerWorkflow(makeWorkflow({ enabled: false }), options),
      [`PATCH ${workflowAddress}`]: {
        status: 422,
        body: {
          error: 'This workflow cannot be turned on yet.',
          problems: [
            {
              stepId: steps.hubspot,
              field: 'account',
              blocks: 'use',
              message: "HubSpot isn't connected",
            },
          ],
        },
      },
    },
    workflowAddress,
  );
  const control = page
    .getByRole('switch', { name: 'Enrich and route new leads in use' })
    .filter({ visible: true });

  await control.press('Space');
  await expect(page.getByRole('alert')).toContainText("This workflow can't be turned on yet.");
  await expect(page.getByRole('alert')).toContainText("Send to HubSpot: HubSpot isn't connected");
  await expect(findPanel(page, 'Send to HubSpot')).toBeVisible();
  await expect(control).not.toBeChecked();
  await expectAccessible(page);
});

test('the name changes in place, and the workflow is deleted after a question', async ({
  open,
  page,
}) => {
  await open(
    {
      ...answerWorkflow(),
      ...answerWorkflows(),
      [`PATCH ${workflowAddress}`]: {
        body: { name: 'Route new leads', enabled: true, onTheirWay: 0 },
      },
      [`DELETE ${workflowAddress}`]: { body: {} },
    },
    workflowAddress,
  );

  await page.getByRole('heading', { level: 1 }).getByRole('button').click();
  const field = page.getByRole('textbox', { name: 'Workflow name' });
  await field.fill('Route new leads');
  await expectAccessible(page);
  await field.press('Enter');
  await expect(field).toBeHidden();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect
    .poll(async () => (await readRequests(`PATCH ${workflowAddress}`)).at(-1)?.body)
    .toEqual({ name: 'Route new leads' });

  await findButton(page, 'More actions').click();
  await page.getByRole('menuitem', { name: 'Delete workflow' }).click();
  const question = page.getByRole('dialog', { name: /^Delete /u });
  await expect(question).toContainText('Leads on their way stop where they are.');
  await expectAccessible(page);
  await question.getByRole('button', { name: 'Delete workflow' }).click();
  await expect(page).toHaveURL('/workflows');
  expect(await readRequests(`DELETE ${workflowAddress}`)).toHaveLength(1);
});

test('steps that are not set up on the server say so', async ({ open, page }) => {
  const missing = { state: 'not_set_up', name: null, since: null } as const;
  await open(
    answerWorkflow(
      makeWorkflow(),
      makeOptions({
        accounts: { hubspot: { ...missing, readsCompanies: false }, slack: missing },
        ads: { state: 'not_set_up' },
        webhooks: { setUp: false, allowsPrivate: false, signingSecret: null },
      }),
    ),
    workflowAddress,
  );
  await findButton(page, 'Add a step after Find work email').click();

  const panel = findPanel(page, 'Add a step');
  for (const name of ['Add to ad audience', 'Send to HubSpot', 'Post to Slack', 'Call a webhook']) {
    const choice = panel.getByRole('button', { name });
    await expect(choice).toBeDisabled();
    await expect(choice).toContainText('Not set up on this server');
  }
  await expect(panel.getByRole('button', { name: 'Add to list' })).toBeEnabled();
  await expectAccessible(page);
});
