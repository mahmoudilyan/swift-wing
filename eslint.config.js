import { join } from 'node:path';
import css from '@eslint/css';
import js from '@eslint/js';
import checkFile from 'eslint-plugin-check-file';
import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig, globalIgnores, includeIgnoreFile } from 'eslint/config';
import tseslint from 'typescript-eslint';
import { maxFileLines } from './tooling/eslint-rules/max-file-lines.ts';
import { noComments } from './tooling/eslint-rules/no-comments.ts';

const scripts = ['**/*.{cjs,cts,js,jsx,mjs,mts,ts,tsx}'];
const kebabCase = '?(.)+([a-z0-9])*(-+([a-z0-9]))';
const styles = ['**/*.css'];
const documents = ['**/*.{elyx,html,json,svg,yaml,yml}', '**/!(README|pull_request_template).md'];

export default defineConfig([
  includeIgnoreFile(join(import.meta.dirname, '.gitignore')),
  globalIgnores(['pnpm-lock.yaml', 'packages/database/migrations']),
  {
    linterOptions: { noInlineConfig: true },
    plugins: {
      'check-file': checkFile,
      css,
      'swift-wing': { rules: { 'max-file-lines': maxFileLines, 'no-comments': noComments } },
    },
  },
  {
    files: documents,
    processor: 'check-file/eslint-processor-check-file',
  },
  {
    files: styles,
    language: 'css/css',
  },
  {
    files: scripts,
    extends: [
      js.configs.recommended,
      tseslint.configs.strictTypeChecked,
      tseslint.configs.stylisticTypeChecked,
    ],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      complexity: ['error', { max: 10 }],
      '@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'never' }],
      '@typescript-eslint/consistent-type-definitions': ['error', 'type'],
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'MemberExpression[property.name=/^(fails|fixme|only|runIf|skip|skipIf|todo)$/]:has(Identifier[name=/^(context|describe|it|test)$/])',
          message: 'Fix or delete the test instead of bypassing it.',
        },
        {
          selector:
            'CallExpression[callee.name=/^(describe|it|test)$/] > ObjectExpression > Property[key.name=/^(fails|only|skip|todo)$/]',
          message: 'Fix or delete the test instead of bypassing it.',
        },
      ],
    },
  },
  {
    files: ['**/*.{cjs,js,jsx,mjs}'],
    extends: [tseslint.configs.disableTypeChecked],
  },
  {
    files: ['**/*.{cts,jsx,mts,ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended],
  },
  {
    files: scripts,
    ignores: [
      'apps/worker/**',
      'packages/enrichment/**',
      'packages/workflows/src/**/*-activities.{js,ts}',
      'packages/workflows/**/*.test.ts',
      'packages/workflows/tests/**',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: ['treg', 'fake-treg'].map((name) => ({
            name: `@swift-wing/enrichment/${name}`,
            message: 'Only activities and the worker may call the data source.',
          })),
        },
      ],
    },
  },
  {
    files: ['apps/web/app/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/only-throw-error': [
        'error',
        {
          allow: [
            { from: 'lib', name: 'Response' },
            { from: 'package', name: 'DataWithResponseInit', package: 'react-router' },
          ],
        },
      ],
    },
  },
  {
    files: [...scripts, ...styles],
    rules: {
      'swift-wing/max-file-lines': 'error',
      'swift-wing/no-comments': 'error',
    },
  },
  {
    files: [...scripts, ...styles, ...documents],
    rules: {
      'check-file/filename-naming-convention': [
        'error',
        { '**/*': kebabCase },
        { ignoreMiddleExtensions: true },
      ],
      'check-file/folder-naming-convention': ['error', { '**/': kebabCase }],
    },
  },
]);
