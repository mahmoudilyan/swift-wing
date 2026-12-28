import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { importLeads } from './import-leads.ts';
import { expect, openVisit, sendForm, test } from './open-website.ts';
import { findWcagViolations } from './wcag-violations.ts';

const { E2E_API_PORT = '4318' } = process.env;

test.use({ viewport: { width: 1440, height: 900 } });

type NewSignal = { address: string; domain: string; list: string; name: string };

async function startSignal(page: Page, { address, domain, list, name }: NewSignal) {
  const main = page.getByRole('main');
  await page.goto(address);
  await main.getByRole('combobox', { name: 'Website' }).click();
  await page.getByRole('option', { name: domain }).click();
  await main.getByRole('combobox', { name: 'Add the company to' }).click();
  await page.getByRole('option', { name: list }).click();
  await main.getByRole('textbox', { name: 'Signal name' }).fill(name);
}

async function finishSignal(page: Page, name: string) {
  await page.getByRole('main').getByRole('button', { name: 'Start tracking' }).click();
  await expect(page).toHaveURL('/signals/tracked');
  await expect(page.getByRole('switch', { name: `${name} in use` })).toBeChecked();
}

test('a visit and a sent form become signals, and their action runs', async ({
  browser,
  page,
  request,
  website,
}, { testId }) => {
  test.slow();
  const { domain } = website;
  const company = `noor-${randomUUID().slice(0, 8)}.example`;
  const visitor = { name: 'Huda Nasser', email: `huda@${company}` };
  const siteId = website.address.split('/').at(-1);
  const list = `Visitors ${testId}`;
  const pricing = `Pricing ${testId}`;
  const forms = `Forms ${testId}`;
  const main = page.getByRole('main');
  await importLeads(page, { name: list, content: 'Name,Company\nAda Moss,Kestrel\n' });

  await startSignal(page, { address: '/signals/new/page', domain, list, name: pricing });
  await main.getByRole('textbox', { name: 'Page address contains' }).fill('/pricing');
  await main.getByRole('textbox', { name: 'Visits at least' }).fill('1');
  await finishSignal(page, pricing);

  await startSignal(page, { address: '/signals/new/form', domain, list, name: forms });
  await main.getByRole('checkbox', { name: 'Read the work email from sent forms' }).check();
  await main.getByRole('checkbox', { name: 'Find phone' }).check();
  await finishSignal(page, forms);

  const visit = await openVisit(browser, website);
  await expect.poll(() => visit.messages.length).toBe(1);
  await sendForm(visit.page, visitor.email, visitor.name);
  await expect.poll(() => visit.messages.join()).toContain(visitor.email);
  expect(visit.messages.every((message) => message.startsWith('204 '))).toBe(true);
  await visit.context.close();

  const rows = page.getByRole('row').filter({ hasText: company });
  await expect(async () => {
    const ended = await request.post(`http://127.0.0.1:${E2E_API_PORT}/test/end-visits`, {
      data: { siteId },
    });
    expect(ended.status()).toBe(204);
    await page.goto(`/signals?q=${company}`);
    await expect(rows).toHaveCount(2, { timeout: 3000 });
  }).toPass({ timeout: 60_000 });
  await expect(rows.filter({ hasText: 'Viewed Pricing' })).toContainText('Nothing, only watching');
  const sent = rows.filter({ hasText: 'Sent a form on /pricing' });
  await expect(sent).toContainText(/Found a phone|No phone found/, { timeout: 30_000 });
  expect(await findWcagViolations(page)).toEqual([]);

  await sent.getByRole('link', { name: company }).click();
  const story = page.getByRole('complementary', { name: company });
  await expect(story).toContainText(visitor.email);
  await expect(story.getByRole('link', { name: forms })).toBeVisible();
  await story.getByRole('link', { name: 'Open in list' }).click();
  await expect(page.getByRole('heading', { level: 1, name: list })).toBeVisible();
  const lead = page.getByRole('row').filter({ hasText: visitor.name });
  await expect(lead).toHaveCount(1);
  await expect(lead).toContainText(visitor.email);

  await page.goto(`${new URL(page.url()).pathname.split('/leads/', 1).join('')}/delete`);
  const dialog = page.getByRole('dialog', { name: `Delete ${list}?` });
  await expect(dialog).toContainText(
    `2 signals use this list and need another one: ${forms} and ${pricing}.`,
  );
  await dialog.getByRole('button', { name: 'Delete list' }).click();
  await expect(page).toHaveURL('/lists');
  await page.goto('/signals/tracked');
  for (const name of [forms, pricing]) {
    await expect(page.getByRole('row').filter({ hasText: name })).toContainText(
      'The list was deleted',
    );
  }
});
