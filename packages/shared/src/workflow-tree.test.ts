import { expect, test } from 'vitest';
import { workflowDefinitionSchema } from './workflow-definition.ts';
import type { IfElseStep, WorkflowDefinition, WorkflowStep } from './workflow-definition.ts';
import {
  findStep,
  insertStep,
  listPlaces,
  listSteps,
  moveStep,
  nextStep,
  removeStep,
} from './workflow-tree.ts';
import type { WorkflowPlace } from './workflow-tree.ts';

const names = ['a', 'b', 'c', 'd', 'e', 'x', 'y'] as const;
type Name = (typeof names)[number];

function idOf(name: Name) {
  return `0193b4c0-0000-7000-8000-00000000000${names.indexOf(name)}`;
}

function wait(name: Name): WorkflowStep {
  return { id: idOf(name), type: 'wait', until: { kind: 'duration', amount: 1, unit: 'days' } };
}

function ifElse(name: Name, yes: WorkflowStep[] = [], no: WorkflowStep[] = []): IfElseStep {
  return { id: idOf(name), type: 'if_else', join: 'and', rules: [], yes, no };
}

function define(...steps: WorkflowStep[]): WorkflowDefinition {
  return { schema: 1, timeZone: 'Europe/London', start: null, steps };
}

function main(index: number): WorkflowPlace {
  return { parentId: null, branch: null, index };
}

function under(name: Name, branch: 'yes' | 'no', index: number): WorkflowPlace {
  return { parentId: idOf(name), branch, index };
}

const branched = define(wait('a'), wait('b'), ifElse('x', [wait('c')], [wait('d'), wait('e')]));

test('reads a saved tree back unchanged', () => {
  const saved: unknown = JSON.parse(JSON.stringify(branched));

  expect(workflowDefinitionSchema.parse(saved)).toEqual(branched);
});

test('lists steps depth first, with what a lead passed before each', () => {
  expect(
    listSteps(branched).map(({ step, depth, before }) => [
      step.id,
      depth,
      before.map(({ id }) => id),
    ]),
  ).toEqual([
    [idOf('a'), 1, []],
    [idOf('b'), 1, [idOf('a')]],
    [idOf('x'), 1, [idOf('a'), idOf('b')]],
    [idOf('c'), 2, [idOf('a'), idOf('b'), idOf('x')]],
    [idOf('d'), 2, [idOf('a'), idOf('b'), idOf('x')]],
    [idOf('e'), 2, [idOf('a'), idOf('b'), idOf('x'), idOf('d')]],
  ]);
});

test('inserts a step at any place of a path', () => {
  expect(insertStep(define(wait('a'), wait('b')), main(1), wait('c'))).toEqual(
    define(wait('a'), wait('c'), wait('b')),
  );
  expect(insertStep(define(ifElse('x')), under('x', 'no', 0), wait('a'))).toEqual(
    define(ifElse('x', [], [wait('a')])),
  );
});

test('puts the steps after a new If / else under Yes, and brings them back', () => {
  const before = define(wait('a'), wait('b'), wait('c'));
  const after = insertStep(before, main(1), ifElse('x'));

  expect(after).toEqual(define(wait('a'), ifElse('x', [wait('b'), wait('c')])));
  expect(removeStep(after ?? before, idOf('x'))).toEqual(before);
});

test('goes on into the last If / else of the Yes path', () => {
  expect(
    insertStep(define(wait('a')), main(0), ifElse('x', [wait('b'), ifElse('y', [wait('c')])])),
  ).toEqual(define(ifElse('x', [wait('b'), ifElse('y', [wait('c'), wait('a')])])));
});

test('refuses a place that does not exist', () => {
  expect(insertStep(branched, main(3), wait('y'))).toBeUndefined();
  expect(insertStep(branched, main(-1), wait('y'))).toBeUndefined();
  expect(insertStep(branched, under('y', 'yes', 0), wait('y'))).toBeUndefined();
  expect(insertStep(branched, under('a', 'yes', 0), wait('y'))).toBeUndefined();
});

