import { adCountryRules } from '@swift-wing/shared';
import { findWcagViolations } from '../wcag-violations.ts';
import { expect, phone, test, wide } from './open-ads.ts';

test('the rules open in a new tab, and the form keeps what was typed', async ({
  page,
  openScenario,
}) => {
  await page.setViewportSize(phone);
  const { listIds } = await openScenario({ accounts: ['meta'] });
  await page.goto(`/ads/new?list=${listIds['Freight buyers']}`);
  const name = page.getByRole('textbox', { name: 'Audience name' });
  await name.fill('Spring launch');
  const opened = page.waitForEvent('popup');
  await page.getByRole('link', { name: 'Why these rules? (opens in a new tab)' }).press('Enter');
  const rules = await opened;
  await expect(rules.getByRole('heading', { level: 1, name: 'Why these rules?' })).toBeVisible();
  await expect(rules.getByRole('heading', { level: 2 })).toHaveCount(adCountryRules.length);
  await expect(name).toHaveValue('Spring launch');
});

test('a list names its audiences before it is deleted, and they say it is gone', async ({
  page,
  openScenario,
}) => {
  await page.setViewportSize(wide);
  const { audienceIds, listIds } = await openScenario({ hasAudiences: true });
  await page.goto(`/lists/${listIds['Freight buyers']}/delete`);
  const dialog = page.getByRole('dialog', { name: 'Delete Freight buyers?' });
  await expect(dialog).toContainText(
    'The audience Freight buyers stops updating. It adds nobody, and still takes out people who may not be sent any more. After 30 days, everybody from this list is taken out of it.',
  );
  expect(await findWcagViolations(page)).toEqual([]);
  await dialog.getByRole('button', { name: 'Delete list' }).click();
  await expect(page).toHaveURL('/lists');

  await page.goto(`/ads/${audienceIds['Freight buyers']}`);
  await expect(page.getByText('Freight buyers, deleted')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sync now' })).toBeDisabled();
  await expect(page.getByRole('heading', { name: '242 leads are left out at Meta' })).toBeVisible();
});
