import type { LatestSignal, Lead, LeadDetail } from '@swift-wing/shared';
import { exampleLeads, idOf, leadCount } from './example-leads.ts';
import { answerList, listAddress, listName, makeHead } from './example-lists.ts';
import { activePlace, expect, expectAccessible, phone, test, wide } from './open-leads.ts';

const hitId = idOf(9, 1);

function makeSignal(minutesAgo: number): LatestSignal {
  return {
    hitId,
    happenedAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
    facts: { kind: 'page_viewed', path: '/pricing', title: 'Pricing', times: 1, withinDays: 7 },
  };
}

function answerSignals() {
  const leads = exampleLeads.map((lead, index): Lead =>
    index === 1 ? { ...lead, latestSignal: makeSignal(9) } : lead,
  );
  return answerList(makeHead({ signalLeadCount: 41, runBar: null }), leads);
}

test('shows what a company did last, and opens it with the keyboard and the mouse', async ({
  open,
  page,
}) => {
  await page.setViewportSize(wide);
  await open(answerSignals(), listAddress);
  const grid = page.getByRole('grid', { name: listName });
  await expect(grid).toHaveAttribute('aria-colcount', '8');
  await expect(page.getByRole('columnheader', { name: 'Latest signal 41 of 120' })).toBeVisible();
  const signal = page.getByRole('link', { name: 'Viewed Pricing, 9 min ago' });
  await expect(signal).toBeVisible();
  await expect(signal).toHaveAttribute('href', `/signals/hits/${hitId}`);
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Sort' }).focus();
  await page.keyboard.press('Tab');
  for (const key of ['ArrowDown', 'End']) {
    await page.keyboard.press(key);
  }
  expect(await activePlace(page)).toBe('3:8');
  await page.keyboard.press('ArrowLeft');
  expect(await activePlace(page)).toBe('3:7');
  await page.keyboard.press('Enter');
  await page.waitForURL(`**/signals/hits/${hitId}`);
  await page.goBack();
  await signal.click();
  await page.waitForURL(`**/signals/hits/${hitId}`);
});

test('a list without signals has no column for them', async ({ open, page }) => {
  await page.setViewportSize(wide);
  await open(answerList(makeHead()), listAddress);
  await expect(page.getByRole('columnheader', { name: 'Credits' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: /Latest signal/u })).toHaveCount(0);
});

test('a phone shows the latest signal with the lead', async ({ open, page }) => {
  await page.setViewportSize(phone);
  const [first] = exampleLeads;
  if (first === undefined) {
    throw new Error('The first lead is missing');
  }
  const detail: LeadDetail = {
    lead: { ...first, latestSignal: makeSignal(9) },
    leadCount,
    lookups: [],
  };
  const answers = { [`GET ${listAddress}/rows/${first.id}`]: { body: detail } };
  await open({ ...answerSignals(), ...answers }, `${listAddress}/leads/${first.id}`);
  await expect(page.getByRole('link', { name: 'Viewed Pricing, 9 min ago' })).toBeVisible();
  await expectAccessible(page);
});
