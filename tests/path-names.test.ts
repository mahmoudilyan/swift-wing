import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { expect, test } from 'vitest';

const kebabCase = /^\.?[a-z0-9]+([-.][a-z0-9]+)*$/;
const generatedFolder = 'packages/database/migrations/';
const conventionalNames = new Set(['LICENSE', 'README.md', 'pull_request_template.md']);

test('every tracked file and folder is kebab-case', () => {
  const output = execFileSync('git', ['ls-files', '-z'], {
    cwd: join(import.meta.dirname, '..'),
    encoding: 'utf8',
  });
  const paths = output.split('\0').filter(Boolean);
  const invalidPaths = paths.filter(
    (path) =>
      !path.startsWith(generatedFolder) &&
      path.split('/').some((name) => !kebabCase.test(name) && !conventionalNames.has(name)),
  );

  expect(paths).toContain('package.json');
  expect(invalidPaths).toEqual([]);
});
