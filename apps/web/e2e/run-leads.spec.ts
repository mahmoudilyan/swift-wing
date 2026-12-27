import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { importLeads } from './import-leads.ts';
import { signedInState } from './signed-in-state.ts';
import { findWcagViolations } from './wcag-violations.ts';

test.use({ storageState: signedInState, viewport: { width: 1440, height: 900 } });

const leads = [
  'Name,Company',
  'Ada Moss,kestrel.example',
  'Ben Hart,miss.example',
  'Cleo Ruiz,broken.example',
  'Dan Webb,osprey.example',
].join('\n');

const findRow = (page: Page, name: string) => page.getByRole('row').filter({ hasText: name });

test('finds the work emails of a list and shows what the run used', async ({ page }, {
  testId,
}) => {
  test.slow();
  const name = `Outbound ${testId}`;
  await importLeads(page, { content: leads, name });
  await expect(page.getByRole('grid', { name })).toHaveAttribute('aria-rowcount', '5');

  await page.getByRole('link', { name: 'Add enrichment column' }).click();
  await expect(page.getByRole('heading', { name: 'Add enrichment column' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Work email' })).toBeChecked();
  for (const input of ['Name', 'Company']) {
    await page.getByRole('combobox', { name: `Take the ${input.toLowerCase()} from` }).click();
    await page.getByRole('option', { name: input }).click();
  }
  await page.getByRole('button', { name: 'Add column' }).click();

  await expect(page.getByRole('heading', { name: 'Run Work email' })).toBeFocused();
  await expect(page.getByText('4 will run.')).toBeVisible();
  expect(await findWcagViolations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Run 4 leads' }).click();

  const bar = page.getByRole('region', { name: 'Run', exact: true });
  await expect(bar.getByRole('status')).toBeFocused();
  await expect(findRow(page, 'Ada Moss')).toContainText('@kestrel.example');
  await expect(findRow(page, 'Dan Webb')).toContainText('@osprey.example');
  await expect(findRow(page, 'Ben Hart')).toContainText('No match');
  await expect(findRow(page, 'Cleo Ruiz')).toContainText('Failed');
  await expect(bar).toContainText('Finished');
  await expect(bar).toContainText('4 of 4 leads');
  await expect(bar).toContainText('2 found');
  await expect(bar).toContainText('1 no match');
  await expect(bar).toContainText('1 failed');
  await expect(bar).toContainText(/\d+ credits used/u);
  await expect(page.getByRole('columnheader', { name: 'Work email' })).toContainText('2 found');
  expect(await findWcagViolations(page)).toEqual([]);

  await findRow(page, 'Ada Moss').getByRole('gridcell').nth(2).click();
  const inspector = page.getByRole('complementary').filter({ hasText: 'Work email, lead 1' });
  await expect(inspector).toContainText('kestrel.example');
  await expect(inspector).toContainText(/Total\d+ credits?/u);

  await page.getByRole('link', { name: 'Run history' }).click();
  await page.getByRole('row').filter({ hasText: name }).first().getByRole('link').click();
  const run = page.getByRole('complementary', { name: 'Work email' });
  await expect(run).toContainText('Results for 4 leads');
  await expect(run).toContainText('Found2');
  await run.getByRole('link', { name: 'Open list' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
});
