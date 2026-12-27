import { readDataSource } from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import { compilePeopleQuery } from '@swift-wing/enrichment';
import type { RuleGroup } from '@swift-wing/shared';
import { HttpError } from '../http-error.ts';

export async function requirePeopleSource(database: Database, rules: RuleGroup) {
  const query = compilePeopleQuery(rules);
  if (query.kind === 'refused') {
    throw new HttpError(400, query.message, { code: 'rule_refused', ruleId: query.ruleId });
  }
  if (((await readDataSource(database))?.mode ?? 'off') === 'off') {
    throw new HttpError(503, 'Finding people is not set up on this server.', {
      code: 'search_not_set_up',
    });
  }
}
