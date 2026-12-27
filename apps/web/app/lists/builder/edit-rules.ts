import {
  findLeadRuleProblems,
  findPeopleRuleProblems,
  leadRuleOperators,
  listRules,
  peopleRuleOperators,
  ruleFields,
} from '@swift-wing/shared';
import type {
  InnerRuleGroup,
  Rule,
  RuleField,
  RuleGroup,
  RuleOperator,
  RuleOperators,
  RuleProblem,
} from '@swift-wing/shared';

export type PeopleSource = 'people' | 'leads';
export type RuleRow = RuleGroup['rules'][number];

type Kind = { operators: RuleOperators; findProblems: (group: RuleGroup) => RuleProblem[] };

const kinds: Record<PeopleSource, Kind> = {
  people: { operators: peopleRuleOperators, findProblems: findPeopleRuleProblems },
  leads: { operators: leadRuleOperators, findProblems: findLeadRuleProblems },
};

export const topGroupId = 'top';

function createRule(id: string): Rule {
  return { kind: 'rule', id, field: 'job_title', operator: 'any_of', values: [] };
}

export function createRules(): RuleGroup {
  return { kind: 'group', id: topGroupId, match: 'all', rules: [createRule('r1')] };
}

function createIds(group: RuleGroup) {
  const ids = group.rules.flatMap((item) =>
    item.kind === 'rule' ? [item.id] : [item.id, ...item.rules.map(({ id }) => id)],
  );
  const last = Math.max(0, ...ids.map((id) => Number(/^r(\d+)$/.exec(id)?.[1] ?? 0)));
  return (position: number) => `r${last + position}`;
}

function changeInnerGroups(group: RuleGroup, change: (inner: InnerRuleGroup) => InnerRuleGroup) {
  return {
    ...group,
    rules: group.rules.map((item) => (item.kind === 'group' ? change(item) : item)),
  };
}

export function addRule(group: RuleGroup, groupId: string) {
  const id = createIds(group)(1);
  const rule = createRule(id);
  const rules =
    groupId === group.id
      ? { ...group, rules: [...group.rules, rule] }
      : changeInnerGroups(group, (inner) =>
          inner.id === groupId ? { ...inner, rules: [...inner.rules, rule] } : inner,
        );
  return { rules, ruleId: id };
}

export function addGroup(group: RuleGroup) {
  const createId = createIds(group);
  const ruleId = createId(2);
  const inner: InnerRuleGroup = {
    kind: 'group',
    id: createId(1),
    match: 'any',
    rules: [createRule(ruleId)],
  };
  return { rules: { ...group, rules: [...group.rules, inner] }, ruleId };
}

export function changeRule(group: RuleGroup, changed: Rule): RuleGroup {
  const replace = (rule: Rule) => (rule.id === changed.id ? changed : rule);
  return {
    ...group,
    rules: group.rules.map((item) =>
      item.kind === 'rule' ? replace(item) : { ...item, rules: item.rules.map(replace) },
    ),
  };
}

export function toggleMatch(group: RuleGroup, groupId: string): RuleGroup {
  const toggle = <Group extends RuleGroup | InnerRuleGroup>(item: Group): Group => ({
    ...item,
    match: item.match === 'all' ? 'any' : 'all',
  });
  return groupId === group.id
    ? toggle(group)
    : changeInnerGroups(group, (inner) => (inner.id === groupId ? toggle(inner) : inner));
}

export function takeOut(group: RuleGroup, id: string): RuleGroup {
  const rules = group.rules.flatMap((item): RuleRow[] => {
    if (item.id === id) {
      return [];
    }
    if (item.kind === 'rule') {
      return [item];
    }
    const left = item.rules.filter((rule) => rule.id !== id);
    return left.length === 0 ? [] : [{ ...item, rules: left }];
  });
  return { ...group, rules: rules.length === 0 ? [createRule(createIds(group)(1))] : rules };
}

export function listFields(source: PeopleSource) {
  const { operators } = kinds[source];
  return ruleFields.filter((field) => operators[field].length > 0);
}

export function listOperators(source: PeopleSource, field: RuleField) {
  return kinds[source].operators[field];
}

export function changeField(rule: Rule, field: RuleField, source: PeopleSource): Rule {
  const operators = listOperators(source, field);
  const operator = operators.includes(rule.operator) ? rule.operator : operators[0];
  return {
    kind: 'rule',
    id: rule.id,
    field,
    operator: operator ?? rule.operator,
    values: [],
  };
}

export function changeOperator({ from, to, ...rule }: Rule, operator: RuleOperator): Rule {
  switch (operator) {
    case 'between':
      return { ...rule, operator, from, to };
    case 'over':
      return { ...rule, operator, from };
    case 'under':
      return { ...rule, operator, to };
    default:
      return { ...rule, operator };
  }
}

export function findRuleProblem(rule: Rule, source: PeopleSource) {
  const group: RuleGroup = { kind: 'group', id: topGroupId, match: 'all', rules: [rule] };
  return kinds[source].findProblems(group)[0]?.message;
}

export function findIncompleteRules(group: RuleGroup, source: PeopleSource) {
  return new Map(
    listRules(group).flatMap(({ rule }) => {
      const problem = findRuleProblem(rule, source);
      return problem === undefined ? [] : [[rule.id, problem] as const];
    }),
  );
}

export function keepCompleteRules(group: RuleGroup, source: PeopleSource): RuleGroup | null {
  const isComplete = (rule: Rule) => findRuleProblem(rule, source) === undefined;
  const rules = group.rules.flatMap((item): RuleRow[] => {
    if (item.kind === 'rule') {
      return isComplete(item) ? [item] : [];
    }
    const complete = item.rules.filter(isComplete);
    return complete.length === 0 ? [] : [{ ...item, rules: complete }];
  });
  return rules.length === 0 ? null : { ...group, rules };
}

export function findRule(group: RuleGroup, id: string | null) {
  return listRules(group).find(({ rule }) => rule.id === id)?.rule;
}
