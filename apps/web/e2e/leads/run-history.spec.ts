import { changeAnswers, readRequests } from './example-api.ts';
import { answerRuns, exampleRuns, historyDay, listAddress } from './example-lists.ts';
import { expect, expectAccessible, phone, test } from './open-leads.ts';

test('lists the runs and opens one beside them', async ({ page, open }) => {
  await page.clock.setFixedTime(historyDay);
  await open(answerRuns(), '/runs');
  await expect(page.getByText('5 runs')).toBeVisible();
  await expect(page.getByRole('row').nth(2)).toHaveText(
    '22 Dec, 11:32Clinic owners, north westPhonePaused64 of 12031',
  );
  await expectAccessible(page);

  await page.getByRole('link', { name: '23 Dec, 16:05' }).click();
  const panel = page.getByRole('complementary', { name: 'Work email' });
  await expect(panel.getByRole('heading', { name: 'Work email' })).toBeFocused();
  await expect(panel).toContainText('Clinic owners, north west. 23 Dec, 16:05');
  await expect(panel.getByRole('region', { name: 'Results for 120 leads' })).toContainText(
    'Found96No match16Failed8',
  );
  await expect(panel.getByRole('region', { name: 'Credits' })).toContainText(
    'Spent58.7 creditsFor each email found0.6 creditsSpending limit80 credits',
  );
  await expect(panel.getByRole('link', { name: 'Open list' })).toHaveAttribute('href', listAddress);
  await expect(page.getByRole('link', { name: '23 Dec, 16:05' })).toHaveAttribute(
    'aria-current',
    'true',
  );
  await expectAccessible(page);

  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(page).toHaveURL('/runs');
  await expect(page.getByRole('link', { name: '23 Dec, 16:05' })).toBeFocused();
});

test('resumes a paused run from its panel', async ({ page, open }) => {
  const [, paused] = exampleRuns;
  const id = paused?.id ?? '';
  await open(answerRuns(), `/runs/${id}`);
  const running = { ...paused, status: 'running' };
  await changeAnswers({
    [`POST /runs/${id}/resume`]: { body: running },
    [`GET /runs/${id}`]: { body: running },
    'GET /runs': {
      body: { runs: exampleRuns.map((run) => (run.id === id ? running : run)), runCount: 5 },
    },
  });
  await page.getByRole('button', { name: 'Resume run' }).click();
  await expect(page.getByRole('button', { name: 'Pause run' })).toBeVisible();
  await expect(page.getByRole('row').nth(2)).toContainText('Running');
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await readRequests(`POST /runs/${id}/resume`)).toHaveLength(1);
});

test('says where to start when there is no run', async ({ page, open }) => {
  await open(answerRuns([]), '/runs');
  await expect(page.getByRole('heading', { name: 'No runs yet' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open lists' })).toHaveAttribute('href', '/lists');
  await expectAccessible(page);
  await page.setViewportSize(phone);
  await expectAccessible(page);
});
