import { toolNames, toolSlugs } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { findTools } from './find-tools.ts';
import type { ToolSources } from './tool-sources.ts';

const url = 'https://www.shop.example/ar';
const nothing: ToolSources = {
  readRecords: () => Promise.resolve({ mail: [], texts: [] }),
  readTags: () => Promise.resolve(''),
};

const readPage = (text: string) => findTools({ text, url }, undefined);

test('names every tool once', () => {
  expect(new Set(toolSlugs).size).toBe(toolSlugs.length);
  expect(new Set(Object.values(toolNames)).size).toBe(toolSlugs.length);
});

test.each([
  ["fbq('init', '123456789012345')", ['meta_pixel']],
  ['{\\"facebook_pixel\\":\\"123456789012345\\"}', ['meta_pixel']],
  ["snaptr('init', '0a1b2c3d-0a1b-4c3d-8e9f-0a1b2c3d4e5f')", ['snap_pixel']],
  ["ttq.load('C4ABCDEFGHIJKLMNOPQR')", ['tiktok_pixel']],
  ["gtag('config', 'AW-123456789')", ['google_ads']],
  ["gtag('config', 'G-AB12CD34EF')", ['google_analytics']],
  ['<script src="//js-eu1.hs-scripts.com/123.js">', ['hubspot']],
  ['<script src="https://salesiq.zoho.com/widget">', ['zoho']],
  ['<form action="https://hooks.zapier.com/hooks/catch/1/a">', ['zapier']],
  ['<form action="https://hook.eu1.make.com/abc">', ['make']],
  ['<img src="https://a.claydar.com/p.gif">', ['clay']],
  ['<script src="https://brand.api.useinsider.com/ins.js?id=1">', ['insider']],
])('reads %j', async (text, tools) => {
  expect(await readPage(text)).toEqual(tools);
});

test('does not count what a platform writes on every page', async () => {
  for (const text of [
    "fbq('init', '')",
    '{"snapchat_pixel":"","tiktok_pixel":null}',
    '<link href="https://cdn.judge.me" rel=dns-prefetch>',
    '<meta http-equiv="Content-Security-Policy" content="script-src cdn.judge.me">',
    'We connect HubSpot, Zoho, Zapier, Clay and Shopify.',
    '<div class="g-recaptcha">',
  ]) {
    expect(await readPage(text), text).toEqual([]);
  }
});

test('reads the mail and verification records of the domain', async () => {
  const asked: string[] = [];
  const tools = await findTools(
    { text: '', url },
    {
      ...nothing,
      readRecords: (domain) => {
        asked.push(domain);
        return Promise.resolve({
          mail: ['ASPMX.L.google.com'],
          texts: ['facebook-domain-verification=abc', 'v=spf1 include:_spf.salesforce.com ~all'],
        });
      },
    },
  );

  expect(tools).toEqual(['meta_business', 'salesforce', 'google_workspace']);
  expect(asked).toEqual(['shop.example']);
});

test('asks the parent domain, but never a shared ending or a platform', async () => {
  const asked: string[] = [];
  const sources: ToolSources = {
    ...nothing,
    readRecords: (domain) => {
      asked.push(domain);
      return nothing.readRecords(domain);
    },
  };
  await findTools({ text: '', url: 'https://store.brand.com.sa/' }, sources);
  await findTools({ text: '', url: 'https://brand.com.sa/' }, sources);
  await findTools({ text: '', url: 'https://brand.zid.store/' }, sources);

  expect(asked).toEqual(['store.brand.com.sa', 'brand.com.sa', 'brand.com.sa']);
});

test('reads the first three tag containers, without the library behind them', async () => {
  const asked: string[] = [];
  const text = ['A', 'B', 'A', 'C', 'D'].map((end) => `'GTM-ABCD${end}'`).join();
  const tools = await findTools(
    { text, url },
    {
      ...nothing,
      readTags: (id) => {
        asked.push(id);
        return Promise.resolve(
          'static.hotjar.com/c/hotjar- Copyright The Closure Library snap.licdn.com/li.lms-analytics',
        );
      },
    },
  );

  expect(asked).toEqual(['GTM-ABCDA', 'GTM-ABCDB', 'GTM-ABCDC']);
  expect(tools).toEqual(['google_tag_manager', 'hotjar']);
});

test.each(['x', '-', 'a1', '<link ', '<meta content-security-policy', '"g-', 'clevertap', 'hook.'])(
  'is done quickly with a long page that repeats %j',
  async (part) => {
    const text = part.repeat(Math.ceil(2_000_000 / part.length));
    const startedAt = performance.now();
    await readPage(text);
    expect(performance.now() - startedAt).toBeLessThan(3000);
  },
);
