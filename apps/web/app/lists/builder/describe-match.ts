import { listRules, ruleFieldLabels } from '@swift-wing/shared';
import type { Rule, RuleField, RuleGroup, SearchAdvice } from '@swift-wing/shared';
import { formatNumber } from '../../format-count.ts';
import { nameGroup } from './describe-rule.ts';
import type { PeopleSource } from './edit-rules.ts';

export type Person = { name: string; jobTitle: string; company: string };
export type Match = {
  matchCount: number;
  isExact: boolean;
  totalCount: number | null;
  companyCount: number | null;
  people: readonly Person[];
  advice: SearchAdvice | null;
};
export type Advice = { title: string; text: string; removal: { id: string; label: string } | null };

const lastWords: Partial<Record<RuleField, string>> = {
  job_title: 'another title',
  country: 'another country',
  industry: 'another industry',
  company_uses: 'another product',
  list: 'another list',
};

const nouns = {
  people: { one: 'person', many: 'people' },
  leads: { one: 'lead', many: 'leads' },
  companies: { one: 'company', many: 'companies' },
} as const;

function findNoun({ companyCount }: Match, source: PeopleSource) {
  return companyCount === null ? source : 'companies';
}

function countMatches(count: number, source: keyof typeof nouns) {
  return count === 1
    ? `1 ${nouns[source].one} matches`
    : `${formatNumber(count)} ${nouns[source].many} match`;
}

export function describeCount({ matchCount, isExact }: Match) {
  return isExact ? formatNumber(matchCount) : `About ${formatNumber(matchCount)}`;
}

function describeShown({ companyCount, matchCount, people }: Match) {
  if (people.length === 0) {
    return '';
  }
  if (companyCount !== null) {
    return people.length === 1
      ? ' One person at the first one is below.'
      : ` ${people.length} people at the first one are below.`;
  }
  if (people.length === matchCount) {
    return matchCount === 1 ? '' : ' All of them are below.';
  }
  return people.length === 1
    ? ' The first one is below.'
    : ` The first ${people.length} are below.`;
}

export function describeWords(match: Match, source: PeopleSource) {
  const { matchCount, totalCount } = match;
  const noun = findNoun(match, source);
  const subject =
    totalCount === null || matchCount === 0
      ? nouns[noun][matchCount === 1 ? 'one' : 'many']
      : `of ${formatNumber(totalCount)} ${nouns[source][totalCount === 1 ? 'one' : 'many']}`;
  const verb = matchCount === 1 ? 'matches' : 'match';
  return matchCount === 0 ? `${subject} ${verb}` : `${subject} ${verb}.${describeShown(match)}`;
}

export function describeMatchCount(match: Match, source: PeopleSource) {
  const words = countMatches(match.matchCount, findNoun(match, source));
  return match.isExact ? words : `About ${words}`;
}

function suggest({ field, operator }: Rule) {
  if (field === 'company_size') {
    return operator === 'under' ? 'a bigger size' : 'a smaller size';
  }
  return lastWords[field] ?? 'another value';
}

function adviseRemoval(
  { id, kind, countWithout }: Extract<SearchAdvice, { countWithout: number }>,
  { rules, source }: { rules: RuleGroup; source: PeopleSource },
): Advice | null {
  const without = `Without that ${kind}, ${countMatches(countWithout, source)}.`;
  if (kind === 'group') {
    const group = rules.rules.find((item) => item.id === id);
    return group?.kind === 'group'
      ? {
          title: `${nameGroup(group)} leaves nobody`,
          text: `${without} Take it out, or try other values.`,
          removal: { id, label: 'Take out the group' },
        }
      : null;
  }
  const rule = listRules(rules).find((item) => item.rule.id === id)?.rule;
  if (rule === undefined) {
    return null;
  }
  const name = ruleFieldLabels[rule.field];
  return {
    title: `${name} leaves nobody`,
    text: `${without} Take it out, or try ${suggest(rule)}.`,
    removal: { id, label: `Take out ${name}` },
  };
}

export function describeAdvice(
  advice: SearchAdvice | null,
  place: { rules: RuleGroup; source: PeopleSource },
): Advice | null {
  switch (advice?.kind) {
    case undefined:
      return null;
    case 'rule':
    case 'group':
      return adviseRemoval(advice, place);
    case 'only_rule': {
      const field = listRules(place.rules)[0]?.rule.field ?? 'job_title';
      return {
        title: `${ruleFieldLabels[field]} matches nobody`,
        text: 'Check the spelling, or try another value.',
        removal: null,
      };
    }
    case 'none':
      return {
        title: 'These rules leave nobody',
        text: 'Taking out one rule is not enough. Try wider values.',
        removal: null,
      };
  }
}

export function describeSettledMatch(match: Match, advice: Advice | null, source: PeopleSource) {
  const count = describeMatchCount(match, source);
  return advice === null ? count : `${count}. ${advice.title}. ${advice.text}`;
}
