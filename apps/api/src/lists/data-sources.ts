import { readDataSource } from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import { planPeople } from '@swift-wing/enrichment';
import type { RuleGroup } from '@swift-wing/shared';
import { HttpError } from '../http-error.ts';

async function requireSource(database: Database, message: string) {
  if (((await readDataSource(database))?.mode ?? 'off') === 'off') {
    throw new HttpError(503, message, { code: 'search_not_set_up' });
  }
}

export function requireToolSource(database: Database) {
  return requireSource(database, 'Looking up tools is not set up on this server.');
}

export function requireCompanySource(database: Database) {
  return requireSource(database, 'Finding companies is not set up on this server.');
}

export async function requirePeopleSource(database: Database, rules: RuleGroup) {
  const plan = planPeople(rules);
  if (plan.kind === 'refused') {
    throw new HttpError(400, plan.message, { code: 'rule_refused', ruleId: plan.ruleId });
  }
  await requireSource(database, 'Finding people is not set up on this server.');
  return plan;
}
