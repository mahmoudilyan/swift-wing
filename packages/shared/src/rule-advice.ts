import type { SearchAdvice } from './list-contract.ts';
import { listRules } from './list-rules.ts';
import type { InnerRuleGroup, RuleGroup } from './list-rules.ts';

export type RuleRemoval = { kind: 'rule' | 'group'; id: string; rules: RuleGroup };

function takeOutItem(group: RuleGroup, id: string): RuleGroup {
  return { ...group, rules: group.rules.filter((item) => item.id !== id) };
}

function takeOutInnerRules(group: RuleGroup, inner: InnerRuleGroup): RuleRemoval[] {
  return inner.rules.map(({ id }) => {
    const rules = inner.rules.filter((rule) => rule.id !== id);
    return {
      kind: 'rule',
      id,
      rules:
        rules.length === 0
          ? takeOutItem(group, inner.id)
          : {
              ...group,
              rules: group.rules.map((item) => (item.id === inner.id ? { ...inner, rules } : item)),
            },
    };
  });
}

export function listRemovals(group: RuleGroup): RuleRemoval[] {
  if (group.match === 'any') {
    return [];
  }
  return group.rules
    .flatMap((item): RuleRemoval[] =>
      item.kind === 'group' && item.match === 'all'
        ? takeOutInnerRules(group, item)
        : [{ kind: item.kind, id: item.id, rules: takeOutItem(group, item.id) }],
    )
    .filter(({ rules }) => rules.rules.length > 0);
}

export function chooseAdvice(
  group: RuleGroup,
  counted: readonly (Pick<RuleRemoval, 'kind' | 'id'> & { count: number })[],
): SearchAdvice {
  if (listRules(group).length === 1) {
    return { kind: 'only_rule' };
  }
  const largest = Math.max(0, ...counted.map(({ count }) => count));
  const guilty = counted.find(({ count }) => count === largest);
  return guilty === undefined || largest === 0
    ? { kind: 'none' }
    : { kind: guilty.kind, id: guilty.id, countWithout: largest };
}
