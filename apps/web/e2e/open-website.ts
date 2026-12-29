import { randomUUID } from 'node:crypto';
import { expect, test as base } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { signedInState } from './signed-in-state.ts';

export const newAddress = '/settings/website-script/new';

export type Website = { domain: string; address: string; tag: string };

async function addWebsite(page: Page): Promise<Website> {
  const domain = `shop-${randomUUID().slice(0, 8)}.example`;
  await page.goto(newAddress);
  await page.getByRole('textbox', { name: 'Address' }).fill(`https://www.${domain}/start`);
  await page.getByRole('button', { name: 'Add website' }).click();
  await expect(page).toHaveURL(/\/settings\/website-script\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('textbox', { name: 'Address' })).toHaveValue(domain);
  const code = page.getByRole('group', { name: 'Code for your website' }).getByRole('code');
  return { domain, address: page.url(), tag: await code.innerText() };
}

async function removeWebsite(page: Page, { address, domain }: Website) {
  await page.goto(`${address}/delete`);
  const dialog = page.getByRole('dialog', { name: `Remove ${domain}?` });
  await dialog.getByRole('button', { name: 'Remove website' }).click();
  await expect(page.getByText(`${domain} is removed.`)).toBeVisible();
}

export { expect };

export const test = base.extend<{ website: Website }>({
  storageState: signedInState,
  website: async ({ page }, provide) => {
    const website = await addWebsite(page);
    await provide(website);
    await removeWebsite(page, website);
  },
});

type Visit = { host?: string; path?: string; isPrivate?: boolean };

export async function openVisit(
  browser: Browser,
  { domain, tag }: Website,
  { host = domain, isPrivate = false, path = '/pricing' }: Visit = {},
) {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  await context.grantPermissions(['local-network-access'], { origin: `https://${host}` });
  const messages: string[] = [];
  await context.route(`https://${host}/**`, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><title>Pricing</title>
        <form onsubmit="event.preventDefault()"><input name="name" aria-label="Name" />
        <input type="email" name="email" aria-label="Email" />
        <button>Ask for a call</button></form>${tag}`,
    }),
  );
  await context.addInitScript((asksForPrivacy) => {
    Object.defineProperty(navigator, 'webdriver', { get: () => false });
    Object.defineProperty(navigator, 'globalPrivacyControl', { get: () => asksForPrivacy });
  }, isPrivate);
  const page = await context.newPage();
  page.on('response', (response) => {
    if (response.url().endsWith('/collect') && response.request().method() === 'POST') {
      messages.push(`${response.status()} ${response.request().postData() ?? ''}`);
    }
  });
  const script = page.waitForResponse((response) => response.url().includes('/signals.js'));
  await page.goto(`https://${host}${path}`);
  expect((await script).status()).toBe(200);
  await page.waitForLoadState('load');
  return { context, messages, page };
}

export async function sendForm(page: Page, email: string, name = '') {
  await page.getByRole('textbox', { name: 'Name' }).fill(name);
  await page.getByRole('textbox', { name: 'Email' }).fill(email);
  await page.getByRole('button', { name: 'Ask for a call' }).click();
}
