import type { AccountReason, FinalReason } from './outcomes.ts';

export type RefusalRule =
  | { kind: 'wait'; reason: 'busy' | 'rate_limited' | 'still_running' }
  | { kind: 'wait_until_tomorrow' }
  | { kind: 'account'; scope: 'server' | 'workspace'; reason: AccountReason }
  | { kind: 'final'; reason: FinalReason }
  | { kind: 'answer_lost' };

const tokenRejected: RefusalRule = { kind: 'account', scope: 'server', reason: 'token_rejected' };
const sourceError: RefusalRule = { kind: 'final', reason: 'source_error' };

const rules: readonly (readonly [RefusalRule, readonly string[]])[] = [
  [
    { kind: 'wait', reason: 'busy' },
    [
      'share_busy',
      'org_concurrency_limit',
      'team_backpressure',
      'upstream_busy',
      'platform_cap_unavailable',
      'member_spend_cap_unavailable',
      'tag_budget_unavailable',
      'trial_allowance_unavailable',
      'suppression_answer_timeout',
    ],
  ],
  [
    { kind: 'wait', reason: 'rate_limited' },
    ['provider_rate_limited', 'org_rate_limit', 'suppression_refusal_limit'],
  ],
  [{ kind: 'wait_until_tomorrow' }, ['trial_allowance_reached']],
  [
    { kind: 'account', scope: 'server', reason: 'balance_empty' },
    ['insufficient_balance', 'funds_required'],
  ],
  [
    { kind: 'account', scope: 'server', reason: 'daily_cap' },
    ['platform_daily_cap_reached', 'member_spend_cap_reached'],
  ],
  [
    { kind: 'account', scope: 'workspace', reason: 'workspace_cap' },
    ['tag_spend_cap_reached', 'tag_blocked'],
  ],
  [{ kind: 'final', reason: 'opted_out' }, ['opted_out', 'opted_out_answer']],
  [
    { kind: 'final', reason: 'source_unavailable' },
    [
      'route_max_cost',
      'own_key_required',
      'capability_pinned',
      'provider_capacity_unavailable',
      'target_not_found',
    ],
  ],
  [sourceError, ['catalog_parameter_invalid', 'suppression_answer_unreadable']],
];

const rulesByCode = new Map(rules.flatMap(([rule, codes]) => codes.map((code) => [code, rule])));

export function isTregCode(code: string) {
  return rulesByCode.has(code) || code.startsWith('idempotency_');
}

export function findRefusalRule(status: number, code: string | null): RefusalRule {
  if (status === 401) {
    return tokenRejected;
  }
  const rule = rulesByCode.get(code ?? '');
  if (rule !== undefined) {
    return rule;
  }
  const isAnswerLost =
    status === 410 ||
    /^idempotency_.*(lost|too_large|not_retained|outcome_unknown)$/.test(code ?? '');
  if (isAnswerLost) {
    return { kind: 'answer_lost' };
  }
  return status === 409 ? { kind: 'wait', reason: 'still_running' } : sourceError;
}
