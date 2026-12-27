import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

const source = join(import.meta.dirname, '../src');
const styles = readdirSync(source)
  .filter((name) => name.endsWith('.css'))
  .map((name) => ({ name, css: readFileSync(join(source, name), 'utf8') }));
const tokens = styles.find(({ name }) => name === 'tokens.css')?.css ?? '';

test('colours are written only in the tokens', () => {
  const strays = styles
    .filter(({ name }) => name !== 'tokens.css')
    .filter(({ css }) => /#[\da-f]{3,8}\b|\b(?:rgb|hsl|oklch)a?\(/i.test(css))
    .map(({ name }) => name);

  expect(strays).toEqual([]);
});

test('every token in use exists', () => {
  const declared = new Set(styles.flatMap(({ css }) => css.match(/--sw-[\w-]+(?=:)/g) ?? []));
  const missing = styles.flatMap(({ name, css }) =>
    [...css.matchAll(/var\((--sw-[\w-]+)\)/g)]
      .map(([, token = '']) => token)
      .filter((token) => !declared.has(token))
      .map((token) => `${name}: ${token}`),
  );

  expect(tokens).not.toBe('');
  expect(missing).toEqual([]);
});

test('fonts are served from the package', () => {
  const urls = styles.flatMap(({ css }) =>
    [...css.matchAll(/url\('?([^')]+)'?\)/g)].map(([, url = '']) => url),
  );

  expect(urls).toHaveLength(3);
  for (const url of urls) {
    expect(readFileSync(join(source, url)).subarray(0, 4).toString()).toBe('wOF2');
  }
});
