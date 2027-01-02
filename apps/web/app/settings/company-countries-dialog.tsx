import { countriesMissing, listCountryNames } from '@swift-wing/shared';
import type { Settings } from '@swift-wing/shared';
import { Button, Dialog } from '@swift-wing/ui';
import { useEffect, useId, useRef, useState } from 'react';
import { Form } from 'react-router';
import { CompanyCountriesField, companyQuestion } from '../company/company-countries-field.tsx';
import { describeCountries } from '../company/describe-countries.ts';
import { useTypedCountry } from '../company/use-typed-country.ts';
import { DialogError } from './dialog-error.tsx';
import classes from './dialog-parts.module.css';
import { adminNote } from './settings-page.tsx';

type CompanyCountriesDialogProps = {
  error: string | undefined;
  isSaving: boolean;
  onClose: () => void;
  settings: Settings;
};

function StoredAnswer({ error, onClose, settings }: CompanyCountriesDialogProps) {
  return (
    <Dialog
      isOpen
      width={480}
      title={companyQuestion}
      onClose={onClose}
      actions={<Button onClick={onClose}>Close</Button>}
    >
      <p className={classes['words']}>
        {listCountryNames(settings.companyCountries?.countries ?? [])}
      </p>
      <p className={classes['words']}>{adminNote}</p>
      <DialogError error={error} />
    </Dialog>
  );
}

function ChangeAnswer({ error, isSaving, onClose, settings }: CompanyCountriesDialogProps) {
  const stored = settings.companyCountries?.countries ?? [];
  const [chosen, setChosen] = useState<readonly string[]>(stored);
  const [pressCount, setPressCount] = useState(0);
  const typed = useTypedCountry();
  const form = useRef<HTMLFormElement>(null);
  const formId = useId();

  useEffect(() => {
    if (pressCount > 0) {
      form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [pressCount]);

  return (
    <Dialog
      isOpen
      width={480}
      title={companyQuestion}
      note="We check every audience again, and people may be taken out."
      isBusy={isSaving}
      onClose={onClose}
      actions={
        <>
          <Button disabled={isSaving} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="primary" isBusy={isSaving}>
            {isSaving ? 'Saving' : 'Save countries'}
          </Button>
        </>
      }
    >
      <Form
        ref={form}
        id={formId}
        method="post"
        noValidate
        preventScrollReset
        aria-busy={isSaving}
        onSubmit={(event) => {
          if (typed.isLeft || chosen.length === 0) {
            event.preventDefault();
            typed.refuse();
            setPressCount((count) => count + 1);
          }
        }}
      >
        {stored.map((country) => (
          <input key={country} type="hidden" name="previous" value={country} />
        ))}
        {chosen.map((country) => (
          <input key={country} type="hidden" name="country" value={country} />
        ))}
        <CompanyCountriesField
          effect={describeCountries(chosen)}
          label="Countries"
          values={chosen}
          typed={typed}
          error={pressCount > 0 && chosen.length === 0 ? countriesMissing : undefined}
          onChange={setChosen}
        />
      </Form>
      <DialogError error={isSaving ? undefined : error} />
    </Dialog>
  );
}

export function CompanyCountriesDialog(props: CompanyCountriesDialogProps) {
  const { companyCountries, isAdmin } = props.settings;
  return companyCountries !== null && !isAdmin ? (
    <StoredAnswer {...props} />
  ) : (
    <ChangeAnswer {...props} />
  );
}
