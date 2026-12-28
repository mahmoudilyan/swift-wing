import { expect, test } from 'vitest';
import { workflowDefinitionSchema } from './workflow-definition.ts';
import type { WorkflowStep } from './workflow-definition.ts';

let count = 0;

function createId() {
  count += 1;
  return `0193b4c0-0000-7000-8000-${String(count).padStart(12, '0')}`;
}

function waits(total: number): WorkflowStep[] {
  return Array.from({ length: total }, () => ({
    id: createId(),
    type: 'wait',
    until: { kind: 'duration', amount: 1, unit: 'days' },
  }));
}

function split(yes: WorkflowStep[], no: WorkflowStep[]): WorkflowStep {
  return { id: createId(), type: 'if_else', join: 'and', rules: [], yes, no };
}

function isReadable(steps: WorkflowStep[]) {
  return workflowDefinitionSchema.safeParse({ schema: 1, timeZone: 'UTC', start: null, steps })
    .success;
}

test('reads a workflow that is somewhat too long, so its problem can be shown', () => {
  expect(isReadable([...waits(19), split(waits(40), waits(40))])).toBe(true);
});

test('refuses a workflow whose paths together hold far too many steps', () => {
  expect(isReadable([...waits(20), split(waits(40), waits(40))])).toBe(false);
  expect(isReadable([split(waits(30), [split(waits(30), waits(40))])])).toBe(false);
});

test.each([500, 4600])(
  'refuses a workflow nested %i deep without running out of stack',
  (depth) => {
    const steps = `${'{"type":"if_else","yes":['.repeat(depth)}${']}'.repeat(depth)}`;
    const nested: unknown = JSON.parse(
      `{"schema":1,"timeZone":"UTC","start":null,"steps":[${steps}]}`,
    );
    expect(workflowDefinitionSchema.safeParse(nested).success).toBe(false);
  },
);
