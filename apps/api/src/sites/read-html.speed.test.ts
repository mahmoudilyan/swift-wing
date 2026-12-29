import { expect, test } from 'vitest';
import { listTags } from './read-html.ts';

const megabyte = 1024 * 1024;
const fill = (text: string) => text.repeat(Math.ceil(megabyte / text.length)).slice(0, megabyte);

test.each([
  ['tags that never end', '<script '],
  ['tags inside a value that never ends', '<script src="'],
  ['tags inside of tags', `${'<script '.repeat(499)}>`],
  ['tags with many attributes', `<script ${'a = '.repeat(900)}>`],
])('reads a page of %s at once', (_page, text) => {
  const html = fill(text);
  const startedAt = performance.now();
  listTags(html, 'script');
  expect(performance.now() - startedAt).toBeLessThan(1000);
});

test('still finds the tag after broken ones', () => {
  const html = `${'<script "'.repeat(5)} </script>${' '.repeat(5000)}<script src="/signals.js"></script>`;
  expect(listTags(html, 'script').map((tag) => tag.get('src'))).toContain('/signals.js');
});
