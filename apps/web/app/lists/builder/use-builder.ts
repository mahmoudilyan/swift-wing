import type { ListBuilder, TechnologySlug } from '@swift-wing/shared';
import { useCallback, useReducer, useState } from 'react';
import { useSearchParams } from 'react-router';
import { readSource, writeSource } from '../read-source.ts';
import type { LeadSource } from '../read-source.ts';
import { useDataSource } from '../../shell/data-source.tsx';
import { askAbout, changeBuilder, readAmounts, startBuilder } from './builder-state.ts';
import type { BuilderAction, BuilderState } from './builder-state.ts';
import { findAmountProblem, findCompaniesProblem, findSizeProblem } from './check-new-list.ts';
import { describeAdvice } from './describe-match.ts';
import type { Advice, Match } from './describe-match.ts';
import { findIncompleteRules } from './edit-rules.ts';
import type { PeopleSource } from './edit-rules.ts';
import { findOwnTools } from './own-tools.ts';
import { useMatch } from './use-match.ts';
import type { MatchState } from './use-match.ts';

type WithoutSource<Action> = Action extends unknown ? Omit<Action, 'source'> : never;
export type BuilderChange = WithoutSource<BuilderAction>;

function findMatch(state: MatchState): Match | null {
  return state.phase === 'settled' || state.phase === 'counting' ? state.match : null;
}

type Facts = {
  amount: number | null;
  companies: number | null;
  builder: ListBuilder;
  match: Match | null;
  source: PeopleSource;
  state: BuilderState;
};

function findPeopleProblems({ amount, builder, companies, match, source }: Facts) {
  if (source === 'leads' || match === null) {
    return { amount: undefined, companies: undefined };
  }
  const wish = { match, creditsLeft: builder.creditsLeft };
  const problem = findCompaniesProblem(companies, wish);
  return {
    amount: problem === undefined ? findAmountProblem(amount, { ...wish, companies }) : undefined,
    companies: problem,
  };
}

function findProblems(facts: Facts) {
  const { builder, match, source, state } = facts;
  return {
    ...findPeopleProblems(facts),
    name: builder.into === null && state.name.trim() === '' ? 'Enter a list name.' : undefined,
    size: source === 'people' || match === null ? undefined : findSizeProblem(match),
    rules: findIncompleteRules(state.rules[source], source),
  };
}

export type BuilderProblems = ReturnType<typeof findProblems>;

function findGuilty(matchState: MatchState, advice: Advice | null) {
  if (matchState.phase === 'failed' && matchState.ruleId !== null) {
    return { id: matchState.ruleId, message: matchState.message ?? '', isShown: true };
  }
  const guilty = matchState.phase === 'settled' ? matchState.match.advice : null;
  return advice !== null && guilty !== null && 'id' in guilty
    ? { id: guilty.id, message: advice.title, isShown: false }
    : null;
}

type FindCompanies = (technologies: readonly TechnologySlug[]) => void;

export function useBuilder(builder: ListBuilder, onFindCompanies: FindCompanies) {
  const [parameters, setParameters] = useSearchParams();
  const [state, dispatch] = useReducer(changeBuilder, undefined, startBuilder);
  const [attempt, setAttempt] = useState(0);
  const isOff = useDataSource().mode === 'off';
  const chosen = readSource(parameters, builder.into !== null);
  const source: PeopleSource = chosen === 'leads' ? 'leads' : 'people';
  const isBlocked = source === 'people' ? isOff : builder.peopleCount === 0;
  const { state: matchState, askAgain } = useMatch(
    isBlocked || chosen === 'companies' ? null : askAbout(state, source),
  );
  const match = findMatch(matchState);
  const rules = state.rules[source];
  const advice =
    matchState.phase === 'settled'
      ? describeAdvice(matchState.match.advice, { rules, source })
      : null;
  const { amount, companies } = readAmounts(state, match, builder.creditsLeft);
  const problems = findProblems({ amount, companies, builder, match, source, state });
  const change = useCallback(
    (action: BuilderChange) => {
      dispatch({ ...action, source });
    },
    [source],
  );

  function chooseSource(next: LeadSource) {
    setAttempt(0);
    setParameters(writeSource(next), {
      defaultShouldRevalidate: false,
      preventScrollReset: true,
      replace: true,
    });
  }

  return {
    advice,
    amount,
    askAgain,
    attempt,
    builder,
    change,
    chooseSource,
    companies,
    findCompanies: (technologies: readonly TechnologySlug[]) => {
      onFindCompanies(technologies);
      chooseSource('companies');
    },
    guilty: findGuilty(matchState, advice),
    isBlocked,
    isReady: matchState.phase === 'settled' && matchState.match.matchCount > 0,
    match,
    matchState,
    ownTools: source === 'people' ? findOwnTools(rules) : null,
    problems,
    rules,
    shownProblems: attempt === 0 ? undefined : problems,
    showProblems: () => {
      setAttempt((current) => current + 1);
    },
    source,
    state,
  };
}

export type Builder = ReturnType<typeof useBuilder>;

export function hasProblem({ rules, ...fields }: BuilderProblems) {
  return rules.size > 0 || Object.values(fields).some((problem) => problem !== undefined);
}
