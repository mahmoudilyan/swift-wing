import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

const workflow = readFileSync(
  join(import.meta.dirname, '../../.github/workflows/images.yml'),
  'utf8',
);

test('builds images only when somebody starts it, and needs no secret', () => {
  const triggers = workflow.slice(workflow.indexOf('\non:'), workflow.indexOf('\npermissions:'));

  expect([...triggers.matchAll(/^ {2}(\w+):/gm)].map(([, name]) => name)).toEqual([
    'workflow_dispatch',
  ]);
  expect(workflow).not.toContain('secrets.');
});
