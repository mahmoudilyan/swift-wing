import type { ListBuilder } from '@swift-wing/shared';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useSettledAnswer } from '../builder/use-settled-answer.ts';
import { readSource } from '../read-source.ts';
import { useDataSource } from '../../shell/data-source.tsx';
import { askCompanies } from './ask-companies.ts';
import type { CompanyAnswer, CompanyQuestion } from './ask-companies.ts';
import {
  changeCompanyForm,
  readCompanyQuery,
  startCompanyForm,
  suggestName,
} from './company-form.ts';
import type { CompanyForm } from './company-form.ts';
import { countMatch, findAmountProblem, suggestAmount } from './describe-companies.ts';
import type { CompanyMatch } from './describe-companies.ts';

const pauseMs = 600;

export type CompanyMatchState =
  | { phase: 'counting'; match: CompanyMatch | null }
  | { phase: 'failed'; message: string | null }
  | { phase: 'idle' }
  | { phase: 'settled'; match: CompanyMatch };

type Answered = { answer: CompanyAnswer } | null;

function readMatchState(
  question: CompanyQuestion | null,
  { kept, settled }: { kept: Answered; settled: Answered },
): CompanyMatchState {
  if (question === null) {
    return { phase: 'idle' };
  }
  if (settled === null) {
    const earlier = kept?.answer;
    return {
      phase: 'counting',
      match: earlier !== undefined && 'match' in earlier ? earlier.match : null,
    };
  }
  return 'match' in settled.answer
    ? { phase: 'settled', match: settled.answer.match }
    : { phase: 'failed', message: settled.answer.problem };
}

function readQuestion(form: CompanyForm): CompanyQuestion | null {
  const { countries, match, seenWithinDays, technologies } = form;
  return technologies.length === 0 ? null : { countries, match, seenWithinDays, technologies };
}

type Sources = { facts: ListBuilder; form: CompanyForm; match: CompanyMatch | null };

function readOutcome({ facts, form, match }: Sources) {
  const { creditsLeft, into } = facts;
  const query = readCompanyQuery(form);
  const total = query === null || match === null ? null : countMatch(query, match);
  const suggested = total === null ? null : suggestAmount({ total, creditsLeft });
  const amount = form.typedAmount === undefined ? suggested : form.typedAmount;
  const name = form.name ?? suggestName(form);
  return {
    amount,
    name,
    problems: {
      name: into === null && name.trim() === '' ? 'Enter a list name.' : undefined,
      amount: total === null ? undefined : findAmountProblem(amount, { total, creditsLeft }),
    },
    query,
    total,
  };
}

export function useCompanyBuilder(facts: ListBuilder) {
  const [parameters] = useSearchParams();
  const [form, setForm] = useState(() => startCompanyForm(parameters));
  const [attempt, setAttempt] = useState(0);
  const [startCount, setStartCount] = useState(0);
  const isOff = useDataSource().mode === 'off';
  const isChosen = readSource(parameters, facts.into !== null) === 'companies';
  const question = isOff || !isChosen ? null : readQuestion(form);
  const { askAgain, kept, settled } = useSettledAnswer(question, {
    ask: askCompanies,
    failure: { problem: null },
    isKept: (answer) => 'match' in answer,
    pauseMs,
  });
  const matchState = readMatchState(question, { kept, settled });
  const match = 'match' in matchState ? matchState.match : null;
  const outcome = readOutcome({ facts, form, match });

  return {
    ...outcome,
    askAgain,
    attempt,
    change: (part: Partial<CompanyForm>) => {
      setForm((current) => changeCompanyForm(current, part));
    },
    facts,
    form,
    isOff,
    isReady: matchState.phase === 'settled' && (outcome.total?.count ?? 0) > 0,
    match,
    matchState,
    shownProblems: attempt === 0 ? undefined : outcome.problems,
    showProblems: () => {
      setAttempt((current) => current + 1);
    },
    start: (search: string) => {
      setAttempt(0);
      setForm(startCompanyForm(new URLSearchParams(search)));
      setStartCount((current) => current + 1);
    },
    startCount,
  };
}

export type CompanyBuilder = ReturnType<typeof useCompanyBuilder>;
