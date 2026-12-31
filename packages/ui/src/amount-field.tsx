import { VisuallyHidden } from '@mantine/core';
import { useId } from 'react';
import type { ReactNode } from 'react';
import classes from './amount-field.module.css';
import { AmountInput } from './amount-input.tsx';
import fieldClasses from './field.module.css';
import { flag } from './flag.ts';
import { joinClasses } from './join-classes.ts';
import type { Optional } from './optional.ts';

export type AmountFieldProps = {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
} & Optional<{
  isLabelHidden: boolean;
  unit: string;
  max: number;
  hasTenths: boolean;
  error: string;
  note: ReactNode;
  name: string;
  disabled: boolean;
}>;

type MessageProps = Pick<AmountFieldProps, 'error' | 'note'> & { id: string };

function FieldMessage({ error, note, id }: MessageProps) {
  if (error === undefined && note === undefined) {
    return null;
  }
  return (
    <p id={id} className={fieldClasses[error === undefined ? 'description' : 'error']}>
      {error ?? note}
    </p>
  );
}

export function AmountField({
  label,
  isLabelHidden,
  unit,
  value,
  onChange,
  max,
  hasTenths,
  error,
  note,
  name,
  disabled,
}: AmountFieldProps) {
  const id = useId();
  const hasMessage = error !== undefined || note !== undefined;
  const labelText = <span id={`${id}-label`}>{label}</span>;

  return (
    <div className={fieldClasses['root']}>
      {isLabelHidden === true ? (
        <VisuallyHidden>{labelText}</VisuallyHidden>
      ) : (
        <label htmlFor={id} className={fieldClasses['label']}>
          {labelText}
        </label>
      )}
      <label
        htmlFor={id}
        className={joinClasses(fieldClasses['input'], classes['box'])}
        data-error={flag(error !== undefined)}
        data-disabled={flag(disabled)}
      >
        <AmountInput
          id={id}
          value={value}
          onChange={onChange}
          max={max}
          hasTenths={hasTenths}
          disabled={disabled}
          aria-labelledby={unit === undefined ? `${id}-label` : `${id}-label ${id}-unit`}
          aria-describedby={hasMessage ? `${id}-message` : undefined}
          aria-invalid={flag(error !== undefined)}
        />
        {unit !== undefined && (
          <span id={`${id}-unit`} className={classes['unit']}>
            {unit}
          </span>
        )}
      </label>
      <FieldMessage id={`${id}-message`} error={error} note={note} />
      {name !== undefined && (
        <input type="hidden" name={name} value={value ?? ''} disabled={disabled} />
      )}
    </div>
  );
}
