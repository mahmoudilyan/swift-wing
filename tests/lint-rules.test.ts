import { join } from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, test } from 'vitest';

const root = join(import.meta.dirname, '..');
const eslint = new ESLint({ cwd: root });

async function lint(code: string, filePath: string) {
  const [result] = await eslint.lintText(code, { filePath: join(root, filePath) });
  return result?.messages.map(({ ruleId }) => ruleId) ?? [];
}

function branches(count: number) {
  const body = Array.from(
    { length: count },
    (_, index) => `if (value === ${index}) return ${index};`,
  );
  return `export function pick(value) {\n${body.join('\n')}\nreturn -1;\n}\n`;
}

function lines(count: number) {
  return Array.from(
    { length: count },
    (_, index) => `export const value${index} = ${index};\n`,
  ).join('');
}

describe('complexity', () => {
  test('accepts 10 and rejects 11', async () => {
    await expect(lint(branches(9), 'tooling/sample.js')).resolves.toEqual([]);
    await expect(lint(branches(10), 'tooling/sample.js')).resolves.toEqual(['complexity']);
  });
});

describe('file length', () => {
  test('accepts 600 lines and rejects 601', async () => {
    await expect(lint(lines(600), 'tooling/sample.js')).resolves.toEqual([]);
    await expect(lint(lines(601), 'tooling/sample.js')).resolves.toEqual([
      'swift-wing/max-file-lines',
    ]);
  });

  test('applies to stylesheets', async () => {
    const code = 'a { color: red; }\n'.repeat(601);
    await expect(lint(code, 'packages/ui/src/sample.css')).resolves.toEqual([
      'swift-wing/max-file-lines',
    ]);
  });
});

describe('comments', () => {
  test.each([
    ['tooling/sample.js', '// note\nexport const value = 1;\n'],
    ['tooling/sample.js', '/* note */\nexport const value = 1;\n'],
    ['tooling/sample.js', '/* eslint-disable */\nexport const value = 1;\n'],
    ['tooling/sample.mjs', '// note\nexport const value = 1;\n'],
    ['tooling/sample.jsx', '// note\nexport const value = 1;\n'],
    ['packages/ui/src/sample.css', '/* note */\na { color: red; }\n'],
  ])('rejects one in %s: %j', async (filePath, code) => {
    await expect(lint(code, filePath)).resolves.toContain('swift-wing/no-comments');
  });
});

describe('kebab-case', () => {
  test.each([
    'tooling/sampleFile.js',
    'tooling/SampleFile.js',
    'tooling/sample_file.js',
    'packages/ui/src/sampleFile.css',
    'design/sampleFile.json',
    'design/SampleFile.md',
  ])('rejects the file name %s', async (filePath) => {
    await expect(lint('', filePath)).resolves.toContain('check-file/filename-naming-convention');
  });

  test.each(['tooling/sampleFolder/index.js', 'design/sampleFolder/index.json'])(
    'rejects the folder name in %s',
    async (filePath) => {
      await expect(lint('', filePath)).resolves.toContain('check-file/folder-naming-convention');
    },
  );

  test.each([
    'tooling/sample-file.js',
    'design/sample-file.json',
    'design/sample-file.md',
    'design/2026-12-26-sample.md',
    '.github/sample-file.yml',
  ])('accepts %s', async (filePath) => {
    await expect(lint('', filePath)).resolves.toEqual([]);
  });
});

describe('workarounds', () => {
  test.each([
    "test.only('name', run);",
    "test.todo('name');",
    "test.describe.skip('name', run);",
    "test.describe.fixme('name', run);",
    "test.concurrent.skip('name', run);",
    "test.skipIf(true)('name', run);",
    "test('name', { skip: true }, run);",
    "test('name', (context) => context.skip());",
  ])('rejects %s', async (statement) => {
    const code = `import { run, test } from './support.js';\nrun();\n${statement}\n`;
    await expect(lint(code, 'tooling/sample.js')).resolves.toEqual(['no-restricted-syntax']);
  });
});

describe('data source', () => {
  const code = (name: string) =>
    `import { value } from '@swift-wing/enrichment/${name}';\nvalue();\n`;

  test.each([
    'apps/api/src/sample.js',
    'apps/web/app/sample.js',
    'packages/workflows/src/sample.js',
  ])('cannot be called from %s', async (filePath) => {
    await expect(lint(code('treg'), filePath)).resolves.toEqual(['no-restricted-imports']);
    await expect(lint(code('fake-treg'), filePath)).resolves.toEqual(['no-restricted-imports']);
  });

  test.each(['apps/worker/src/sample.js', 'packages/workflows/src/sample-activities.js'])(
    'can be called from %s',
    async (filePath) => {
      await expect(lint(code('treg'), filePath)).resolves.toEqual([]);
    },
  );
});
