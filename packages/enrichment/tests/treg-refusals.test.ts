import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ScriptedAnswer } from '../src/fake-treg/index.ts';
import { crawlEmail, foundAda, openTestClient, sumCosts } from './open-test-client.ts';

const tomorrow = new Date('2026-12-27T00:00:00.000Z');
const twoHoursMs = 2 * 60 * 60 * 1000;

beforeEach(() => {
  vi.spyOn(Math, 'random').mockReturnValue(0);
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function lookUpWith(...answers: ScriptedAnswer[]) {
  const opened = openTestClient();
  opened.treg.script(crawlEmail, answers);
  return { ...opened, outcome: await opened.lookUp() };
}

const busy = { kind: 'failed_retryable', reason: 'busy', retryAfterMs: 5000, countsAsSend: false };
const limited = { ...busy, reason: 'rate_limited', retryAfterMs: 15_000 };
const account = { kind: 'account_problem', scope: 'server', retryAt: null };
const workspaceCap = {
  kind: 'account_problem',
  scope: 'workspace',
  reason: 'workspace_cap',
  retryAt: tomorrow,
};
const free = { micros: 0, source: 'treg' };
const optedOut = { kind: 'failed_final', reason: 'opted_out', charge: free };
const unavailable = { kind: 'failed_final', reason: 'source_unavailable', charge: free };
const sourceError = { kind: 'failed_final', reason: 'source_error', charge: free };

test.each([
  [429, 'share_busy', busy],
  [429, 'org_concurrency_limit', busy],
  [503, 'team_backpressure', busy],
  [503, 'upstream_busy', busy],
  [503, 'platform_cap_unavailable', busy],
  [503, 'member_spend_cap_unavailable', busy],
  [503, 'tag_budget_unavailable', busy],
  [503, 'trial_allowance_unavailable', busy],
  [504, 'suppression_answer_timeout', busy],
  [429, 'provider_rate_limited', limited],
  [429, 'org_rate_limit', limited],
  [429, 'suppression_refusal_limit', limited],
  [429, 'trial_allowance_reached', { ...limited, retryAfterMs: twoHoursMs }],
  [409, 'idempotency_in_progress', { ...busy, reason: 'still_running', retryAfterMs: 2000 }],
  [402, 'insufficient_balance', { ...account, reason: 'balance_empty' }],
  [402, 'funds_required', { ...account, reason: 'balance_empty' }],
  [429, 'platform_daily_cap_reached', { ...account, reason: 'daily_cap', retryAt: tomorrow }],
  [429, 'member_spend_cap_reached', { ...account, reason: 'daily_cap', retryAt: tomorrow }],
  [401, 'invalid_token', { ...account, reason: 'token_rejected' }],
  [401, 'share_busy', { ...account, reason: 'token_rejected' }],
  [402, 'tag_spend_cap_reached', workspaceCap],
  [403, 'tag_blocked', workspaceCap],
  [451, 'opted_out', optedOut],
  [451, 'opted_out_answer', optedOut],
  [402, 'route_max_cost', unavailable],
  [403, 'own_key_required', unavailable],
  [403, 'capability_pinned', unavailable],
  [503, 'provider_capacity_unavailable', unavailable],
  [404, 'target_not_found', unavailable],
  [400, 'catalog_parameter_invalid', sourceError],
  [502, 'suppression_answer_unreadable', sourceError],
  [413, 'body_too_large', sourceError],
  [415, 'media_type', sourceError],
  [422, 'idempotency_key_reused', sourceError],
  [418, 'something_new', sourceError],
])('answers %d %s', async (status, code, expected) => {
  const { outcome, treg } = await lookUpWith({ kind: 'refusal', status, code });

  expect(outcome).toMatchObject(expected);
  expect(sumCosts(treg)).toBe(0);
});

test.each([
  ['idempotency_response_lost'],
  ['idempotency_response_too_large'],
  ['idempotency_response_not_retained'],
  ['idempotency_outcome_unknown'],
])('recovers the answer after %s', async (code) => {
  const { client, lookUp, treg } = openTestClient();
  treg.script(crawlEmail, [foundAda]);
  const paid = await lookUp({ lookupId: 'earlier' });
  const details = { call_id: paid.trace.tregCallId };
  treg.script(crawlEmail, [{ kind: 'refusal', status: 410, code, details }]);

  const expected = {
    kind: 'found',
    value: { value: 'ada@acme.example', verification: 'verified' },
    charge: { micros: 990, source: 'treg' },
    trace: { tregCallId: paid.trace.tregCallId },
  };
  await expect(lookUp()).resolves.toMatchObject(expected);
  expect(treg.calls).toHaveLength(2);
  await expect(
    client.recoverCall({
      tregCallId: paid.trace.tregCallId ?? '',
      endpointId: crawlEmail,
      output: 'work_email',
      inputs: { name: 'Ada Example', domain: 'acme.example' },
    }),
  ).resolves.toMatchObject(expected);
});

test.each([[{ call_id: 'forgotten' }], [undefined]])(
  'does not repeat a lookup whose answer is gone, with details %j',
  async (details) => {
    const { outcome } = await lookUpWith({
      kind: 'refusal',
      status: 410,
      code: 'idempotency_outcome_unknown',
      ...(details === undefined ? {} : { details }),
    });

    expect(outcome).toMatchObject({
      kind: 'unknown_charge',
      reason: 'answer_lost',
      mayRepeat: false,
    });
  },
);

test.each([
  [0, 500],
  [3, 3000],
  [3600, 900_000],
])('waits %d seconds as asked, within limits', async (retryAfterSeconds, retryAfterMs) => {
  const refusal = { kind: 'refusal', status: 429, code: 'org_rate_limit' } as const;
  const { outcome } = await lookUpWith({ ...refusal, retryAfterSeconds });
  const inBody = await lookUpWith({ ...refusal, details: { retry_after_s: retryAfterSeconds } });

  expect(outcome).toMatchObject({ retryAfterMs });
  expect(inBody.outcome).toMatchObject({ retryAfterMs });
});

test('spreads repeated calls by up to a fifth', async () => {
  vi.mocked(Math.random).mockReturnValue(1);
  const { outcome } = await lookUpWith({ kind: 'refusal', status: 429, code: 'share_busy' });

  expect(outcome).toMatchObject({ retryAfterMs: 6000 });
});

test('reads when the daily limit ends', async () => {
  const { outcome } = await lookUpWith({
    kind: 'refusal',
    status: 429,
    code: 'platform_daily_cap_reached',
    details: { resets_at: '2026-12-26T23:30:00Z' },
  });

  expect(outcome).toMatchObject({ retryAt: new Date('2026-12-26T23:30:00Z') });
});
