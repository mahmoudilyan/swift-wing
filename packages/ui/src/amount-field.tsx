import { VisuallyHidden } from '@mantine/core';
import { useId, useLayoutEffect, useRef } from 'react';
import type { ChangeEvent, ReactNode } from 'react';
import classes from './amount-field.module.css';
import { editAmount, findCaret, formatAmount } from './edit-amount.ts';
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

const digitWidth = 0.62;
const commaWidth = 0.19;

function measureAmount(text: string) {
  const commas = text.split(',').length - 1;
  const digits = Math.max(1, text.length - commas);
  return `calc(${(digits * digitWidth + commas * commaWidth).toFixed(2)}em + 1px)`;
}

function useAmountEditing({
  value,
  onChange,
  max,
}: Pick<AmountFieldProps, 'max' | 'onChange' | 'value'>) {
  const input = useRef<HTMLInputElement>(null);
  const digitsAfterCaret = useRef<number | null>(null);
  const text = formatAmount(value);

  useLayoutEffect(() => {
    if (digitsAfterCaret.current !== null) {
      const caret = findCaret(text, digitsAfterCaret.current);
      input.current?.setSelectionRange(caret, caret);
      digitsAfterCaret.current = null;
    }
  }, [text]);

  const change = (event: ChangeEvent<HTMLInputElement>) => {
    const { value: next, selectionStart } = event.currentTarget;
    const { nativeEvent } = event;
    const edited = editAmount({
      previous: text,
      next,
      caret: selectionStart ?? next.length,
      isForwardDelete:
        nativeEvent instanceof InputEvent && nativeEvent.inputType === 'deleteContentForward',
    });
    digitsAfterCaret.current = edited.digitsAfterCaret;
    onChange(
      edited.value === null || max === undefined ? edited.value : Math.min(edited.value, max),
    );
  };

  return { input, text, change };
}

export function AmountField({
  label,
  isLabelHidden,
  unit,
  value,
  onChange,
  max,
  error,
  note,
  name,
  disabled,
}: AmountFieldProps) {
  const id = useId();
  const { input, text, change } = useAmountEditing({ value, onChange, max });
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
        <input
          ref={input}
          id={id}
          className={classes['amount']}
          style={{ width: measureAmount(text) }}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={text}
          onChange={change}
          onBeforeInput={(event) => {
            if (/^\D+$/.test(event.data)) {
              event.preventDefault();
            }
          }}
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
