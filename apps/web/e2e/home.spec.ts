import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { signedInState } from './signed-in-state.ts';

const sourceUrl = 'https://github.com/mahmoudilyan/swift-wing';
const title = 'Lead enrichment that finishes the list';

const inventedNames =
  /halden|northgate|kestrel|mirador|\btallow\b|High Performer|Rolodesk|Mailfinch|Domainwise|Contactry|provider keys/i;
const inventedProof = /\bG2\b|27001|\b4\.8\b|\$0\./;

function findMain(page: Page) {
  return page.getByRole('navigation', { name: 'Main' });
}

test('introduces the product in the first response', async ({ page }) => {
  const response = await page.goto('/');
  const html = (await response?.text()) ?? '';

  expect(response?.status()).toBe(200);
  expect(html).toMatch(/<h1[^>]*>Lead enrichment <br\/>that finishes <br\/>the list\.<\/h1>/);
  await expect(page).toHaveTitle(`${title} | Swiftwing`);
  await expect(page.getByRole('heading', { level: 1, name: `${title}.` })).toBeVisible();
  await expect(page.getByText('Bring a CSV. Your first run can start today.')).toBeVisible();
  await expect(page.getByText('Host it yourself, and keep every lead')).toBeVisible();
});

test('serves no invented customers, suppliers or scores', async ({ page, baseURL }) => {
  const files: Promise<string>[] = [];
  page.on('response', (response) => {
    if (response.url().startsWith(`${baseURL}/assets/`) && /\.(css|js)$/.test(response.url())) {
      files.push(response.text());
    }
  });
  const response = await page.goto('/', { waitUntil: 'load' });

  expect(files.length).toBeGreaterThan(1);
  for (const file of [await response?.text(), ...(await Promise.all(files))]) {
    expect(inventedNames.exec(file ?? '')?.[0]).toBeUndefined();
  }
  const visibleText = await page.locator('body').innerText();
  expect(inventedProof.exec(visibleText)?.[0]).toBeUndefined();
});

test('sends signed-out visitors to sign in or sign up', async ({ page }) => {
  await page.goto('/');

  await expect(findMain(page).getByRole('link', { name: 'Sign in' })).toHaveAttribute(
    'href',
    '/sign-in',
  );
  const start = page.getByRole('link', { name: 'Start enriching' });
  await expect(start).toHaveCount(2);
  for (const link of await start.all()) {
    await expect(link).toHaveAttribute('href', '/sign-up');
  }
  await start.first().click();
  await expect(page).toHaveURL((url) => url.pathname === '/sign-up');
});

test('links to the source and its license', async ({ page }) => {
  await page.goto('/');

  const sources = page.getByRole('link', { name: /^(View the source|Source on GitHub)$/ });
  await expect(sources).toHaveCount(3);
  for (const link of await sources.all()) {
    await expect(link).toHaveAttribute('href', sourceUrl);
  }
  await expect(page.getByRole('link', { name: 'AGPL-3.0 license' })).toHaveAttribute(
    'href',
    `${sourceUrl}/blob/main/LICENSE`,
  );
});

test('the header and footer lead to the sections', async ({ page, isMobile }) => {
  await page.goto('/');
  await expect(findMain(page).getByRole('link', { name: 'Features' })).toBeVisible({
    visible: !isMobile,
  });

  for (const navigation of isMobile ? ['Footer'] : ['Main', 'Footer']) {
    for (const { link, heading } of [
      { link: 'Features', heading: 'Built for the run that goes wrong' },
      { link: 'Solutions', heading: 'Watch a list finish itself' },
    ]) {
      await page
        .getByRole('navigation', { name: navigation })
        .getByRole('link', { name: link })
        .click();
      await expect(page.getByRole('heading', { name: heading })).toBeInViewport();
      await page.goto('/');
    }
  }
});

test('has its own navigation, while app pages keep the header', async ({ page }) => {
  await page.goto('/');
  await expect(findMain(page)).toHaveCount(1);
  await expect(page.getByRole('banner')).toHaveCount(0);

  await page.goto('/sign-in');
  await expect(page.getByRole('banner')).toBeVisible();
});

test('describes itself to search engines and link previews', async ({ page, baseURL }) => {
  await page.goto('/');

  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/`);
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
    'content',
    `${baseURL}/open-graph.png`,
  );
  const software: unknown = JSON.parse(
    await page.locator('script[type="application/ld+json"]').innerText(),
  );
  expect(software).toMatchObject({ '@type': 'SoftwareApplication', sameAs: sourceUrl });
});

test('serves the files that crawlers and browsers ask for', async ({ request, baseURL }) => {
  const image = await request.get('/open-graph.png');
  const bytes = await image.body();
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1200, 630]);
  expect(bytes.length).toBeLessThan(300_000);

  const robots = await request.get('/robots.txt');
  expect(robots.headers()['content-type']).toContain('text/plain');
  expect(await robots.text()).toContain(`Sitemap: ${baseURL}/sitemap.xml`);

  const sitemap = await request.get('/sitemap.xml');
  expect(sitemap.headers()['content-type']).toContain('application/xml');
  expect(await sitemap.text()).toContain(`<loc>${baseURL}/</loc>`);

  for (const path of ['/favicon.svg', '/apple-touch-icon.png']) {
    expect((await request.get(path)).status()).toBe(200);
  }
});

test('answers an unknown address with a titled 404 page', async ({ page }) => {
  const response = await page.goto('/unknown-page');

  expect(response?.status()).toBe(404);
  await expect(page).toHaveTitle('Page not found | Swiftwing');
});

test.describe('signed in', () => {
  test.use({ storageState: signedInState });

  test('leads to the lists from the first response', async ({ page }) => {
    const response = await page.goto('/');
    const html = (await response?.text()) ?? '';

    expect(html.match(/>Open your lists</g)).toHaveLength(3);
    expect(html).not.toContain('Start enriching');
    for (const link of await page.getByRole('link', { name: 'Open your lists' }).all()) {
      await expect(link).toHaveAttribute('href', '/lists');
    }
  });
});
