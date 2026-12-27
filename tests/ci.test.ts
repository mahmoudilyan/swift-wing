import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

const read = (path: string) => readFileSync(join(import.meta.dirname, '..', path), 'utf8');
const workflow = read('.github/workflows/ci.yml');
const manifest = read('package.json');
function findAll(text: string, pattern: RegExp) {
  return [...text.matchAll(pattern)].map(([, found = '']) => found);
}

test('runs every check in CI and with pnpm verify', () => {
  const checks = findAll(manifest, /"(check:\w+)":/g);

  expect(checks).toContain('check:lint');
  expect(findAll(workflow, /- run: pnpm (check:\w+)/g).toSorted()).toEqual(checks.toSorted());
  expect(manifest).toContain(
    String.raw`"verify": "pnpm build && pnpm run \"/^check:(?!e2e)/\" && pnpm check:e2e"`,
  );
});

test('runs every group of browser tests once', () => {
  const groups = findAll(workflow, /groups: ([\w,]+)/g).flatMap((names) => names.split(','));
  const configured = findAll(
    read('apps/web/playwright.config.ts'),
    /^ {4}(\w+): \{\n {6}projects:/gm,
  );

  expect(configured).toHaveLength(5);
  expect(groups.toSorted()).toEqual(configured.toSorted());
});

test('has a last job that waits for all others', () => {
  const jobs = findAll(workflow.slice(workflow.indexOf('\njobs:')), /^ {2}([\w-]+):$/gm);
  const others = jobs.slice(0, -1);

  expect(jobs.at(-1)).toBe('verify');
  expect(workflow).toContain(`needs: [${others.join(', ')}]\n    if: always()\n`);
  expect(workflow).toContain(`= '${others.map(() => 'success').join(' ')}'\n`);
});
