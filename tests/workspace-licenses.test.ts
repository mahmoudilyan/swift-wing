import { globSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, test } from 'vitest';

const root = join(import.meta.dirname, '..');
const license = readFileSync(join(root, 'LICENSE'), 'utf8');
const manifests = globSync(['package.json', '{apps,packages}/*/package.json'], { cwd: root });

test('finds every workspace package', () => {
  expect(manifests.map((manifest) => dirname(manifest)).sort()).toEqual([
    '.',
    'apps/api',
    'apps/web',
    'apps/worker',
    'packages/billing',
    'packages/connections',
    'packages/database',
    'packages/database-testing',
    'packages/enrichment',
    'packages/shared',
    'packages/ui',
    'packages/workflows',
  ]);
});

test.each(manifests)('%s ships the AGPL-3.0 license', (manifest) => {
  expect(JSON.parse(readFileSync(join(root, manifest), 'utf8'))).toMatchObject({
    license: 'AGPL-3.0-only',
  });
  expect(readFileSync(join(root, dirname(manifest), 'LICENSE'), 'utf8')).toBe(license);
});
