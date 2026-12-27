import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

const styles = globSync('**/*.css', { cwd: import.meta.dirname }).map((name) => ({
  name,
  css: readFileSync(join(import.meta.dirname, name), 'utf8'),
}));

test('colours come from the tokens of the design system', () => {
  const strays = styles
    .filter(({ css }) => /#[\da-f]{3,8}\b|\b(?:rgb|hsl|oklch)a?\(/i.test(css))
    .map(({ name }) => name);

  expect(styles).not.toEqual([]);
  expect(strays).toEqual([]);
});
