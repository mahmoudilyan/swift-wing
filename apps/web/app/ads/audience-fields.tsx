import {
  describePermission,
  googlePermissionLabel,
  permissionLabel,
  platformLabels,
} from '@swift-wing/shared';
import type { AdPlatform, AudienceMatch, PlatformConnection } from '@swift-wing/shared';
import { ChoiceRow, PlatformRow, SelectField } from '@swift-wing/ui';
import { useId } from 'react';
import type { ReactNode } from 'react';
import { CompanyCountriesField, companyQuestion } from '../company/company-countries-field.tsx';
import { describeStop } from '../company/describe-countries.ts';
import { ConnectButton } from '../connect/connect-button.tsx';
import { findAccountAction } from '../connect/describe-accounts.ts';
import { platformLogos } from '../connect/platform-logos.ts';
import type { Moments } from '../describe-time.ts';
import { formatCount } from '../format-count.ts';
import { describeWithDetails } from './describe-estimate.ts';
import {
  describeList,
  describeMatchLimits,
  describePlatformChoice,
} from './describe-platform-choice.ts';
import { FieldError, FormNote, FormPart, FormRows, Statement } from './form-part.tsx';
import type { AudienceForm } from './use-audience-form.ts';

const googlePolicyAddress = 'https://support.google.com/adspolicy/answer/6299717';

type FieldProps = { form: AudienceForm };

export function ListField({ form }: FieldProps) {
  const { change, context, errors, values } = form;
  const list = context.lists.find(({ id }) => id === values.listId);
  return (
    <FormPart>
      <SelectField
        label="List"
        look="form"
        isSearchable
        placeholder="Choose a list"
        value={values.listId}
        options={context.lists.map(({ id, name }) => ({ value: id, label: name }))}
        note={list && describeList(list.leadCount, formatCount(list.leadCount, 'lead'))}
        error={errors.list}
        onChange={(listId) => {
          change({ listId });
        }}
      />
    </FormPart>
  );
}

type PlatformFieldProps = {
  account: PlatformConnection;
  errorId: string;
  form: AudienceForm;
  moments: Moments;
  platform: AdPlatform;
  returnTo: string;
};

function PlatformField({
  account,
  errorId,
  form,
  moments,
  platform,
  returnTo,
}: PlatformFieldProps) {
  const noteId = useId();
  const { change, context, errors, hasNobody, values } = form;
  const { state } = account;
  const isKept = context.kept?.includes(platform) === true;
  const isChosen = values.platforms.includes(platform);
  const hasError = errors.platforms !== undefined;
  const { label, words } = findAccountAction(account);
  const isConnected = state === 'connected';
  return (
    <PlatformRow
      logo={platformLogos[platform]}
      name={platformLabels[platform]}
      note={describePlatformChoice({
        account,
        isChosen,
        isKept,
        moments,
        needsDetails: hasNobody,
      })}
      noteId={noteId}
      isFailed={state === 'signed_out'}
      choice={
        isConnected || isKept
          ? {
              checked: isChosen,
              isInvalid: hasError,
              describedBy: hasError ? errorId : undefined,
              onChange: (checked) => {
                change({ platforms: { ...form.platformChoices, [platform]: checked } });
              },
            }
          : undefined
      }
      action={
        !isConnected && (
          <ConnectButton
            platform={platform}
            returnTo={returnTo}
            label={label}
            describedBy={state === 'not_set_up' ? noteId : undefined}
            isUnavailable={state === 'not_set_up'}
          >
            {words}
          </ConnectButton>
        )
      }
    />
  );
}

type PlatformFieldsProps = FieldProps & { moments: Moments; returnTo: string };

export function PlatformFields({ form, moments, returnTo }: PlatformFieldsProps) {
  const errorId = useId();
  return (
    <FormPart title="Send to">
      <FormRows>
        {form.accounts.map(({ account, platform }) => (
          <PlatformField
            key={platform}
            account={account}
            errorId={errorId}
            form={form}
            moments={moments}
            platform={platform}
            returnTo={returnTo}
          />
        ))}
      </FormRows>
      <FieldError id={errorId} error={form.errors.platforms} />
    </FormPart>
  );
}

const matchLabels = {
  name: 'Name and company',
  email: 'Work email',
  phone: 'Phone',
} as const satisfies Record<keyof AudienceMatch, string>;

export function MatchFields({ form }: FieldProps) {
  const errorId = useId();
  const { change, counting, errors, values } = form;
  const { estimate } = counting;
  const counts = {
    name: estimate?.withNameAndCompany,
    email: estimate?.withEmail,
    phone: estimate?.withPhone,
  };
  const renderRow = (way: keyof AudienceMatch) => (
    <ChoiceRow
      label={matchLabels[way]}
      count={counts[way] === undefined ? undefined : describeWithDetails(counts[way])}
      checked={values.match[way]}
      isInvalid={errors.match !== undefined}
      describedBy={errors.match === undefined ? undefined : errorId}
      onChange={(checked) => {
        change({ match: { ...form.matchChoices, [way]: checked } });
      }}
    />
  );
  return (
    <FormPart title="Match people by">
      {renderRow('name')}
      {renderRow('email')}
      {renderRow('phone')}
      {describeMatchLimits(values.platforms, values.match).map((limit) => (
        <FormNote key={limit}>{limit}</FormNote>
      ))}
      <FieldError id={errorId} error={errors.match} />
    </FormPart>
  );
}

export function CountriesPart({ form }: FieldProps) {
  const { companyCountries: stored } = form.context;
  const stop = describeStop(stored ?? []);
  if (stored === null) {
    return (
      <FormPart>
        <CompanyCountriesField
          label={companyQuestion}
          values={form.chosenCountries}
          typed={form.typedCountry}
          error={form.errors.companyCountries}
          onChange={(companyCountries) => {
            form.change({ companyCountries });
          }}
        />
      </FormPart>
    );
  }
  return (
    stop !== undefined && (
      <FormPart>
        <FormNote>{stop}</FormNote>
      </FormPart>
    )
  );
}

export function PermissionFields({ form }: FieldProps) {
  const noteId = useId();
  const policyId = useId();
  const { change, consent, errors, values } = form;
  return (
    <FormPart title="Permission">
      <Statement
        label={permissionLabel}
        checked={values.hasPermission}
        describedBy={noteId}
        error={errors.permission}
        onChange={(checked) => {
          change({ permission: checked ? consent : null });
        }}
      />
      <FormNote id={noteId}>{describePermission(values.platforms)}</FormNote>
      {values.platforms.includes('google_ads') && (
        <>
          <Statement
            label={googlePermissionLabel}
            checked={values.hasGooglePermission}
            describedBy={policyId}
            error={errors.googlePermission}
            onChange={(checked) => {
              change({ googlePermission: checked ? consent : null });
            }}
          />
          <FormNote id={policyId}>
            <a href={googlePolicyAddress} target="_blank" rel="noreferrer">
              Read Google&apos;s Customer Match policy
            </a>
          </FormNote>
        </>
      )}
    </FormPart>
  );
}

export function FixedList({ children }: { children: ReactNode }) {
  return <FormPart title="List">{children}</FormPart>;
}
