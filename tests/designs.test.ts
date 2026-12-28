import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

const root = join(import.meta.dirname, '..');
const paths = globSync('design/**/*.{elyx,svg}', { cwd: root });
const designs = paths
  .filter((path) => path.endsWith('.elyx'))
  .map((path) => ({ path, text: readFileSync(join(root, path), 'utf8') }));

test('designs show no invented customers, quotes, scores or certificates', () => {
  const invented = /customer(Logos|Proof)|\bG2\b|ISO \d+|certified|“/;

  expect(designs.length).toBeGreaterThan(50);
  expect(designs.filter(({ text }) => invented.test(text)).map(({ path }) => path)).toEqual([]);
});

test('designs import files that exist', () => {
  const missing = designs.flatMap(({ path, text }) =>
    [...text.matchAll(/^import "([^"]+)"/gm)]
      .map(([, imported = '']) => imported)
      .filter((imported) => !paths.includes(imported))
      .map((imported) => `${path}: ${imported}`),
  );

  expect(missing).toEqual([]);
});
