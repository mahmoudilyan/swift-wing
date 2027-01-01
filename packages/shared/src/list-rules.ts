import { z } from 'zod';
import { leadFieldLabels, leadFields } from './lead-fields.ts';
import { findCountryCode } from './lead-values.ts';

export const ruleFields = [...leadFields, 'company_uses', 'list'] as const;
export const ruleOperators = [
  'any_of',
  'none_of',
  'contains',
  'not_contains',
  'is',
  'is_not',
  'between',
  'over',
  'under',
  'is_empty',
  'is_not_empty',
] as const;

export const maximumGroups = 5;
export const maximumRulesInGroup = 10;
export const maximumRules = 20;
export const maximumRuleValues = 25;

const ruleId = z.string().regex(/^[a-z0-9]{1,12}$/);
const values = z.array(z.string().trim().min(1).max(100)).max(maximumRuleValues);
const size = z.number().int().min(1).max(10_000_000);
const match = z.enum(['all', 'any']);

export const ruleSchema = z.object({
  kind: z.literal('rule'),
  id: ruleId,
  field: z.enum(ruleFields),
  operator: z.enum(ruleOperators),
  values,
  from: size.optional(),
  to: size.optional(),
});

const innerGroupSchema = z.object({
  kind: z.literal('group'),
  id: ruleId,
  match,
  rules: z.array(ruleSchema),
});

export const groupSchema = z.object({
  kind: z.literal('group'),
  id: ruleId,
  match,
  rules: z.array(z.discriminatedUnion('kind', [ruleSchema, innerGroupSchema])),
});

export type Rule = z.output<typeof ruleSchema>;
export type RuleField = Rule['field'];
export type RuleOperator = Rule['operator'];
export type InnerRuleGroup = z.output<typeof innerGroupSchema>;
export type RuleGroup = z.output<typeof groupSchema>;
export type RuleOperators = Record<RuleField, readonly RuleOperator[]>;
export type RuleProblem = { path: (string | number)[]; message: string };

export const ruleFieldLabels: Record<RuleField, string> = {
  ...leadFieldLabels,
  company_uses: 'Company uses',
  list: 'List',
};

export const ruleOperatorLabels: Record<RuleOperator, string> = {
  any_of: 'is any of',
  none_of: 'is none of',
  contains: 'contains',
  not_contains: 'does not contain',
  is: 'is',
  is_not: 'is not',
  between: 'is between',
  over: 'is over',
  under: 'is under',
  is_empty: 'is empty',
  is_not_empty: 'is not empty',
};

const emptiness = ['is_empty', 'is_not_empty'] as const;
const text = ['any_of', 'contains', 'not_contains', ...emptiness] as const;
const choice = ['any_of', 'none_of', ...emptiness] as const;
const range = ['between', 'over', 'under'] as const;

export const peopleRuleOperators: RuleOperators = {
  name: [],
  company: [],
  job_title: ['any_of', 'none_of'],
  company_domain: ['any_of'],
  country: ['any_of'],
  industry: ['any_of', 'none_of'],
  company_size: range,
  linkedin_url: [],
  work_email: [],
  phone: [],
  agreed_to_ads_on: [],
  ads_agreement: [],
  company_uses: ['any_of', 'none_of'],
  list: [],
};

export const leadRuleOperators: RuleOperators = {
  name: text,
  company: text,
  job_title: text,
  company_domain: text,
  country: choice,
  industry: choice,
  company_size: [...range, 'is_empty'],
  linkedin_url: text,
  work_email: ['is', 'is_not', ...emptiness],
  phone: text,
  agreed_to_ads_on: emptiness,
  ads_agreement: text,
  company_uses: [],
  list: ['is', 'is_not'],
};

export const emailRuleValues = ['verified', 'not_verified'] as const;
const emailRuleValueSchema = z.enum(emailRuleValues);

const requiredBounds: Partial<Record<RuleOperator, readonly ('from' | 'to')[]>> = {
  between: ['from', 'to'],
  over: ['from'],
  under: ['to'],
};

function findRangeProblem(rule: Rule): RuleProblem | undefined {
  const { operator, from = 0, to = 0 } = rule;
  const missing = requiredBounds[operator]?.find((bound) => rule[bound] === undefined);
  if (missing !== undefined) {
    return { path: [missing], message: 'Enter a number.' };
  }
  if (operator === 'between' && from > to) {
    return { path: ['to'], message: 'Enter a number that is not below the first one.' };
  }
  return operator === 'under' && to < 2
    ? { path: ['to'], message: 'Enter at least 2.' }
    : undefined;
}

