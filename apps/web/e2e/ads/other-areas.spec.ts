import { findWcagViolations } from '../wcag-violations.ts';
import { expect, test, wide } from './open-ads.ts';

test('missing emails lead to the panel that finds them', async ({ page, openScenario }) => {
  await page.setViewportSize(wide);
  const { audienceIds, listIds } = await openScenario({ hasAudiences: true });
  const newAudience = `/ads/new?list=${listIds['Food producers, DACH']}`;
  await page.goto(newAudience);
  await page.getByRole('link', { name: 'Find emails first' }).click();
  await expect(page).toHaveURL(`/lists/${listIds['Food producers, DACH']}/add-column`);
  const panel = page.getByRole('complementary');
  await expect(panel.getByRole('heading', { name: 'Add enrichment column' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Work email' })).toBeVisible();

  await page.goto(`/ads/${audienceIds['Freight buyers']}`);
  await page.getByRole('link', { name: 'Find 242 emails' }).click();
  await expect(page).toHaveURL(new RegExp(`/lists/${listIds['Freight buyers']}/`));
  await expect(page.getByRole('complementary').getByRole('heading', { level: 2 })).toBeVisible();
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
    'The audience Freight buyers stops updating. It adds nobody, and still takes out people who may not be sent any more.',
  );
  expect(await findWcagViolations(page)).toEqual([]);
  await dialog.getByRole('button', { name: 'Delete list' }).click();
  await expect(page).toHaveURL('/lists');

  await page.goto(`/ads/${audienceIds['Freight buyers']}`);
  await expect(page.getByText('Freight buyers, deleted')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sync now' })).toBeDisabled();
});
