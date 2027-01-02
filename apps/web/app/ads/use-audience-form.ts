import { adPlatforms } from '@swift-wing/shared';
import { useState } from 'react';
import type { SubmitEvent } from 'react';
import { useTypedCountry } from '../company/use-typed-country.ts';
import { checkValues, findNobody, isAudienceField, readValues } from './audience-draft.ts';
import type { AudienceDraft, AudienceErrors, DraftContext } from './audience-draft.ts';
import { useEstimate } from './use-estimate.ts';

export type FormAnswer = { error: string; field?: string | undefined } | undefined;

type AudienceFormOptions = {
  answer: FormAnswer;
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

export function useAudienceForm({ answer, context, start }: AudienceFormOptions) {
  const [draft, setDraft] = useState(start);
  const [withPhone, setWithPhone] = useState(0);
  const [pressCount, setPressCount] = useState(0);
  const [sent, setSent] = useState<string | null>(null);
  const typedCountry = useTypedCountry();

  const values = readValues(draft, { ...context, withPhone });
  const counting = useEstimate(values);
  const { estimate } = counting;
  if (estimate !== undefined && estimate.withPhone !== withPhone) {
    setWithPhone(estimate.withPhone);
  }

  const body = JSON.stringify(values);
  const shown = JSON.stringify({ ...values, companyCountries: draft.companyCountries });
  const isAsked = values.companyCountries !== undefined;
  const refusal = readRefusal(sent === shown ? answer : undefined, isAsked);
  const ownErrors = pressCount === 0 ? {} : checkValues(values, context.names);
  const errors: AudienceErrors = { ...refusal.errors, ...ownErrors };
  const refusedField = Object.keys(refusal.errors)[0];

  const consent = {
    listId: values.listId,
    match: values.match,
    platforms: values.platforms,
  };
  const change = (changes: Partial<AudienceDraft>) => {
    setDraft((current) => {
      const next = { ...current, ...changes };
      const { hasGooglePermission, hasPermission } = readValues(next, { ...context, withPhone });
      return {
        ...next,
        permission: hasPermission ? next.permission : null,
        googlePermission: hasGooglePermission ? next.googlePermission : null,
      };
    });
  };

  return {
    accounts: adPlatforms.flatMap((platform) => {
      const account = context.accounts.find((candidate) => candidate.platform === platform);
      return account === undefined ? [] : [{ account, platform }];
    }),
    body,
    change,
    chosenCountries: draft.companyCountries,
    consent,
    context,
    counting,
    errors,
    focusKey:
      pressCount === 0 && refusedField === undefined ? null : `${pressCount} ${refusedField ?? ''}`,
    hasNobody: findNobody(estimate),
    matchChoices: draft.match,
    platformChoices: draft.platforms,
    isChanged: JSON.stringify(draft) !== JSON.stringify(start),
    problem: refusal.problem,
    typedCountry,
    values,
    submit: (event: SubmitEvent<HTMLFormElement>) => {
      const isCountryLeft = isAsked && typedCountry.isLeft;
      if (isCountryLeft || Object.keys(checkValues(values, context.names)).length > 0) {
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
