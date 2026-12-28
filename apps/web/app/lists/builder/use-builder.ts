import type { ListBuilder } from '@swift-wing/shared';
import { useCallback, useReducer, useState } from 'react';
import { useSearchParams } from 'react-router';
import { readSource, writeSource } from '../read-source.ts';
import type { LeadSource } from '../read-source.ts';
import { useDataSource } from '../../shell/data-source.tsx';
import { askAbout, changeBuilder, readAmount, startBuilder } from './builder-state.ts';
import type { BuilderAction, BuilderState } from './builder-state.ts';
import { findAmountProblem, findSizeProblem } from './check-new-list.ts';
import { describeAdvice } from './describe-match.ts';
import type { Advice, Match } from './describe-match.ts';
import { findIncompleteRules } from './edit-rules.ts';
import type { PeopleSource } from './edit-rules.ts';
import { useMatch } from './use-match.ts';
import type { MatchState } from './use-match.ts';

type WithoutSource<Action> = Action extends unknown ? Omit<Action, 'source'> : never;
export type BuilderChange = WithoutSource<BuilderAction>;

function findMatch(state: MatchState): Match | null {
  return state.phase === 'settled' || state.phase === 'counting' ? state.match : null;
}

type Facts = {
  amount: number | null;
  builder: ListBuilder;
  match: Match | null;
  source: PeopleSource;
  state: BuilderState;
};

function findProblems({ amount, builder, match, source, state }: Facts) {
  const isPeople = source === 'people';
  return {
    name: builder.into === null && state.name.trim() === '' ? 'Enter a list name.' : undefined,
    amount:
      isPeople && match !== null
        ? findAmountProblem(amount, { match, creditsLeft: builder.creditsLeft })
        : undefined,
    size: isPeople || match === null ? undefined : findSizeProblem(match),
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

export function useBuilder(builder: ListBuilder) {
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
  const amount = readAmount(state, match, builder.creditsLeft);
  const problems = findProblems({ amount, builder, match, source, state });
  const change = useCallback(
    (action: BuilderChange) => {
      dispatch({ ...action, source });
    },
    [source],
  );

  return {
    advice,
    amount,
    askAgain,
    attempt,
    builder,
    change,
    guilty: findGuilty(matchState, advice),
    isBlocked,
    isReady: matchState.phase === 'settled' && matchState.match.matchCount > 0,
    match,
    matchState,
    problems,
    rules,
    shownProblems: attempt === 0 ? undefined : problems,
    showProblems: () => {
      setAttempt((current) => current + 1);
    },
    source,
    state,
    chooseSource: (next: LeadSource) => {
      setAttempt(0);
      setParameters(writeSource(next), {
        defaultShouldRevalidate: false,
        preventScrollReset: true,
        replace: true,
      });
    },
  };
}

export type Builder = ReturnType<typeof useBuilder>;

export function hasProblem({ amount, name, rules, size }: BuilderProblems) {
  return amount !== undefined || name !== undefined || size !== undefined || rules.size > 0;
}
