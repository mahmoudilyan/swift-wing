import { signalPriceMicros } from '@swift-wing/shared';
import { AmountField, Button, Notice, PhoneAction, TextField } from '@swift-wing/ui';
import type { ReactNode } from 'react';
import classes from '../ads/audience-form.module.css';
import { FormNote } from '../ads/form-part.tsx';
import type { Moments } from '../describe-time.ts';
import { CountsWhen } from './counts-when.tsx';
import { LeaveOut } from './leave-out.tsx';
import { PreviewPanel } from './preview-panel.tsx';
import formClasses from './signal-form.module.css';
import { suggestName } from './signal-draft.ts';
import type { SignalForm } from './use-signal-form.ts';

type SignalFormPageProps = {
  form: SignalForm;
  moments: Moments;
  returnTo: string;
  then: ReactNode;
  words: string;
  busyWords: string;
  note: string;
  end?: ReactNode;
};

const formId = 'signal';

function NameField({ form: { change, draft, errors } }: { form: SignalForm }) {
  return (
    <div data-problem={errors.name !== undefined || undefined}>
      <TextField
        form={formId}
        label="Signal name"
        dir="auto"
        autoComplete="off"
        value={draft.name ?? suggestName(draft)}
        error={errors.name}
        onChange={({ currentTarget: { value } }) => {
          change({ name: value });
        }}
      />
    </div>
  );
}

function LimitField({ form: { change, draft, errors } }: { form: SignalForm }) {
  if (signalPriceMicros[draft.kind] === 0) {
    return null;
  }
  return (
    <div data-problem={errors.creditsPerMonth !== undefined || undefined}>
      <AmountField
        label="Credits a month"
        hasTenths
        value={draft.creditsPerMonth}
        error={errors.creditsPerMonth}
        note="At this limit it stops until the next month."
        onChange={(creditsPerMonth) => {
          change({ creditsPerMonth });
        }}
      />
    </div>
  );
}

export function SignalFormPage({
  busyWords,
  end,
  form,
  moments,
  returnTo,
  note,
  then,
  words,
}: SignalFormPageProps) {
  const { isSending, problem } = form;
  const renderButton = (isWide: boolean) => (
    <Button
      type="submit"
      form={formId}
      variant="primary"
      size={isWide ? 'form' : 'action'}
      isWide={isWide}
      isBusy={isSending}
    >
      {isSending ? busyWords : words}
    </Button>
  );
  return (
    <>
      <form id={formId} noValidate aria-busy={isSending} onSubmit={form.submit} />
      {problem !== null && <Notice isAnnounced title={problem} />}
      <div className={classes['root']}>
        <div className={classes['left']}>
          <CountsWhen form={form} moments={moments} />
          <LeaveOut form={form} moments={moments} returnTo={returnTo} />
          {then}
        </div>
        <div className={`${classes['right'] ?? ''} ${formClasses['right'] ?? ''}`}>
          <PreviewPanel form={form} />
          <div className={classes['end']}>
            <NameField form={form} />
            <LimitField form={form} />
            <div className={classes['finish']}>
              <FormNote>{note}</FormNote>
              {renderButton(false)}
            </div>
          </div>
        </div>
        {end}
      </div>
      <PhoneAction>
        <FormNote>{note}</FormNote>
        {renderButton(true)}
      </PhoneAction>
    </>
  );
}
