import type { Billing, BillingPlan } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { billingExample } from '../../tests/billing-example.ts';
import { canCancelPlan, describePlanNotes, pickPlanAction } from './describe-plans.ts';

function pickActions(change: Partial<Billing>, states: BillingPlan['state'][]) {
  const billing = { ...billingExample, ...change };
  return billing.plans.map((plan, index) => {
    const action = pickPlanAction({ ...plan, state: states[index] ?? plan.state }, billing);
    if (action === null) {
      return null;
    }
    return action.kind === 'text' ? action.text : [action.kind, action.label];
  });
}

const { credits } = billingExample;
const current = { key: 'middle', name: 'Middle', endsOn: null, nextPlanName: null };
const ending = { ...current, endsOn: '2026-12-31' };

test('offers every other plan', () => {
  expect(pickActions({}, [])).toEqual([
    ['change', 'Change to Small'],
    'Your plan',
    ['change', 'Change to Large'],
  ]);
});

test('without a plan, a plan is chosen, and one that gives less than the free credits is not', () => {
  expect(pickActions({ current: null }, ['covered', 'available', 'available'])).toEqual([
    'You have more already',
    ['change', 'Choose Middle'],
    ['change', 'Choose Large'],
  ]);
});

test('a plan that ends or gets smaller can be kept', () => {
  expect(
    pickActions({ current: { ...current, nextPlanName: 'Small' } }, ['next', 'current']),
  ).toEqual(['Starts 1 January', ['keep', 'Keep Middle'], ['change', 'Change to Large']]);
  expect(pickActions({ current: ending }, [])[1]).toEqual(['keep', 'Keep Middle']);
});

test('a member sees only which plan it is', () => {
  expect(pickActions({ isAdmin: false, current: ending }, [])).toEqual([null, 'Your plan', null]);
});

test.each<[Billing['status'], boolean]>([
  ['active', false],
  ['payment_due', true],
  ['renewing', true],
])('while the plan is %s, changing it is blocked: %s', (status, isDisabled) => {
  const [plan] = billingExample.plans;

  expect(plan && pickPlanAction(plan, { ...billingExample, status })).toMatchObject({ isDisabled });
});

test('the notes tell what happens to the plan', () => {
  const first = 'A bigger plan starts today. A smaller one starts next month.';

  expect(describePlanNotes(billingExample)).toEqual([first]);
  expect(describePlanNotes({ ...billingExample, current: null, isTaxExtra: true })).toEqual([
    first,
    'You get 1,000 free credits a month.',
    'Prices are plus tax.',
  ]);
  expect(describePlanNotes({ ...billingExample, current: ending })).toEqual([
    first,
    'Middle ends on 31 December. After that you get 1,000 free credits a month.',
  ]);
  expect(
    describePlanNotes({ ...billingExample, credits: { ...credits, free: 0 }, current: ending }),
  ).toContain('Middle ends on 31 December.');
  expect(describePlanNotes({ ...billingExample, isAdmin: false })).toContain(
    'Only an admin of this workspace can change the plan or buy credits.',
  );
});

test('only a plan that goes on can be cancelled, and only by an admin', () => {
  expect(canCancelPlan(billingExample)).toBe(true);
  expect(canCancelPlan({ ...billingExample, isAdmin: false })).toBe(false);
  expect(canCancelPlan({ ...billingExample, current: ending })).toBe(false);
  expect(canCancelPlan({ ...billingExample, current: null })).toBe(false);
});
