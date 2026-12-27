import { findOverflow } from '../find-overflow.ts';
import { findWcagViolations } from '../wcag-violations.ts';
import { expect, findNotice, phone, test, wide } from './open-billing.ts';

test('saves the name, the limits and the emails', async ({ page, openScenario }) => {
  await openScenario({ name: 'growth' });
  await page.goto('/settings');
  await expect(page.getByText(/^They go to ines@/)).toBeVisible();
  const name = page.getByRole('textbox', { name: 'Workspace name' });
  const run = page.getByRole('textbox', { name: 'Credits for one run' });
  const lead = page.getByRole('textbox', { name: 'Credits for one lead' });
  const finished = page.getByRole('checkbox', { name: 'A run finishes' });
  const save = page.getByRole('button', { name: 'Save changes' });

  await run.fill('');
  await save.click();
  await expect(run).toBeFocused();
  await expect(run).toHaveAccessibleDescription('Enter a whole number from 1 to 1,000,000.');
  await expect(findNotice(page)).toBeEmpty();

  await name.fill('Kestrel Labs');
  await run.fill('300');
  await lead.fill('');
  await finished.press('Space');
  await save.press('Enter');
  await expect(findNotice(page)).toHaveText('Saved');
  await expect(save).toBeFocused();

  await page.reload();
  await expect(name).toHaveValue('Kestrel Labs');
  await expect(run).toHaveValue('300');
  await expect(lead).toHaveValue('');
  await expect(finished).toBeChecked();
  await page.setViewportSize(phone);
  await page.goto('/more');
  await expect(page.getByRole('heading', { level: 1, name: 'Kestrel Labs' })).toBeVisible();
});

test('a change is saved after the computer slept and the session has to be renewed', async ({
  context,
  page,
  openScenario,
}) => {
  await openScenario({ name: 'growth' });
  await page.goto('/settings');
  await page.getByRole('textbox', { name: 'Workspace name' }).fill('Kestrel Labs');
  await page.clock.setSystemTime(Date.now() + 120_000);
  await context.clearCookies({ name: /^__session/ });

  await page.getByRole('button', { name: 'Save changes' }).press('Enter');

  await expect(findNotice(page)).toHaveText('Saved');
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Workspace name' })).toHaveValue('Kestrel Labs');
});

test('a phone saves with the bar at the bottom', async ({ page, openScenario }) => {
  await openScenario({ name: 'free' });
  await page.setViewportSize(phone);
  await page.goto('/settings');
  await page.getByRole('checkbox', { name: 'A run pauses' }).uncheck();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(findNotice(page)).toHaveText('Saved');
});

test('deletes the workspace by its name and restores it', async ({ page, openScenario }) => {
  await openScenario({ name: 'growth' });
  await page.goto('/settings');
  await page.getByRole('link', { name: 'Delete workspace' }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Delete Kestrel Robotics?' });
  await expect(dialog).toContainText('Growth ends on 31 December and is not charged again.');
  await expect(dialog).toContainText('You can restore the workspace until 19 January.');
  const confirm = dialog.getByRole('textbox', { name: 'Type Kestrel Robotics to confirm' });
  const remove = dialog.getByRole('button', { name: 'Delete workspace' });
  await expect(confirm).toBeFocused();
  await page.keyboard.type('kestrel robotics');
  await expect(remove).toBeDisabled();
  await confirm.fill('Kestrel Robotics ');
  await page.keyboard.press('Enter');

  await expect(page).toHaveURL('/workspace-deleted');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Kestrel Robotics was deleted' }),
  ).toBeVisible();
  await expect(
    page.getByText('It was deleted on 20 December. You can restore it until 19 January.'),
  ).toBeVisible();
  for (const size of [phone, wide]) {
    await page.setViewportSize(size);
    expect(await findWcagViolations(page)).toEqual([]);
  }
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await findOverflow(page)).toBe(0);
  await page.setViewportSize(wide);
  for (const address of ['/lists', '/settings/plan']) {
    await page.goto(address);
    await expect(page).toHaveURL('/workspace-deleted');
  }

  await page.getByRole('button', { name: 'Restore workspace' }).click();
  await expect(page).toHaveURL('/lists');
  await expect(findNotice(page)).toHaveText(
    'Kestrel Robotics is back.Turn your workflows on again when you are ready.',
  );
  await page.goto('/workspace-deleted');
  await expect(page).toHaveURL('/lists');
  await page.goto('/settings/plan');
  await expect(page.getByRole('button', { name: 'Cancel plan' })).toBeVisible();
});
