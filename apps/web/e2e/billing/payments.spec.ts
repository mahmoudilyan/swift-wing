import { completeCheckout, deliverEvents, setStripe, settleCheckout } from './billing-api.ts';
import { expect, findNotice, test, waitForStripe } from './open-billing.ts';

test('buys credits with the saved card by keyboard', async ({ page, openScenario }) => {
  await openScenario({ name: 'growth' });
  await page.goto('/settings/plan');
  const opener = page.getByRole('link', { name: 'Buy credits' });
  await opener.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Buy credits' });
  await expect(dialog.getByRole('radio', { name: '5,000 credits' })).toBeFocused();
  await expect(dialog).toContainText('Left after paying9,347 credits');

  await page.keyboard.press('ArrowUp');
  await expect(dialog.getByRole('button', { name: 'Pay $18' })).toBeVisible();
  await expect(dialog).toContainText('Left after paying5,347 credits');
  await page.keyboard.press('Enter');

  await expect(findNotice(page)).toHaveText(/^1,000 credits added/);
  await expect(page).toHaveURL('/settings/plan');
  await expect(page.getByText('5,347 left', { exact: true })).toBeVisible();
  await expect(page.getByText('1,000 of the credits left were bought.')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toContainText('5,347 credits left');
  await expect(opener).toBeFocused();
  await expect(page.getByRole('row', { name: /1,000 more credits/ })).toHaveCount(3);

  await opener.press('Enter');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(findNotice(page)).toBeEmpty();
});

test('a declined card keeps the dialog open, and another card pays', async ({
  page,
  openScenario,
}) => {
  await openScenario({ name: 'growth', card: 'declined' });
  await page.goto('/settings/plan/buy');
  await page.getByRole('button', { name: 'Pay $90' }).click();
  await expect(page.getByRole('alert')).toHaveText('Your card was declined. Use another card.');
  await page.getByRole('button', { name: 'Use another card' }).click();

  const checkout = await completeCheckout(await waitForStripe(page, 'checkout.stripe.com'));
  await page.goto(checkout.address);
  await expect(findNotice(page)).toHaveText(/^5,000 credits added/);
  await expect(page).toHaveURL('/settings/plan');
  await expect(page.getByText('9,347 left', { exact: true })).toBeVisible();
});

test('a card that needs the bank goes on at Stripe', async ({ page, openScenario }) => {
  await openScenario({ name: 'growth', card: 'requires_action' });
  await page.goto('/settings/plan/buy');
  await page.getByRole('button', { name: 'Pay $90' }).click();
  await waitForStripe(page, 'invoice.stripe.com');

  await deliverEvents();
  await page.goto('/settings/plan');
  await expect(page.getByText('Your payment needs confirming')).toBeVisible();
  await page.getByRole('button', { name: 'Confirm payment' }).click();
  await waitForStripe(page, 'invoice.stripe.com');
});

test('a first plan is paid at Stripe, and a slow payment shows up by itself', async ({
  page,
  openScenario,
}) => {
  await openScenario({ name: 'free' });
  await page.goto('/settings/plan');
  await expect(page.getByText('You get 1,000 free credits a month.')).toBeVisible();
  await expect(page.getByText('No invoices yet.')).toBeVisible();
  await page.getByRole('link', { name: 'Choose Growth' }).click();
  const dialog = page.getByRole('dialog', { name: 'Choose Growth' });
  await expect(dialog).toContainText('Until 31 December$57.68');
  await dialog.getByRole('button', { name: 'Continue to payment' }).click();
  const plan = await completeCheckout(await waitForStripe(page, 'checkout.stripe.com'));
  await page.goto(plan.address);
  await expect(findNotice(page)).toHaveText(/^You are on Growth/);

  await page.goto('/settings/plan/buy');
  await page.getByRole('button', { name: 'Use another card' }).click();
  const slow = await completeCheckout(await waitForStripe(page, 'checkout.stripe.com'), true);
  await page.goto(slow.address);
  await expect(findNotice(page)).toHaveText(/^Your payment is on its way/);
  await settleCheckout(slow.id);
  await expect(findNotice(page)).toHaveText(/^5,000 credits added/, { timeout: 15_000 });
});

test('goes to a bigger plan today, to a smaller one next month, and back', async ({
  page,
  openScenario,
}) => {
  await openScenario({ name: 'growth' });
  await page.goto('/settings/plan/change/scale');
  const bigger = page.getByRole('dialog', { name: 'Change to Scale' });
  await expect(bigger).toContainText('Until 31 December$96.77Credits added now11,612');
  await bigger.getByRole('button', { name: 'Pay $96.77' }).click();
  await expect(findNotice(page)).toHaveText(/^You are on Scale/);
  await expect(page.getByText('5,653 of 21,612 used')).toBeVisible();
  await expect(page.getByText('40,000 more arrive on 1 January.')).toBeVisible();
  await expect(page.getByRole('row', { name: /Growth to Scale, December/ })).toBeVisible();

  await page.getByRole('link', { name: 'Change to Starter' }).click();
  const smaller = page.getByRole('dialog', { name: 'Change to Starter' });
  await expect(smaller).toContainText('You keep Scale until 31 December');
  await smaller.getByRole('button', { name: 'Change to Starter' }).click();
  await expect(findNotice(page)).toHaveText('Starter starts on 1 January');
  const plans = page.getByRole('region', { name: 'Plans' });
  await expect(plans.getByRole('row', { name: /^Starter/ })).toContainText('Starts 1 January');

  await page.getByRole('button', { name: 'Keep Scale' }).click();
  await expect(findNotice(page)).toHaveText('You keep Scale');
  await expect(plans.getByRole('row', { name: /^Scale/ })).toContainText('Your plan');
  for (const planKey of ['scale', 'unknown']) {
    await page.goto(`/settings/plan/change/${planKey}`);
    await expect(page).toHaveURL('/settings/plan');
  }
});

test('changes the card, cancels and opens invoices at Stripe', async ({ page, openScenario }) => {
  await openScenario({ name: 'growth' });
  for (const name of ['Change card', 'Cancel plan']) {
    await page.goto('/settings/plan');
    await page.getByRole('button', { name }).click();
    await waitForStripe(page, 'billing.stripe.com');
  }

  await page.goto('/settings/plan');
  const download = page.getByRole('link', { name: 'Download the invoice of 1 Dec 2026' });
  const answer = await page.request.get((await download.getAttribute('href')) ?? '', {
    maxRedirects: 0,
  });
  expect(answer.status()).toBe(302);
  expect(new URL(answer.headers()['location'] ?? '').host).toBe('pay.stripe.com');
  await page.goto('/settings/plan/invoices/0193b4c0-0000-7000-8000-000000000000');
  await expect(findNotice(page)).toHaveText(/^We could not open this invoice/);
});

test('says when nothing was charged because Stripe is down', async ({ page, openScenario }) => {
  await openScenario({ name: 'growth' });
  await page.goto('/settings/plan/buy');
  const pay = page.getByRole('button', { name: 'Pay $90' });
  await expect(pay).toBeVisible();
  await setStripe(true);
  await pay.click();
  await expect(page.getByRole('alert')).toHaveText(
    'We could not reach our payment provider. You were not charged.',
    { timeout: 20_000 },
  );
  await setStripe(false);
  await pay.click();
  await expect(findNotice(page)).toHaveText(/^5,000 credits added/);
});

test('shows a month without credits', async ({ page, openScenario }) => {
  await openScenario({ name: 'out-of-credits' });
  await page.goto('/settings/plan');
  await expect(page.getByText('0 left', { exact: true })).toBeVisible();
  await expect(page.getByText(/^Runs and workflows wait/)).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toContainText('No credits left');
});

test('asks to fix a payment that failed', async ({ page, openScenario }) => {
  await openScenario({ name: 'payment-failed' });
  await page.goto('/settings/plan');
  await expect(page.getByText('Your last payment did not go through')).toBeVisible();
  await expect(page.getByText("Growth's December credits arrive once it does.")).toBeVisible();
  await expect(page.getByText('0 of 1,000 used')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Change to Scale' })).toBeDisabled();
  await page.getByRole('button', { name: 'Fix payment' }).click();
  await waitForStripe(page, 'invoice.stripe.com');
});

test('the webhook passes on events and refuses everything else', async ({ page, openScenario }) => {
  await openScenario({ name: 'growth' });
  await page.goto('/settings/plan/buy');
  await page.getByRole('button', { name: 'Pay $90' }).click();
  await expect(findNotice(page)).toHaveText(/^5,000 credits added/);
  const { statuses } = await deliverEvents();
  expect(statuses.length).toBeGreaterThan(0);
  expect(new Set(statuses)).toEqual(new Set([200]));

  expect((await page.request.get('/webhooks/stripe')).status()).toBe(405);
  expect((await page.request.delete('/webhooks/stripe')).status()).toBe(405);
  const forged = await page.request.post('/webhooks/stripe', {
    data: { id: 'evt_forged' },
    headers: { 'stripe-signature': 't=1,v1=00' },
  });
  expect(forged.status()).toBe(400);
});
