import type { PageAnswer } from '@swift-wing/connections';
import { writeSiteTag } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { checkInstallation } from './check-installation.ts';

const at = new Date('2026-12-28T10:00:00.000Z');
const publicKey = `sw_${'a1'.repeat(12)}`;
const appUrl = 'https://app.example';
const tag = writeSiteTag({ appUrl, publicKey });
const otherTag = writeSiteTag({ appUrl, publicKey: `sw_${'b2'.repeat(12)}` });
const noVisit = 'visit waiting no_visit';

type Answer = { url?: string; status?: number; policy?: string; kind?: 'no_answer' };

async function check(
  text: string,
  { kind, policy, status = 200, url = 'https://shop.example/' }: Answer = {},
  lastVisitAt: string | null = null,
) {
  const asked: string[] = [];
  const answer: PageAnswer =
    kind === undefined
      ? {
          ...{ kind: 'page', url, status, text, isCut: false, addresses: [] },
          headers: policy === undefined ? {} : { 'content-security-policy': policy },
        }
      : { kind };
  const { host, steps } = await checkInstallation(
    { domain: 'shop.example', publicKey, lastVisitAt },
    {
      appUrl,
      userAgent: 'test',
      now: () => at,
      fetchPage: (request) => {
        asked.push(request.url);
        return Promise.resolve(answer);
      },
    },
  );
  return {
    asked,
    host,
    steps: steps.map(({ problem, state, step }) =>
      [step, state, problem].filter((text) => text !== null).join(' '),
    ),
  };
}

test('a site with the code waits for a visit, and is ready after one', async () => {
  const page = `<html><body>Shop${tag}</body></html>`;
  expect(await check(page, { url: 'https://www.shop.example/en' })).toEqual({
    asked: ['https://shop.example/'],
    host: 'www.shop.example',
    steps: ['page passed', 'code passed', 'load passed', noVisit],
  });
  expect((await check(page, {}, '2026-12-28T09:00:00.000Z')).steps.at(-1)).toBe('visit passed');
  expect((await check(page, {}, '2026-12-27T09:00:00.000Z')).steps.at(-1)).toBe(noVisit);
});

test('a site without an answer is asked at its other addresses', async () => {
  const expected = {
    asked: ['https://shop.example/', 'https://www.shop.example/', 'http://shop.example/'],
    host: null,
    steps: ['page failed no_answer', 'code skipped', 'load skipped', 'visit skipped'],
  };
  expect(await check('', { kind: 'no_answer' })).toEqual(expected);
  expect(await check(tag, { status: 503 })).toEqual(expected);
});

test('a site that leads elsewhere fails', async () => {
  const { host, steps } = await check(tag, { url: 'https://notshop.example/' });
  expect(host).toBe('notshop.example');
  expect(steps[0]).toBe('page failed other_address');
});

test.each([
  ['<p>Shop</p>', 'code failed code_missing'],
  [`<!-- ${tag} -->`, 'code failed code_missing'],
  [`${tag}${tag}`, 'code failed code_twice'],
  [otherTag, 'code failed other_key'],
  [`${otherTag}${tag}`, 'code passed'],
  ["<script>load('GTM-ABC123')</script>", 'code waiting tag_manager'],
  [`<script>s.src='${appUrl}/signals.js?site=${publicKey}'</script>`, 'code passed'],
])('finds the code in %s', async (page, expected) => {
  const { steps } = await check(page);
  expect(steps[1]).toBe(expected);
  expect(steps[2]).toBe(expected.includes('failed') ? 'load skipped' : 'load passed');
});

test.each([
  [tag, "script-src 'self'", 'load failed script_blocked'],
  [tag, "connect-src 'self'", 'load failed sending_blocked'],
  [tag, 'default-src https://app.example', 'load passed'],
  [
    `<meta http-equiv="Content-Security-Policy" content="script-src 'self'">${tag}`,
    undefined,
    'load failed script_blocked',
  ],
  ['<script>GTM-ABC123</script>', "script-src 'unsafe-inline'", 'load failed script_blocked'],
])('reads the security rules around %s', async (page, policy, expected) => {
  const { steps } = await check(page, policy === undefined ? {} : { policy });
  expect(steps[2]).toBe(expected);
});

test('says when a cookie banner loads the code later', async () => {
  const held = tag.replace('<script', '<script type="text/plain"');
  expect((await check(held)).steps[2]).toBe('load passed after_consent');
  const moved = tag.replace('src=', 'data-cookieblock-src=');
  expect((await check(moved)).steps[2]).toBe('load passed after_consent');
});

test('a visit proves code that the page itself does not show', async () => {
  const everything = ['page passed', 'code passed', 'load passed', 'visit passed'];
  const visited = '2026-12-28T09:00:00.000Z';
  expect((await check('<p>Shop</p>', {}, visited)).steps).toEqual(everything);
  expect((await check('<script>GTM-ABC123</script>', {}, visited)).steps).toEqual(everything);
  expect((await check(otherTag, {}, visited)).steps[1]).toBe('code failed other_key');
});
