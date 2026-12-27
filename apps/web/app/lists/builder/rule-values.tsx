import { Combobox, useCombobox } from '@mantine/core';
import type { Rule } from '@swift-wing/shared';
import { Chip } from '@swift-wing/ui';
import { useRef, useState } from 'react';
import type { ClipboardEvent, KeyboardEvent } from 'react';
import { afterPress } from './after-press.ts';
import { addValues, findChoice, labelValue, splitValues } from './rule-choices.ts';
import type { RuleChoices } from './rule-choices.ts';
import classes from './rule-values.module.css';

const shownChoices = 300;
const unknownValue = 'Choose a value from the list.';

type RuleValuesProps = {
  rule: Rule;
  choices: RuleChoices;
  describedBy: string | undefined;
  isInvalid: boolean;
  onChange: (values: string[]) => void;
  onProblem: (problem: string | undefined) => void;
};

type EntryProps = RuleValuesProps & { text: string; onType: (text: string) => void };

function useEntry({ choices, onChange, onProblem, onType, rule, text }: EntryProps) {
  function add(typed: readonly string[]) {
    const { unknown, values } = addValues(rule.values, typed, choices);
    if (values.length !== rule.values.length) {
      onChange(values);
    }
    onType(unknown.join(', '));
    onProblem(unknown.length === 0 ? undefined : unknownValue);
  }

  return {
    add,
    commit: () => {
      add(findChoice(text, choices) === undefined ? splitValues(text) : [text]);
    },
    paste: (event: ClipboardEvent) => {
      const pasted = event.clipboardData.getData('text');
      if (/[,\n\r]/.test(pasted) && findChoice(pasted, choices) === undefined) {
        event.preventDefault();
        add(splitValues(`${text}${pasted}`));
      }
    },
    type: (typed: string) => {
      if (typed.includes(',') && choices.allowsOthers) {
        add(splitValues(typed));
        return;
      }
      onType(typed);
      onProblem(undefined);
    },
    removeLast: () => {
      if (text === '' && rule.values.length > 0) {
        onChange(rule.values.slice(0, -1));
      }
    },
  };
}

function PlainEntry(props: EntryProps) {
  const { describedBy, isInvalid, text } = props;
  const entry = useEntry(props);
  function press(event: KeyboardEvent) {
    if (event.key === 'Enter') {
      event.preventDefault();
      entry.commit();
    } else if (event.key === 'Backspace') {
      entry.removeLast();
    }
  }
  return (
    <input
      type="text"
      aria-label="Values"
      aria-describedby={describedBy}
      aria-invalid={isInvalid || undefined}
      autoComplete="off"
      maxLength={2000}
      value={text}
      onBlur={() => {
        afterPress(entry.commit);
      }}
      onChange={(event) => {
        entry.type(event.currentTarget.value);
      }}
      onKeyDown={press}
      onPaste={entry.paste}
    />
  );
}

function ChoiceEntry(props: EntryProps) {
  const { choices, describedBy, isInvalid, rule, text } = props;
  const entry = useEntry(props);
  const combobox = useCombobox({
    onDropdownClose: () => {
      combobox.resetSelectedOption();
    },
  });
  const wanted = text.trim().toLowerCase();
  const offered = choices.choices
    .filter(
      ({ label, value }) => !rule.values.includes(value) && label.toLowerCase().includes(wanted),
    )
    .slice(0, shownChoices);

  function press(event: KeyboardEvent) {
    if (event.key === 'Backspace') {
      entry.removeLast();
    } else if (event.key === 'Enter' && combobox.getSelectedOptionIndex() === -1) {
      event.preventDefault();
      entry.commit();
    }
  }

  return (
    <Combobox
      store={combobox}
      offset={8}
      width={280}
      position="bottom-start"
      transitionProps={{ duration: 0 }}
      classNames={{
        dropdown: classes['dropdown'],
        empty: classes['empty'],
        option: classes['option'],
      }}
      onOptionSubmit={(value) => {
        entry.add([value]);
        combobox.resetSelectedOption();
      }}
    >
      <Combobox.Target>
        <input
          type="text"
          role="combobox"
          aria-label="Values"
          aria-describedby={describedBy}
          aria-invalid={isInvalid || undefined}
          autoComplete="off"
          value={text}
          onBlur={() => {
            combobox.closeDropdown();
            afterPress(entry.commit);
          }}
          onChange={(event) => {
            entry.type(event.currentTarget.value);
            combobox.openDropdown();
            combobox.updateSelectedOptionIndex();
          }}
          onClick={() => {
            combobox.openDropdown();
          }}
          onKeyDown={press}
          onPaste={entry.paste}
        />
      </Combobox.Target>
      <Combobox.Dropdown>
        <Combobox.Options mah={256} className={classes['options']} aria-label="Values">
          {offered.length === 0 ? (
            <Combobox.Empty>Nothing matches</Combobox.Empty>
          ) : (
            offered.map(({ label, value }) => (
              <Combobox.Option key={value} value={value}>
                {label}
              </Combobox.Option>
            ))
          )}
        </Combobox.Options>
      </Combobox.Dropdown>
    </Combobox>
  );
}

export function RuleValues(props: RuleValuesProps) {
  const { choices, onChange, rule } = props;
  const [text, setText] = useState('');
  const marker = useRef<HTMLSpanElement>(null);
  const Entry = choices.choices.length > 0 ? ChoiceEntry : PlainEntry;

  function remove(value: string) {
    onChange(rule.values.filter((other) => other !== value));
    marker.current?.parentElement?.querySelector('input')?.focus();
  }

  return (
    <>
      {rule.values.map((value) => (
        <Chip
          key={value}
          onRemove={() => {
            remove(value);
          }}
        >
          {labelValue(rule.field, value, choices)}
        </Chip>
      ))}
      <Entry {...props} text={text} onType={setText} />
      <span ref={marker} hidden />
    </>
  );
}
