import type { Page } from '@playwright/test';
import { findOverflow } from './find-overflow.ts';
import { expect, newAddress, openVisit, sendForm, test } from './open-website.ts';
import { findWcagViolations } from './wcag-violations.ts';

const visitorEmail = 'sara@noor-trading.example';

async function expectFits(page: Page) {
  expect(await findWcagViolations(page)).toEqual([]);
  expect(await findOverflow(page)).toBe(0);
}

test('a wrong address stays on the page, and every page fits', async ({ page }) => {
  await page.goto(newAddress);
  const address = page.getByRole('textbox', { name: 'Address' });
  await address.fill('my shop');
  await page.getByRole('button', { name: 'Add website' }).click();
  await expect(address).toBeFocused();
  await expect(
    page.getByText('Enter the address of your website, like example.com.'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Check the site' })).toBeDisabled();
  await expectFits(page);
});

test('a site that does not answer fails its row, and a visit proves the code', async ({
  browser,
  page,
  website,
}) => {
  await expect(page.getByText('The only proof that counts')).toBeVisible();
  await expectFits(page);

  await page.getByRole('button', { name: 'Check the site' }).click();
  const rows = page.getByRole('list', { name: 'What the check looks at' }).getByRole('listitem');
  await expect(rows.first()).toContainText("The site doesn't answer");
  await expect(rows.nth(1)).toContainText('Not checked, because one above failed');
  await expect(page.getByText('Last checked just now.')).toBeVisible();
  await expectFits(page);

  const visit = await openVisit(browser, website);
  await expect.poll(() => visit.messages.length).toBe(1);
  expect(visit.messages[0]).toMatch(/^204 .*"path":"\/pricing\?"/);
  await sendForm(visit.page, visitorEmail);
  await visit.context.close();
  expect(visit.messages.join()).not.toContain(visitorEmail);

  await page.reload();
  await expect(rows.last()).toContainText('A visit came in');
  await expect(rows.last()).toContainText('The last one: just now');
  await page.getByRole('link', { name: 'All settings' }).click();
  await expect(
    page.getByRole('listitem').filter({ hasText: website.domain }).first(),
  ).toContainText('Live. Last visit just now, 1 in 30 days');
});

test('nobody is watched against their will or on another domain', async ({
  browser,
  page,
  website,
}) => {
  const quiet = await openVisit(browser, website, { isPrivate: true });
  const copied = await openVisit(browser, website, { host: `copy-${website.domain}` });
  await expect.poll(() => copied.messages.length).toBe(1);
  expect(copied.messages[0]).toMatch(/^204 /);
  expect(quiet.messages).toEqual([]);
  await quiet.context.close();
  await copied.context.close();

  await page.goto(website.address);
  await page.getByRole('link', { name: 'All settings' }).click();
  const others = page.getByRole('list', { name: 'Seen on another domain' });
  await expect(others).toContainText(`copy-${website.domain}`);
  await expect(others).toContainText('Left out 1 time.');
  await expect(
    page.getByRole('listitem').filter({ hasText: website.domain }).first(),
  ).toContainText('No visit yet.');
});

test('the settings are saved, and the script follows them', async ({ browser, page, website }) => {
  await page.getByRole('link', { name: 'All settings' }).click();
  const readsForms = page.getByRole('checkbox', {
    name: 'The work email in a form somebody sends',
  });
  await expect(readsForms).not.toBeChecked();
  await readsForms.check();
  await page.getByRole('combobox', { name: "People who haven't said yes to cookies" }).click();
  await page.getByRole('option', { name: 'Ask the banner on the site' }).click();
  await expect(page.getByRole('group', { name: 'Code for somebody who says yes' })).toBeVisible();
  const paths = page.getByLabel('Visits to these pages').locator('visible=true').last();
  await paths.fill('careers');
  await paths.press('Enter');
  await expect(page.getByText('/careers and below')).toBeVisible();
  await page.getByRole('button', { name: 'Save changes' }).locator('visible=true').click();
  await expect(page.getByText('Saved')).toBeVisible();
  await expectFits(page);

  await page.reload();
  await expect(page.getByText('/careers and below')).toBeVisible();
  await expect(readsForms).toBeChecked();

  const asked = await openVisit(browser, website);
  expect(asked.messages).toEqual([]);
  await asked.page.evaluate('window.swiftwing.allow()');
  await expect.poll(() => asked.messages.length).toBe(1);
  await sendForm(asked.page, visitorEmail);
  await expect.poll(() => asked.messages.join()).toContain(visitorEmail);
  await asked.context.close();
});

test('removing a website asks first and can be left', async ({ page, website }) => {
  await page.getByRole('link', { name: 'All settings' }).click();
  await page.getByRole('link', { name: 'Remove website' }).click();
  const dialog = page.getByRole('dialog', { name: `Remove ${website.domain}?` });
  await expect(dialog).toContainText('No signal uses it.');
  await expectFits(page);
  await dialog.getByRole('link', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Who it leaves alone' })).toBeVisible();
});
