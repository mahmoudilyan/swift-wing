import { useId } from 'react';
import { flag } from './flag.ts';
import classes from './option-list.module.css';
import type { Optional } from './optional.ts';

export type OptionListOption = { value: string; name: string } & Optional<{
  note: string;
  end: string;
  isEndLarge: boolean;
  disabled: boolean;
}>;

export type OptionListProps = {
  label: string;
  options: readonly OptionListOption[];
  value: string | null;
  onChange: (value: string) => void;
} & Optional<{ labelledBy: string; name: string; hasGaps: boolean; error: string }>;

type OptionRowProps = {
  option: OptionListOption;
  groupName: string;
  isChosen: boolean;
  onChoose: () => void;
};

function OptionRow({ option, groupName, isChosen, onChoose }: OptionRowProps) {
  const id = useId();
  const { name, note, end, isEndLarge, disabled, value } = option;
  const details = [note, end].flatMap((text, index) =>
    text === undefined ? [] : [`${id}-${index}`],
  );
  return (
    <label className={classes['row']} data-disabled={flag(disabled)}>
      <input
        type="radio"
        className={classes['radio']}
        name={groupName}
        value={value}
        checked={isChosen}
        disabled={disabled}
        onChange={onChoose}
        aria-label={name}
        aria-describedby={details.length === 0 ? undefined : details.join(' ')}
      />
      <span className={classes['words']}>
        <span className={classes['name']}>{name}</span>
        {note !== undefined && (
          <span id={`${id}-0`} className={classes['note']}>
            {note}
          </span>
        )}
      </span>
      {end !== undefined && (
        <span id={`${id}-1`} className={classes['end']} data-large={flag(isEndLarge)}>
          {end}
        </span>
      )}
    </label>
  );
}

export function OptionList({
  label,
  labelledBy,
  name,
  options,
  value,
  onChange,
  hasGaps,
  error,
}: OptionListProps) {
  const id = useId();
  const naming =
    labelledBy === undefined ? { 'aria-label': label } : { 'aria-labelledby': labelledBy };
  const problem =
    error === undefined ? {} : { 'aria-invalid': true, 'aria-describedby': `${id}-error` };
  return (
    <div
      role="radiogroup"
      className={classes['root']}
      data-gaps={flag(hasGaps)}
      {...naming}
      {...problem}
    >
      {options.map((option) => (
        <OptionRow
          key={option.value}
          option={option}
          groupName={name ?? id}
          isChosen={option.value === value}
          onChoose={() => {
            onChange(option.value);
          }}
        />
      ))}
      {error !== undefined && (
        <p id={`${id}-error`} className={classes['error']}>
          {error}
        </p>
      )}
    </div>
  );
}
