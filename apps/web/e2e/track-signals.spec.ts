import { expect, test } from '@playwright/test';
import { importLeads } from './import-leads.ts';
import { signedInState } from './signed-in-state.ts';
import { findWcagViolations } from './wcag-violations.ts';

test.use({ storageState: signedInState, viewport: { width: 1440, height: 900 } });

test('a signal about a tool is made, changed, switched off and deleted', async ({ page }, {
  testId,
}) => {
  test.slow();
  const list = `Stores ${testId}`;
  const signal = `Zid ${testId}`;
  const renamed = `Stores on ${signal}`;
  const main = page.getByRole('main');
  await importLeads(page, {
    name: list,
    content: 'Name,Company,Website\nSara Ali,Noor Store,noor.example\n',
  });

  await page.goto('/signals/new/tool');
  await main.getByRole('combobox', { name: 'Add a tool' }).fill('Zid');
  await page.getByRole('option', { name: /^Zid/ }).click();
  await main.getByRole('combobox', { name: /list/i }).first().click();
  await page.getByRole('option', { name: list }).click();
  await main.getByRole('textbox', { name: 'Signal name' }).fill(signal);
  await main.getByRole('button', { name: 'Start tracking' }).click();
  await expect(page).toHaveURL('/signals/tracked');
  const control = page.getByRole('switch', { name: `${signal} in use` });
  await expect(control).toBeChecked();
  expect(await findWcagViolations(page)).toEqual([]);

  await main.getByRole('link', { name: signal, exact: true }).click();
  await main.getByRole('textbox', { name: 'Signal name' }).fill(renamed);
  await main.getByRole('button', { name: 'Save' }).click();
  await expect(page).toHaveURL('/signals/tracked');
  const changed = page.getByRole('switch', { name: `${renamed} in use` });
  await expect(changed).toBeChecked();
  const saved = page.waitForResponse('**/signals/commands');
  await changed.press('Space');
  await expect(changed).not.toBeChecked();
  expect((await saved).ok()).toBe(true);
  await page.reload();
  await expect(changed).not.toBeChecked();

  await page.goto('/signals');
  await expect(page.getByRole('heading', { level: 1, name: 'Signals' })).toBeVisible();
  await page.goto('/signals/tracked');
  await main.getByRole('link', { name: renamed, exact: true }).click();
  await main.getByRole('button', { name: 'Delete signal' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete signal' }).click();
  await expect(page).toHaveURL('/signals/tracked');
  await expect(page.getByRole('switch', { name: `${renamed} in use` })).toHaveCount(0);
});

test('a signal about hiring is made with its words and its limit', async ({ page }, { testId }) => {
  test.slow();
  const list = `Hiring ${testId}`;
  const signal = `Sales roles ${testId}`;
  const main = page.getByRole('main');
  await importLeads(page, {
    name: list,
    content: 'Name,Company,Website\nSara Ali,Noor Store,noor.example\nOmar Said,Oud House,\n',
  });

  await page.goto('/signals/new');
  await main.getByRole('link', { name: /^Hires for a role/ }).click();
  await expect(page).toHaveURL('/signals/new/job');
  await main.getByRole('combobox', { name: 'List to watch' }).click();
  await page.getByRole('option', { name: list }).click();
  await expect(main.getByText('1 company is watched.')).toBeVisible();
  const words = main.getByLabel('Job titles or words').locator('visible=true').last();
  for (const text of ['Head of Sales', 'مدير مبيعات']) {
    await words.fill(text);
    await words.press('Enter');
  }
  await main.getByRole('combobox', { name: 'Where to look for the words' }).click();
  await page.getByRole('option', { name: 'In the job title or the text' }).click();
  await main.getByRole('textbox', { name: 'Credits a month' }).fill('2.5');
  await main.getByRole('textbox', { name: 'Signal name' }).fill(signal);
  expect(await findWcagViolations(page)).toEqual([]);
  await main.getByRole('button', { name: 'Start tracking' }).click();
  await expect(page).toHaveURL('/signals/tracked');
  await expect(page.getByRole('switch', { name: `${signal} in use` })).toBeChecked();

  await main.getByRole('link', { name: signal, exact: true }).click();
  await expect(main.getByRole('button', { name: 'Remove مدير مبيعات' })).toBeVisible();
  await expect(main.getByRole('textbox', { name: 'Credits a month' })).toHaveValue('2.5');
});

test('a signal about rounds is made for any round, then for large ones', async ({ page }, {
  testId,
}) => {
  test.slow();
  const list = `Rounds ${testId}`;
  const signal = `New rounds ${testId}`;
  const main = page.getByRole('main');
  await importLeads(page, {
    name: list,
    content: 'Name,Company,Website\nSara Ali,Noor Store,noor.example\n',
  });

  await page.goto('/signals/new');
  await main.getByRole('link', { name: /^Raises money/ }).click();
  await expect(page).toHaveURL('/signals/new/funding');
  await main.getByRole('combobox', { name: 'List to watch' }).click();
  await page.getByRole('option', { name: list }).click();
  await main.getByRole('textbox', { name: 'Signal name' }).fill(signal);
  await main.getByRole('button', { name: 'Start tracking' }).click();
  await expect(page).toHaveURL('/signals/tracked');
  await expect(page.getByRole('switch', { name: `${signal} in use` })).toBeChecked();

  await main.getByRole('link', { name: signal, exact: true }).click();
  await main.getByRole('combobox', { name: 'Which rounds' }).click();
  await page.getByRole('option', { name: 'From an amount up' }).click();
  const amount = main.getByRole('textbox', { name: 'Amount from US dollars' });
  await main.getByRole('button', { name: 'Save' }).click();
  await expect(main.getByText('Enter an amount in US dollars.')).toBeVisible();
  await amount.fill('10000000');
  expect(await findWcagViolations(page)).toEqual([]);
  await main.getByRole('button', { name: 'Save' }).click();
  await expect(page).toHaveURL('/signals/tracked');
  await main.getByRole('link', { name: signal, exact: true }).click();
  await expect(amount).toHaveValue('10,000,000');
});
