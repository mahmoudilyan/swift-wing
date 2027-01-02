import { Checkbox } from '@swift-wing/ui';
import { useId } from 'react';
import type { ReactNode } from 'react';
import classes from './form-part.module.css';

type FieldErrorProps = { error: string | undefined; id: string };

export function FieldError({ error, id }: FieldErrorProps) {
  return (
    error !== undefined && (
      <p id={id} tabIndex={-1} data-field-error="" className={classes['error']}>
        {error}
      </p>
    )
  );
}

export function FormNote({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <p id={id} className={classes['note']}>
      {children}
    </p>
  );
}

export function FormRows({ children }: { children: ReactNode }) {
  return <div className={classes['rows']}>{children}</div>;
}

type FormPartProps = {
  children: ReactNode;
  id?: string;
  title?: string;
};

export function FormPart({ children, id, title }: FormPartProps) {
  return title === undefined ? (
    <div className={classes['root']}>{children}</div>
  ) : (
    <fieldset id={id} tabIndex={id === undefined ? undefined : -1} className={classes['root']}>
      <legend className={classes['title']}>{title}</legend>
      {children}
    </fieldset>
  );
}

type StatementProps = {
  checked: boolean;
  describedBy: string;
  error: string | undefined;
  label: string;
  onChange: (checked: boolean) => void;
};

export function Statement({ checked, describedBy, error, label, onChange }: StatementProps) {
  const errorId = useId();
  const hasError = error !== undefined;
  return (
    <>
      <label className={classes['statement']}>
        <Checkbox
          label={label}
          isLabelHidden
          checked={checked}
          isInvalid={hasError}
          describedBy={hasError ? `${errorId} ${describedBy}` : describedBy}
          onChange={onChange}
        />
        <span>{label}</span>
      </label>
      <FieldError id={errorId} error={error} />
    </>
  );
}
