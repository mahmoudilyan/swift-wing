import { useLayoutEffect, useRef, useState } from 'react';
import type { ChangeEvent, ComponentPropsWithoutRef } from 'react';
import classes from './amount-field.module.css';
import { editAmount, findCaret, formatAmount } from './edit-amount.ts';
import type { AmountParts } from './edit-amount.ts';
import type { Optional } from './optional.ts';

type AmountValue = {
  value: number | null;
  onChange: (value: number | null) => void;
} & Optional<{ max: number; hasTenths: boolean }>;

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
const markWidth = 0.19;

function measureAmount(text: string) {
  const marks = text.split(/[,.]/).length - 1;
  const digits = Math.max(1, text.length - marks);
  return `calc(${(digits * digitWidth + marks * markWidth).toFixed(2)}em + 1px)`;
}

function useAmountEditing({ value, onChange, max, hasTenths = false }: AmountValue) {
  const input = useRef<HTMLInputElement>(null);
  const signsAfterCaret = useRef<number | null>(null);
  const [typed, setTyped] = useState<AmountParts>({ value, ending: '' });
  const text = `${formatAmount(value)}${typed.value === value ? typed.ending : ''}`;

  useLayoutEffect(() => {
    if (signsAfterCaret.current !== null) {
      const caret = findCaret(text, signsAfterCaret.current);
      input.current?.setSelectionRange(caret, caret);
      signsAfterCaret.current = null;
    }
  }, [text]);

  const change = (event: ChangeEvent<HTMLInputElement>) => {
    const { value: next, selectionStart } = event.currentTarget;
    const { nativeEvent } = event;
    const {
      ending,
      signsAfterCaret: after,
      value: edited,
    } = editAmount({
      hasTenths,
      previous: text,
      next,
      caret: selectionStart ?? next.length,
      isForwardDelete:
        nativeEvent instanceof InputEvent && nativeEvent.inputType === 'deleteContentForward',
    });
    signsAfterCaret.current = after;
    setTyped({ value: edited, ending });
    onChange(edited === null || max === undefined ? edited : Math.min(edited, max));
  };

  return { input, text, change };
}

export function AmountInput({
  value,
  onChange,
  max,
  hasTenths = false,
  ...rest
}: AmountInputProps) {
  const { input, text, change } = useAmountEditing({ value, onChange, max, hasTenths });
  const refused = hasTenths ? /^[^\d.,٫]+$/ : /^\D+$/;
  return (
    <input
      {...rest}
      ref={input}
      className={classes['amount']}
      style={{ width: measureAmount(text) }}
      type="text"
      inputMode={hasTenths ? 'decimal' : 'numeric'}
      autoComplete="off"
      value={text}
      onChange={change}
      onBeforeInput={(event) => {
        if (refused.test(event.data)) {
          event.preventDefault();
        }
      }}
    />
  );
}