function isKnownValue(field: RuleField, value: string) {
  if (field === 'work_email') {
    return emailRuleValueSchema.safeParse(value).success;
  }
  return field !== 'list' || z.uuid().safeParse(value).success;
}

function findValueProblem(
  { field, values: chosen }: Rule,
  onlyKnownCountries: boolean,
): RuleProblem | undefined {
  if (chosen.length === 0) {
    return { path: ['values'], message: 'Add at least one value.' };
  }
  const unknown = chosen.findIndex((value) =>
    onlyKnownCountries && field === 'country'
      ? findCountryCode(value) === undefined
      : !isKnownValue(field, value),
  );
  return unknown === -1
    ? undefined
    : { path: ['values', unknown], message: 'Choose a value from the list.' };
}

function findRuleProblem(rule: Rule, operators: RuleOperators): RuleProblem | undefined {
  const { field, operator } = rule;
  if (!operators[field].includes(operator)) {
    return {
      path: ['operator'],
      message: `“${ruleOperatorLabels[operator]}” cannot be used with ${ruleFieldLabels[field]}.`,
    };
  }
  if (operator === 'is_empty' || operator === 'is_not_empty') {
    return undefined;
  }
  return requiredBounds[operator] !== undefined
    ? findRangeProblem(rule)
    : findValueProblem(rule, operators === peopleRuleOperators);
}

export function listRules(group: RuleGroup) {
  return group.rules.flatMap((item, index): { rule: Rule; path: (string | number)[] }[] =>
    item.kind === 'rule'
      ? [{ rule: item, path: ['rules', index] }]
      : item.rules.map((rule, position) => ({ rule, path: ['rules', index, 'rules', position] })),
  );
}

function findSizeProblems(group: RuleGroup): RuleProblem[] {
  const groups = group.rules.flatMap((item, index) =>
    item.kind === 'group' ? [{ rules: item.rules, path: ['rules', index, 'rules'] }] : [],
  );
  const ruleCount = listRules(group).length;
  const problems: [boolean, RuleProblem][] = [
    [ruleCount === 0, { path: ['rules'], message: 'Add at least one rule.' }],
    [ruleCount > maximumRules, { path: ['rules'], message: `Use at most ${maximumRules} rules.` }],
    [
      groups.length > maximumGroups,
      { path: ['rules'], message: `Use at most ${maximumGroups} groups.` },
    ],
    ...groups.flatMap(({ rules, path }): [boolean, RuleProblem][] => [
      [rules.length === 0, { path, message: 'Add at least one rule.' }],
      [
        rules.length > maximumRulesInGroup,
        { path, message: `Use at most ${maximumRulesInGroup} rules in a group.` },
      ],
    ]),
  ];
  return problems.flatMap(([isProblem, problem]) => (isProblem ? [problem] : []));
}

function hasRepeatedId(group: RuleGroup) {
  const ids = group.rules.flatMap((item) =>
    item.kind === 'rule' ? [item.id] : [item.id, ...item.rules.map(({ id }) => id)],
  );
  return new Set([group.id, ...ids]).size <= ids.length;
}

function findRuleProblems(group: RuleGroup, operators: RuleOperators): RuleProblem[] {
  const repeated = hasRepeatedId(group)
    ? [{ path: ['rules'], message: 'Every rule needs its own ID.' }]
    : [];
  const ruleProblems = listRules(group).flatMap(({ rule, path }) => {
    const problem = findRuleProblem(rule, operators);
    return problem === undefined ? [] : [{ ...problem, path: [...path, ...problem.path] }];
  });
  return [...findSizeProblems(group), ...repeated, ...ruleProblems];
}

export function findPeopleRuleProblems(group: RuleGroup) {
  return findRuleProblems(group, peopleRuleOperators);
}

export function findLeadRuleProblems(group: RuleGroup) {
  return findRuleProblems(group, leadRuleOperators);
}

export const peopleRulesSchema = groupSchema.superRefine((group, context) => {
  for (const problem of findPeopleRuleProblems(group)) {
    context.addIssue({ code: 'custom', ...problem });
  }
});

export const leadRulesSchema = groupSchema.superRefine((group, context) => {
  for (const problem of findLeadRuleProblems(group)) {
    context.addIssue({ code: 'custom', ...problem });
  }
});
