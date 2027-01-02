import type { EmailChoices, Settings } from '@swift-wing/shared';
import {
  fewCredits,
  formatCreditCount,
  listCountryNames,
  maximumNameLength,
  microsPerCredit,
  toMicros,
} from '@swift-wing/shared';
import { AmountField, Button, ChoiceRow, SettingPart, TextField } from '@swift-wing/ui';
import { useEffect, useRef, useState } from 'react';
import { Form, Link, useMatch } from 'react-router';
import { describeFullDay } from '../describe-time.ts';
import { useTimeZone } from '../use-time-zone.ts';
import { readSettingsForm } from './read-settings-form.ts';
import type { SettingsErrors } from './read-settings-form.ts';
import classes from './settings-form.module.css';
import { adminNote, SettingsParts } from './settings-page.tsx';

const emailNames: { key: keyof EmailChoices; name: string }[] = [
  { key: 'runFinished', name: 'A run finishes' },
  { key: 'runPaused', name: 'A run pauses' },
  { key: 'failure', name: 'A workflow or an ad sync fails' },
  {
    key: 'lowCredits',
    name: `Fewer than ${formatCreditCount(toMicros(fewCredits))} credits are left`,
  },
  { key: 'firstVisit', name: 'A new website gets its first visit' },
];

function toCredits(micros: number | null) {
  return micros === null ? null : micros / microsPerCredit;
}

type LimitFieldsProps = { errors: SettingsErrors; settings: Settings };

function LimitFields({ errors, settings }: LimitFieldsProps) {
  const [runLimit, setRunLimit] = useState(toCredits(settings.runLimitMicros));
  const [leadLimit, setLeadLimit] = useState(toCredits(settings.leadLimitMicros));
  return (
    <div className={classes['limits']}>
      <AmountField
        label="Credits for one run"
        name="runLimit"
        hasTenths
        value={runLimit}
        onChange={setRunLimit}
        disabled={!settings.isAdmin}
        error={errors.runLimit}
      />
      <AmountField
        label="Credits for one lead"
        name="leadLimit"
        hasTenths
        value={leadLimit}
        onChange={setLeadLimit}
        disabled={!settings.isAdmin}
        error={errors.leadLimit}
        note="Leave empty for no limit."
      />
    </div>
  );
}

function describeEmails({ address, isSetUp }: Settings['emails']) {
  if (!isSetUp) {
    return 'Emails are not set up on this server.';
  }
  return address === null ? 'They go to the email you sign in with.' : `They go to ${address}.`;
}

function EmailPart({ emails }: Pick<Settings, 'emails'>) {
  const [choices, setChoices] = useState<EmailChoices>(emails);
  return (
    <SettingPart title="Emails to you" note={describeEmails(emails)}>
      <fieldset className={classes['choices']}>
        <legend>Emails to you</legend>
        {emails.isSetUp && <input type="hidden" name="hasEmails" value="true" />}
        {emailNames.map(({ key, name }) => (
          <ChoiceRow
            key={key}
            label={name}
            name={key}
            checked={choices[key]}
            disabled={!emails.isSetUp}
            onChange={(isChosen) => {
              setChoices((current) => ({ ...current, [key]: isChosen }));
            }}
          />
        ))}
      </fieldset>
    </SettingPart>
  );
}

function useFocusAfterAnswer() {
  const answer = useRef<HTMLParagraphElement>(null);
  const isAnswering = useMatch('/settings/countries') !== null;
  const wasAnswering = useRef(isAnswering);

  useEffect(() => {
    if (wasAnswering.current && !isAnswering && document.activeElement === document.body) {
      answer.current?.focus({ preventScroll: true });
    }
    wasAnswering.current = isAnswering;
  }, [isAnswering]);
  return answer;
}

function CountriesPart({
  companyCountries,
  isAdmin,
}: Pick<Settings, 'companyCountries' | 'isAdmin'>) {
  const timeZone = useTimeZone();
  const answer = useFocusAfterAnswer();
  return (
    <SettingPart
      title="Where your company works"
      note="It decides who can be sent to ad platforms, in every audience."
    >
      <div className={classes['answer']}>
        {companyCountries === null ? (
          <p>Nobody has answered yet. Your first audience asks too.</p>
        ) : (
          <>
            <p ref={answer} tabIndex={-1}>
              {listCountryNames(companyCountries.countries)}
            </p>
            <p className={classes['givenBy']}>
              {`Answered by ${companyCountries.givenByName}, ${describeFullDay(new Date(companyCountries.givenAt), timeZone)}`}
            </p>
          </>
        )}
        {isAdmin || companyCountries === null ? (
          <div>
            <Button component={Link} to="/settings/countries" preventScrollReset>
              {companyCountries === null ? 'Choose countries' : 'Change countries'}
            </Button>
          </div>
        ) : (
          <p>{adminNote}</p>
        )}
      </div>
    </SettingPart>
  );
}

type SettingsFormProps = {
  id: string;
  settings: Settings;
  serverErrors: SettingsErrors | undefined;
};

export function SettingsForm({ id, settings, serverErrors }: SettingsFormProps) {
  const form = useRef<HTMLFormElement>(null);
  const [errors, setErrors] = useState<SettingsErrors>({});
  const shown = { ...serverErrors, ...errors };
  const { isAdmin, name } = settings;

  useEffect(() => {
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [errors, serverErrors]);

  return (
    <Form
      ref={form}
      id={id}
      method="post"
      noValidate
      preventScrollReset
      onSubmit={(event) => {
        const found = readSettingsForm(new FormData(event.currentTarget)).errors;
        setErrors(found ?? {});
        if (found !== undefined) {
          event.preventDefault();
        }
      }}
    >
      {isAdmin && <input type="hidden" name="hasWorkspace" value="true" />}
      <SettingsParts>
        <SettingPart title="Workspace" note="What it is called in the app and on invoices.">
          <TextField
            label="Workspace name"
            name="name"
            defaultValue={name}
            maxLength={maximumNameLength}
            autoComplete="organization"
            disabled={!isAdmin}
            error={shown.name}
            note={isAdmin ? undefined : adminNote}
          />
        </SettingPart>
        <SettingPart
          title="Limits"
          note="A run pauses before it would go over, and each run can set its own. A lead is passed over once it reaches its limit."
        >
          <LimitFields errors={shown} settings={settings} />
        </SettingPart>
        <CountriesPart companyCountries={settings.companyCountries} isAdmin={isAdmin} />
        <EmailPart emails={settings.emails} />
        <SettingPart
          title="Delete workspace"
          note="Removes every list, workflow and audience. It can't be undone after 30 days."
        >
          {isAdmin ? (
            <div>
              <Button isDanger component={Link} to="/settings/delete" preventScrollReset>
                Delete workspace
              </Button>
            </div>
          ) : (
            <p className={classes['adminNote']}>{adminNote}</p>
          )}
        </SettingPart>
      </SettingsParts>
    </Form>
  );
}
