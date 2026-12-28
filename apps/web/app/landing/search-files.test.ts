import { expect, test } from 'vitest';
import { describePage } from './describe-page.ts';
import { writeRobots, writeSitemap } from './search-files.ts';

const origin = 'https://swiftwing.example';

test('robots may read the landing page and nothing behind it', () => {
  const lines = writeRobots(null).split('\n');

  expect(lines).toContain('Allow: /$');
  expect(lines).toContain('Allow: /assets/');
  expect(lines).toContain('Allow: /open-graph.png');
  expect(lines).toContain('Disallow: /');
  expect(lines.join('\n')).not.toContain('Sitemap');
});

test('robots learn the sitemap address when the origin is known', () => {
  expect(writeRobots(origin)).toContain('\nSitemap: https://swiftwing.example/sitemap.xml\n');
});

test('the sitemap lists the landing page', () => {
  expect(writeSitemap(origin).match(/<loc>.*<\/loc>/g)).toEqual([
    '<loc>https://swiftwing.example/</loc>',
  ]);
});

test('absolute addresses need an origin', () => {
  const withOrigin = JSON.stringify(describePage(origin));

  expect(withOrigin).toContain('"rel":"canonical","href":"https://swiftwing.example/"');
  expect(withOrigin).toContain('https://swiftwing.example/open-graph.png');
  expect(JSON.stringify(describePage(null))).not.toMatch(/canonical|og:image|og:url|"url"/);
});
