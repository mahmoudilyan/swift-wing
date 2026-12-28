import { useLayoutEffect, useRef } from 'react';
import type { ChangeEvent, ComponentPropsWithoutRef } from 'react';
import classes from './amount-field.module.css';
import { editAmount, findCaret, formatAmount } from './edit-amount.ts';
import type { Optional } from './optional.ts';

type AmountValue = {
  value: number | null;
  onChange: (value: number | null) => void;
} & Optional<{ max: number }>;

export type AmountInputProps = AmountValue &
  Pick<
    ComponentPropsWithoutRef<'input'>,
    | 'aria-describedby'
    | 'aria-invalid'
    | 'aria-label'
    | 'aria-labelledby'
    | 'disabled'
    | 'id'
    | 'placeholder'
  >;

const digitWidth = 0.62;
const commaWidth = 0.19;

function measureAmount(text: string) {
  const commas = text.split(',').length - 1;
  const digits = Math.max(1, text.length - commas);
  return `calc(${(digits * digitWidth + commas * commaWidth).toFixed(2)}em + 1px)`;
}

function useAmountEditing({ value, onChange, max }: AmountValue) {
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

export function AmountInput({ value, onChange, max, ...rest }: AmountInputProps) {
  const { input, text, change } = useAmountEditing({ value, onChange, max });
  return (
    <input
      {...rest}
      ref={input}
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
    />
  );
}
