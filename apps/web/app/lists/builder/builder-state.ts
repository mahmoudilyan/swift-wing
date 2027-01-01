import { listRules, maximumGroups, maximumRules, maximumRulesInGroup } from '@swift-wing/shared';
import type { Rule, RuleGroup } from '@swift-wing/shared';
import type { MatchQuestion } from './ask-match.ts';
import { suggestAmount, suggestCompanies } from './check-new-list.ts';
import type { Match } from './describe-match.ts';
import {
  addGroup,
  addRule,
  changeRule,
  createRules,
  keepCompleteRules,
  takeOut,
  toggleMatch,
  topGroupId,
} from './edit-rules.ts';
import type { PeopleSource } from './edit-rules.ts';

export type FocusRequest = { target: 'add' | 'count' | 'field' | 'remove'; ruleId: string };
export type BuilderState = {
  rules: Record<PeopleSource, RuleGroup>;
  leaveOutKnown: boolean;
  leaveOutDoNotContact: boolean;
  isLive: boolean;
  name: string;
  typedAmount: number | null | undefined;
  typedCompanies: number | null | undefined;
  focus: FocusRequest | null;
};
export type BuilderAction = { source: PeopleSource } & (
  | { kind: 'add-group' }
  | { kind: 'add-rule'; groupId: string }
  | { kind: 'change-rule'; rule: Rule }
  | { kind: 'edit'; part: Partial<Omit<BuilderState, 'focus' | 'rules'>> }
  | { kind: 'take-out'; id: string; isAdvised?: boolean }
  | { kind: 'toggle-match'; groupId: string }
);

export function startBuilder(): BuilderState {
  return {
    rules: { people: createRules(), leads: createRules() },
    leaveOutKnown: true,
    leaveOutDoNotContact: true,
    isLive: true,
    name: '',
    typedAmount: undefined,
    typedCompanies: undefined,
    focus: null,
  };
}

function findFocusAfter(rules: RuleGroup, id: string): FocusRequest {
  const ids = listRules(rules).map(({ rule }) => rule.id);
  const before = ids[ids.indexOf(id) - 1];
  return before === undefined
    ? { target: 'add', ruleId: '' }
    : { target: 'remove', ruleId: before };
}

export function changeBuilder(state: BuilderState, action: BuilderAction): BuilderState {
  const { source } = action;
  const current = state.rules[source];
  const keep = (rules: RuleGroup, focus: FocusRequest | null): BuilderState => ({
    ...state,
    rules: { ...state.rules, [source]: rules },
    focus,
  });
  switch (action.kind) {
    case 'add-group': {
      const { rules, ruleId } = addGroup(current);
      return keep(rules, { target: 'field', ruleId });
    }
    case 'add-rule': {
      const { rules, ruleId } = addRule(current, action.groupId);
      return keep(rules, { target: 'field', ruleId });
    }
    case 'change-rule':
      return keep(changeRule(current, action.rule), null);
    case 'edit':
      return { ...state, ...action.part };
    case 'take-out':
      return keep(
        takeOut(current, action.id),
        action.isAdvised === true
          ? { target: 'count', ruleId: '' }
          : findFocusAfter(current, action.id),
      );
    case 'toggle-match':
      return keep(toggleMatch(current, action.groupId), null);
  }
}

export function askAbout(state: BuilderState, source: PeopleSource): MatchQuestion | null {
  const rules = keepCompleteRules(state.rules[source], source);
  if (rules === null) {
    return null;
  }
  const { leaveOutDoNotContact, leaveOutKnown } = state;
  return source === 'leads'
    ? { source, rules }
    : { source, rules, leaveOutDoNotContact, leaveOutKnown };
}

type Typed = Pick<BuilderState, 'typedAmount' | 'typedCompanies'>;

export function readAmounts(
  { typedAmount, typedCompanies }: Typed,
  match: Match | null,
  creditsLeft: number | null,
) {
  if (match === null) {
    return { amount: typedAmount ?? null, companies: null };
  }
  const wish = { match, creditsLeft };
  const companies = typedCompanies === undefined ? suggestCompanies(wish) : typedCompanies;
  return {
    amount: typedAmount === undefined ? suggestAmount({ ...wish, companies }) : typedAmount,
    companies: match.companyCount === null ? null : companies,
  };
}

export function findRoom(group: RuleGroup) {
  const isFull = listRules(group).length >= maximumRules;
  const groups = group.rules.flatMap((item) => (item.kind === 'group' ? [item] : []));
  return {
    canAddGroup: !isFull && groups.length < maximumGroups,
    fullGroups: new Set([
      ...(isFull ? [topGroupId] : []),
      ...groups
        .filter(({ rules }) => isFull || rules.length >= maximumRulesInGroup)
        .map(({ id }) => id),
    ]),
  };
}
