import { Combobox, useCombobox } from '@mantine/core';
import { Chip, RuleValue, Text } from '@swift-wing/ui';
import { useId, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { afterPress } from '../builder/after-press.ts';
import { SilentOption } from '../builder/silent-option.tsx';
import listClasses from '../builder/rule-values.module.css';
import { filterChoices, findExactChoice, groupChoices, notListed } from './chip-choices.ts';
import type { ChipChoice } from './chip-choices.ts';
import classes from './company-fields.module.css';

type ChipFieldProps<Value extends string> = {
  children?: ReactNode;
  choices: readonly ChipChoice<Value>[];
  closesOnChoice?: boolean;
  error?: string | undefined;
  label: string;
  maximum: number;
  note?: string;
  onChange: (values: Value[]) => void;
  onType?: (text: string) => void;
  placeholder: string;
  values: readonly Value[];
};

function useTyping<Value extends string>({
  choices,
  maximum,
  onChange,
  onTaken,
  onType,
  values,
}: Pick<ChipFieldProps<Value>, 'choices' | 'maximum' | 'onChange' | 'onType' | 'values'> & {
  onTaken: () => void;
}) {
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string>();
  const isFull = values.length >= maximum;
  const open = choices.filter(({ value }) => !values.includes(value));

  function changeText(typed: string) {
    setText(typed);
    onType?.(typed);
  }

  function clear() {
    changeText('');
    onTaken();
  }

  function add(value: Value) {
    clear();
    if (isFull) {
      setProblem(`Choose at most ${String(maximum)}.`);
      return;
    }
    setProblem(undefined);
    onChange([...values, value]);
  }

  return {
    add,
    commit: () => {
      if (text.trim() === '') {
        changeText('');
        return;
      }
      const exact = findExactChoice(choices, text);
      if (exact === undefined) {
        setProblem(notListed);
      } else if (values.includes(exact.value)) {
        clear();
      } else {
        add(exact.value);
      }
    },
    offered: isFull ? [] : filterChoices(open, text),
    isFull,
    problem,
    remove: (value: Value) => {
      setProblem(undefined);
      onChange(values.filter((other) => other !== value));
    },
    text,
    type: (typed: string) => {
      changeText(typed);
      setProblem(undefined);
    },
  };
}

type FieldWords = { id: string } & Partial<
  Record<'error' | 'note' | 'problem', string | undefined>
>;

function listMessages({ error, id, note, problem }: FieldWords) {
  return [
    { id: `${id}-failure`, tone: 'failed' as const, words: problem ?? error },
    { id: `${id}-note`, tone: 'soft' as const, words: problem === undefined ? note : undefined },
  ].filter(({ words }) => words !== undefined);
}

export function ChipField<Value extends string>(props: ChipFieldProps<Value>) {
  const { children, choices, closesOnChoice, error, label, maximum, note, placeholder, values } =
    props;
  const id = useId();
  const marker = useRef<HTMLSpanElement>(null);
  const combobox = useCombobox({
    onDropdownClose: () => {
      combobox.resetSelectedOption();
    },
  });
  const typing = useTyping({
    ...props,
    onTaken: () => {
      if (closesOnChoice === true) {
        combobox.closeDropdown();
      }
    },
  });
  const { offered, problem, text } = typing;
  const isFailed = (problem ?? error) !== undefined;
  const messages = listMessages({ error, id, note, problem });

  function remove(value: Value) {
    typing.remove(value);
    marker.current?.parentElement?.querySelector('input')?.focus();
  }

  const hasSelection = () => offered.length > 0 && combobox.getSelectedOptionIndex() !== -1;

  function press(event: KeyboardEvent) {
    const last = values.at(-1);
    if (event.key === 'Backspace' && text === '' && last !== undefined) {
      typing.remove(last);
    } else if (event.key === 'Enter' && !hasSelection()) {
      event.preventDefault();
      const [only, ...others] = offered;
      if (text !== '' && only !== undefined && others.length === 0) {
        typing.add(only.value);
      } else {
        typing.commit();
      }
    }
  }

  return (
    <div className={classes['field']}>
      <label htmlFor={id} className={classes['label']}>
        {label}
      </label>
      <RuleValue isFailed={isFailed}>
        {values.map((value) => (
          <Chip
            key={value}
            onRemove={() => {
              remove(value);
            }}
          >
            {choices.find((choice) => choice.value === value)?.label ?? value}
          </Chip>
        ))}
        <Combobox
          store={combobox}
          offset={8}
          width={280}
          position="bottom-start"
          transitionProps={{ duration: 0 }}
          classNames={{
            dropdown: listClasses['dropdown'],
            groupLabel: classes['groupLabel'],
            option: listClasses['option'],
          }}
          onOptionSubmit={(chosen) => {
            const choice = choices.find(({ value }) => value === chosen);
            if (choice !== undefined) {
              typing.add(choice.value);
            }
            combobox.resetSelectedOption();
          }}
        >
          <Combobox.Target withExpandedAttribute>
            <input
              id={id}
              type="text"
              dir="auto"
              autoComplete="off"
              aria-describedby={messages.map((message) => message.id).join(' ') || undefined}
              aria-invalid={isFailed || undefined}
              placeholder={values.length === 0 ? placeholder : undefined}
              value={text}
              onBlur={() => {
                combobox.closeDropdown();
                afterPress(typing.commit);
              }}
              onChange={(event) => {
                typing.type(event.currentTarget.value);
                combobox.openDropdown();
                combobox.updateSelectedOptionIndex();
              }}
              onClick={() => {
                combobox.openDropdown();
              }}
              onKeyDown={press}
            />
          </Combobox.Target>
          <Combobox.Dropdown>
            <Combobox.Options mah={256} className={listClasses['options']} aria-label={label}>
              {groupChoices(offered).map(([group, members]) => {
                const options = members.map((choice) => (
                  <Combobox.Option key={choice.value} value={choice.value}>
                    {choice.label}
                  </Combobox.Option>
                ));
                return group === null ? (
                  options
                ) : (
                  <Combobox.Group key={group} label={group}>
                    {options}
                  </Combobox.Group>
                );
              })}
              {offered.length === 0 && (
                <SilentOption>
                  {typing.isFull ? `You can choose at most ${String(maximum)}` : 'Nothing matches'}
                </SilentOption>
              )}
            </Combobox.Options>
          </Combobox.Dropdown>
        </Combobox>
        <span ref={marker} hidden />
      </RuleValue>
      {messages.map(({ id: messageId, tone, words }) => (
        <Text key={messageId} id={messageId} look="dense-note" tone={tone}>
          {words}
        </Text>
      ))}
      {children}
    </div>
  );
}
