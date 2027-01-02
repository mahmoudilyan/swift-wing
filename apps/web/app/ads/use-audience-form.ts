import { adPlatforms, listClosingCountries } from '@swift-wing/shared';
import type { TickKind, TickNeeds } from '@swift-wing/shared';
import { useState } from 'react';
import type { SubmitEvent } from 'react';
import { describeClosing } from '../company/describe-countries.ts';
import { useTypedCountry } from '../company/use-typed-country.ts';
import { checkValues, findNobody, isAudienceField, readValues } from './audience-draft.ts';
import type {
  AudienceDraft,
  AudienceErrors,
  AudienceValues,
  DraftContext,
} from './audience-draft.ts';
import { keepSeenTicks, listShownTicks, readTicks, seeTick } from './audience-ticks.ts';
import type { ShownTick } from './audience-ticks.ts';
import { describeOpenTicks, notCounted } from './describe-ticks.ts';
import { useEstimate } from './use-estimate.ts';

export type FormAnswer = { error: string; field?: string | undefined } | undefined;

type AudienceFormOptions = {
  answer: FormAnswer;
  audienceId?: string;
  context: Omit<DraftContext, 'withPhone'>;
  start: AudienceDraft;
};

function readRefusal(
  answer: FormAnswer,
  isAsked: boolean,
): { errors: AudienceErrors; problem?: string } {
  if (answer === undefined) {
    return { errors: {} };
  }
  const { error, field } = answer;
  return isAudienceField(field) && (field !== 'companyCountries' || isAsked)
    ? { errors: { [field]: error } }
    : { errors: {}, problem: error };
}

function describeClosed(
  { companyCountries = [], platforms }: AudienceValues,
  { companyCountries: stored }: Pick<DraftContext, 'companyCountries'>,
) {
  return describeClosing(listClosingCountries(stored ?? companyCountries, platforms));
}

function canCountTicks({ companyCountries, listId }: AudienceValues, closedLine?: string) {
  return companyCountries?.length !== 0 && closedLine === undefined && listId !== null;
}

function hasLostList({ listId }: AudienceValues, { kept }: Pick<DraftContext, 'kept'>) {
  return kept !== null && listId === null;
}

type Counting = { isCounted: boolean; needs: TickNeeds | undefined; ticks: readonly ShownTick[] };

function describeUnsent(canCount: boolean, { isCounted, needs, ticks }: Counting) {
  return isCounted || !canCount ? describeOpenTicks(ticks, needs?.waitingFor ?? []) : notCounted;
}

function readFocusKey(pressCount: number, refusedField: string | undefined) {
  return pressCount === 0 && refusedField === undefined
    ? null
    : `${pressCount} ${refusedField ?? ''}`;
}

export function useAudienceForm({ answer, audienceId, context, start }: AudienceFormOptions) {
  const [draft, setDraft] = useState(start);
  const [withPhone, setWithPhone] = useState(0);
  const [pressCount, setPressCount] = useState(0);
  const [sent, setSent] = useState<string | null>(null);
  const typedCountry = useTypedCountry();

  const values = readValues(draft, { ...context, withPhone });
  const isListGone = hasLostList(values, context);
  const counting = useEstimate(isListGone ? values : { ...values, audienceId });
  const { estimate } = counting;
  if (estimate !== undefined && estimate.withPhone !== withPhone) {
    setWithPhone(estimate.withPhone);
  }

  const closedLine = describeClosed(values, context);
  const canCount = canCountTicks(values, closedLine);
  const needs = canCount ? estimate?.needs : undefined;
  const ticks = listShownTicks(needs, values, draft.ticks);
  const isCounted = needs !== undefined && !counting.isCounting;
  const body = JSON.stringify({ ...values, ticks: readTicks(needs, values, draft.ticks) });
  const shown = JSON.stringify({ ...values, companyCountries: draft.companyCountries });
  const isAsked = values.companyCountries !== undefined;
  const refusal = readRefusal(sent === shown ? answer : undefined, isAsked);
  const ownErrors = pressCount === 0 ? {} : checkValues(values, context);
  const errors: AudienceErrors = { ...refusal.errors, ...ownErrors };

  const change = (changes: Partial<AudienceDraft>) => {
    setDraft((current) => {
      const next = { ...current, ...changes };
      const choices = readValues(next, { ...context, withPhone });
      return { ...next, ticks: keepSeenTicks(next.ticks, choices) };
    });
  };
  const changeTick = (kind: TickKind, isTicked: boolean) => {
    const seen = needs === undefined || !isTicked ? undefined : seeTick(values, needs);
    change({ ticks: { ...draft.ticks, [kind]: seen } });
  };

  return {
    accounts: adPlatforms.flatMap((platform) => {
      const account = context.accounts.find((candidate) => candidate.platform === platform);
      return account === undefined ? [] : [{ account, platform }];
    }),
    body,
    change,
    changeTick,
    chosenCountries: draft.companyCountries,
    closedLine,
    context,
    counting,
    errors,
    focusKey: readFocusKey(pressCount, Object.keys(refusal.errors)[0]),
    hasNobody: findNobody(estimate),
    isListGone,
    matchChoices: draft.match,
    needs,
    ticks,
    unsentNote: describeUnsent(canCount, { isCounted, needs, ticks }),
    platformChoices: draft.platforms,
    isChanged: JSON.stringify(draft) !== JSON.stringify(start),
    problem: refusal.problem,
    typedCountry,
    values,
    submit: (event: SubmitEvent<HTMLFormElement>) => {
      const isCountryLeft = isAsked && typedCountry.isLeft;
      if (isCountryLeft || Object.keys(checkValues(values, context)).length > 0) {
        event.preventDefault();
        typedCountry.refuse();
        setPressCount((count) => count + 1);
        return;
      }
      setSent(shown);
    },
  };
}

export type AudienceForm = ReturnType<typeof useAudienceForm>;