test('moves a step along its path and between branches', () => {
  expect(moveStep(define(wait('a'), wait('b'), wait('c')), idOf('a'), main(2))).toEqual(
    define(wait('b'), wait('a'), wait('c')),
  );
  expect(moveStep(define(wait('a'), wait('b'), wait('c')), idOf('c'), main(0))).toEqual(
    define(wait('c'), wait('a'), wait('b')),
  );
  expect(moveStep(branched, idOf('c'), under('x', 'no', 1))).toEqual(
    define(wait('a'), wait('b'), ifElse('x', [], [wait('d'), wait('c'), wait('e')])),
  );
});

test('moves an If / else with everything under it', () => {
  expect(moveStep(branched, idOf('x'), main(1))).toEqual(
    define(wait('a'), ifElse('x', [wait('c'), wait('b')], [wait('d'), wait('e')])),
  );
});

test('refuses to move a step into itself, nowhere, or where it already is', () => {
  expect(moveStep(branched, idOf('x'), under('x', 'yes', 0))).toBeUndefined();
  expect(moveStep(branched, idOf('y'), main(0))).toBeUndefined();
  expect(moveStep(branched, idOf('a'), main(0))).toBeUndefined();
  expect(moveStep(branched, idOf('a'), main(1))).toBeUndefined();
});

test('removes a step, and keeps only the Yes path of an If / else', () => {
  expect(removeStep(branched, idOf('e'))).toEqual(
    define(wait('a'), wait('b'), ifElse('x', [wait('c')], [wait('d')])),
  );
  expect(removeStep(branched, idOf('x'))).toEqual(define(wait('a'), wait('b'), wait('c')));
  expect(removeStep(branched, idOf('y'))).toEqual(branched);
});

test('lists every place depth first', () => {
  expect(listPlaces(define())).toEqual([main(0)]);
  expect(listPlaces(branched)).toEqual([
    main(0),
    main(1),
    main(2),
    under('x', 'yes', 0),
    under('x', 'yes', 1),
    under('x', 'no', 0),
    under('x', 'no', 1),
    under('x', 'no', 2),
  ]);
});

test('lists the places for a moving step without those that change nothing', () => {
  expect(listPlaces(branched, idOf('d'))).toEqual([
    main(0),
    main(1),
    main(2),
    under('x', 'yes', 0),
    under('x', 'yes', 1),
    under('x', 'no', 2),
  ]);
  expect(listPlaces(branched, idOf('x'))).toEqual([main(0), main(1)]);
});

test('every listed place accepts the step and loses nothing', () => {
  for (const { step } of listSteps(branched)) {
    for (const place of listPlaces(branched, step.id)) {
      const moved = moveStep(branched, step.id, place);
      expect(moved).not.toEqual(branched);
      expect(
        listSteps(moved ?? define())
          .map((placed) => placed.step.id)
          .sort(),
      ).toEqual(
        listSteps(branched)
          .map((placed) => placed.step.id)
          .sort(),
      );
    }
  }
});

test('finds the next step of a lead', () => {
  const next = (name: Name, branch?: 'yes' | 'no') => nextStep(branched, idOf(name), branch)?.id;

  expect(next('a')).toBe(idOf('b'));
  expect(next('b')).toBe(idOf('x'));
  expect(next('x', 'yes')).toBe(idOf('c'));
  expect(next('x', 'no')).toBe(idOf('d'));
  expect(next('d')).toBe(idOf('e'));
  expect([next('c'), next('e'), next('x'), next('y')]).toEqual(Array(4).fill(undefined));
});

test('finds a step anywhere', () => {
  expect(findStep(branched, idOf('e'))).toEqual(wait('e'));
  expect(findStep(branched, idOf('y'))).toBeUndefined();
});
