import { expect, test } from '@playwright/test';

const command = '/workflows/commands';
const form = '/settings/plan';

test('every page tells the browser not to show it inside another website', async ({ request }) => {
  for (const path of ['/', '/sign-in', '/robots.txt', '/lists', '/lists.data']) {
    const headers = (await request.get(path, { maxRedirects: 0 })).headers();
    expect(headers['content-security-policy'], path).toContain("frame-ancestors 'none'");
    expect(headers['x-content-type-options'], path).toBe('nosniff');
    expect(headers['x-frame-options'], path).toBe('DENY');
  }
});

test('refuses what another website sends', async ({ request }) => {
  for (const headers of [
    { origin: 'https://evil.example' },
    { origin: 'null' },
    { 'sec-fetch-site': 'cross-site' },
    { 'sec-fetch-site': 'same-site' },
  ]) {
    for (const path of [command, form, `${form}.data`, '/connect/meta/start', '/lists/1/export']) {
      const answer = await request.post(path, { headers, data: '{}', maxRedirects: 0 });
      expect(answer.status(), `${path} ${JSON.stringify(headers)}`).toBe(403);
    }
  }
});

test('takes a form behind a proxy that ends the encryption', async ({ request }) => {
  const headers = {
    host: 'app.example',
    origin: 'https://app.example',
    'sec-fetch-site': 'same-origin',
    'x-forwarded-proto': 'https',
  };
  const answer = await request.post(form, { headers, form: { intent: 'keep' }, maxRedirects: 0 });

  expect(answer.status()).toBe(302);
  expect(answer.headers()['location']).toMatch(/^\/sign-in\?/);
});

test('refuses a request that is too large before reading it', async ({ request }) => {
  const data = Buffer.alloc(6 * 1024 * 1024, 'a');
  const answer = await request.post(command, { data, maxRedirects: 0 });

  expect(answer.status()).toBe(413);
});
