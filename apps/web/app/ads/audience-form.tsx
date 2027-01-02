import { Button, Notice, PhoneAction, TextField } from '@swift-wing/ui';
import { useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';
import { Form, useNavigation } from 'react-router';
import type { Moments } from '../describe-time.ts';
import { CountriesPart, MatchFields, PlatformFields } from './audience-fields.tsx';
import classes from './audience-form.module.css';
import { describeWait } from './describe-estimate.ts';
import { EstimatePanel } from './estimate-panel.tsx';
import { FormNote } from './form-part.tsx';
import { PermissionPart } from './permission-part.tsx';
import type { AudienceForm } from './use-audience-form.ts';

function useInvalidFocus(focusKey: string | null) {
  const fields = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focusKey !== null) {
      fields.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"], [data-field-error]')
        ?.focus();
    }
  }, [focusKey]);
  return fields;
}

type AudienceFormProps = {
  children: ReactNode;
  busyWords: string;
  end?: ReactNode;
  form: AudienceForm;
  intent: 'create' | 'save';
  moments: Moments;
  requestId?: string;
  returnTo: string;
  words: string;
};

export function AudienceFormPage({
  children,
  busyWords,
  end,
  form,
  intent,
  moments,
  requestId,
  returnTo,
  words,
}: AudienceFormProps) {
  const isSending = useNavigation().formData?.get('intent') === intent;
  const fields = useInvalidFocus(form.focusKey);
  const formId = `audience-${intent}`;
  const noteId = useId();
  const isCountable = !form.isListGone && form.closedLine === undefined;
  const wait = isCountable && <FormNote>{describeWait(form.values.platforms)}</FormNote>;
  const nameNote = (isWide: boolean) => `${noteId}-${isWide ? 'phone' : 'page'}`;
  const unsentNote = (isWide: boolean) =>
    form.unsentNote !== undefined && <FormNote id={nameNote(isWide)}>{form.unsentNote}</FormNote>;
  const button = (isWide: boolean) => (
    <Button
      type="submit"
      form={formId}
      variant="primary"
      size={isWide ? 'form' : 'action'}
      isWide={isWide}
      isBusy={isSending}
      aria-describedby={form.unsentNote === undefined ? undefined : nameNote(isWide)}
    >
      {isSending ? busyWords : words}
    </Button>
  );
  return (
    <>
      <Form id={formId} method="post" noValidate aria-busy={isSending} onSubmit={form.submit}>
        <input type="hidden" name="intent" value={intent} />
        <input type="hidden" name="audience" value={form.body} readOnly />
        {requestId !== undefined && <input type="hidden" name="requestId" value={requestId} />}
      </Form>
      {form.problem !== undefined && !isSending && <Notice isAnnounced title={form.problem} />}
      <div ref={fields} className={classes['root']}>
        <div className={classes['left']}>
          {children}
          <PlatformFields form={form} moments={moments} returnTo={returnTo} />
          <MatchFields form={form} />
          <CountriesPart form={form} />
          {isCountable && <PermissionPart form={form} moments={moments} />}
        </div>
        <div className={classes['right']}>
          {!form.isListGone && <EstimatePanel form={form} />}
          <div className={classes['end']}>
            <TextField
              form={formId}
              label="Audience name"
              autoComplete="off"
              value={form.values.name}
              error={form.errors.name}
              onChange={(event) => {
                form.change({ name: event.currentTarget.value });
              }}
            />
            <div className={classes['finish']}>
              <div className={classes['notes']}>
                {unsentNote(false)}
                {wait}
              </div>
              {button(false)}
            </div>
          </div>
        </div>
        {end}
      </div>
      <PhoneAction>
        {form.unsentNote === undefined ? wait : unsentNote(true)}
        {button(true)}
      </PhoneAction>
    </>
  );
}

export function FixedListName({ children }: { children: string }) {
  return <p className={classes['fixedList']}>{children}</p>;
}
