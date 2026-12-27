import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { importLeads } from './import-leads.ts';
import { signedInState } from './signed-in-state.ts';
import { findWcagViolations } from './wcag-violations.ts';

test.use({ storageState: signedInState, viewport: { width: 1440, height: 900 } });

const findButton = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).filter({ visible: true });

async function choose(page: Page, field: string, option: string) {
  await page.getByRole('complementary').getByRole('combobox', { name: field }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

async function addStep(page: Page, place: string, name: string) {
  await findButton(page, place).click();
  await page.getByRole('complementary').getByRole('button', { name }).click();
  await expect(page.getByRole('searchbox', { name: 'Search steps' })).toHaveCount(0);
}

test('a workflow built here sends the chosen leads to another list', async ({ page }, {
  testId,
}) => {
  test.slow();
  const source = `Fair ${testId}`;
  const target = `Call ${testId}`;
  await importLeads(page, { content: 'Name,Company\nIvy Lane,Alder', name: target });
  await importLeads(page, {
    content: 'Name,Company\nAda Moss,Kestrel\nBen Hart,Osprey\nCleo Ruiz,Alder',
    name: source,
  });
  const listAddress = page.url();

  await page.goto('/workflows/new');
  await page.getByRole('button', { name: 'By hand' }).click();
  await choose(page, 'List', source);
  await addStep(page, 'Add a step after the start', 'Add to list');
  await choose(page, 'List', target);
  await findButton(page, 'Save workflow').click();
  await expect(page.getByText("Saved. Turn it on when you're ready.")).toBeVisible();
  const workflowAddress = page.url().replace(/\?.*$/u, '');

  const name = `Route ${testId}`;
  await page.getByRole('heading', { level: 1 }).getByRole('button').click();
  await page.getByRole('textbox', { name: 'Workflow name' }).fill(name);
  await page.keyboard.press('Enter');
  const control = page.getByRole('switch', { name: `${name} in use` }).filter({ visible: true });
  const [answer] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().endsWith('/workflows/commands') &&
        response.request().postData()?.includes('"switch"') === true,
    ),
    control.press('Space'),
  ]);
  expect(await answer.json()).toEqual({ value: { name, enabled: true, onTheirWay: 0 } });
  await page.goto(workflowAddress);
  await expect(control).toBeChecked();
  await expect(findButton(page, 'Save workflow')).toBeDisabled();

  await page.goto(listAddress);
  for (const lead of ['1 Select lead 1', '3 Select lead 3']) {
    await page.getByRole('gridcell', { name: lead, exact: true }).click();
  }
  await page.getByRole('button', { name: 'Send through a workflow' }).click();
  await page.getByRole('menuitem', { name }).click();
  await expect(page.getByText(`2 leads sent through ${name}`)).toBeVisible();

  await expect(async () => {
    await page.goto(workflowAddress);
    await expect(page.getByText('All leads through')).toBeVisible({ timeout: 1000 });
  }).toPass();
  await expect(
    page.getByRole('button', { name: /^Add to list\..*2 leads this month/u }),
  ).toBeVisible();
  expect(await findWcagViolations(page)).toEqual([]);

  await page.goto('/lists');
  await page.getByRole('main').getByRole('link', { name: target }).click();
  const leads = page.getByRole('rowheader');
  await expect(leads).toHaveCount(3);
  expect((await leads.allTextContents()).toSorted()).toEqual(['Ada Moss', 'Cleo Ruiz', 'Ivy Lane']);

  await page.getByRole('button', { name: 'List actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete list' }).click();
  await expect(page.getByRole('dialog', { name: `Delete ${target}?` })).toContainText(
    `The workflow ${name} uses this list and needs another one.`,
  );
});

test('the second of two people to save is asked first', async ({ context, page }, { testId }) => {
  const list = `Shared ${testId}`;
  await importLeads(page, { content: 'Name,Company\nAda Moss,Kestrel', name: list });
  await page.goto('/workflows/new');
  await page.getByRole('button', { name: 'By hand' }).click();
  await choose(page, 'List', list);
  await addStep(page, 'Add a step after the start', 'Wait');
  await findButton(page, 'Save workflow').click();
  await expect(page.getByText("Saved. Turn it on when you're ready.")).toBeVisible();

  const other = await context.newPage();
  await other.goto(page.url());
  await addStep(other, 'Add a step after Wait', 'If / else');
  await findButton(other, 'Save workflow').click();
  await expect(other.getByText('Saved.', { exact: true })).toBeVisible();

  await addStep(page, 'Add a step after the start', 'Wait');
  await findButton(page, 'Save workflow').click();
  const question = page.getByRole('dialog', { name: 'Someone else saved this workflow' });
  await question.getByRole('button', { name: 'Load the new version' }).click();
  await expect(question).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^If \/ else\./u })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Wait\./u })).toHaveCount(1);
});
