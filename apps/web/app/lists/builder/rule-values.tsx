import { Combobox, useCombobox } from '@mantine/core';
import type { Rule, TechnologySlug } from '@swift-wing/shared';
import { Chip, VisuallyHidden } from '@swift-wing/ui';
import { useRef, useState } from 'react';
import type { ClipboardEvent, KeyboardEvent } from 'react';
import { afterPress } from './after-press.ts';
import { suggestOwnTools } from './own-tools.ts';
import type { OwnTools } from './own-tools.ts';
import { addValues, findChoice, labelValue, splitValues } from './rule-choices.ts';
import type { RuleChoices } from './rule-choices.ts';
import { SilentOption } from './silent-option.tsx';
import { useToolChoices } from './use-tool-choices.ts';
import type { ToolLookup } from './use-tool-choices.ts';
import { formatCount, formatNumber } from '../../format-count.ts';
import classes from './rule-values.module.css';

const shownChoices = 300;
const unknownValue = 'Choose a value from the list.';

type RuleValuesProps = {
  rule: Rule;
  choices: RuleChoices;
  hasToolSearch: boolean;
  describedBy: string | undefined;
  isInvalid: boolean;
  onChange: (values: string[]) => void;
  onFindCompanies: (technologies: readonly TechnologySlug[]) => void;
  onProblem: (problem: string | undefined) => void;
};

type EntryProps = Omit<RuleValuesProps, 'hasToolSearch'> & {
  text: string;
  onType: (text: string) => void;
};
type OfferedChoice = { value: string; label: string; note?: string; onChoose?: () => void };
type ListEntryProps = EntryProps & { offered: readonly OfferedChoice[]; silence: string };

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

function ListEntry({ offered, silence, ...props }: ListEntryProps) {
  const { describedBy, isInvalid, text } = props;
  const entry = useEntry(props);
  const combobox = useCombobox({
    onDropdownClose: () => {
      combobox.resetSelectedOption();
    },
  });

  const hasSelection = () => offered.length > 0 && combobox.getSelectedOptionIndex() !== -1;

  function press(event: KeyboardEvent) {
    if (event.key === 'Backspace') {
      entry.removeLast();
    } else if (event.key === 'Enter' && !hasSelection()) {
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
        option: classes['option'],
      }}
      onOptionSubmit={(value) => {
        const { onChoose } = offered.find((choice) => choice.value === value) ?? {};
        if (onChoose === undefined) {
          entry.add([value]);
        } else {
          onChoose();
        }
        combobox.resetSelectedOption();
      }}
    >
      <Combobox.Target withExpandedAttribute>
        <input
          type="text"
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
            <SilentOption>{silence}</SilentOption>
          ) : (
            offered.map(({ label, note, value }) => (
              <Combobox.Option key={value} value={value}>
                {label}
                {note !== undefined && <span className={classes['note']}>{note}</span>}
              </Combobox.Option>
            ))
          )}
        </Combobox.Options>
      </Combobox.Dropdown>
    </Combobox>
  );
}

function ChoiceEntry(props: EntryProps) {
  const { choices, rule, text } = props;
  const wanted = text.trim().toLowerCase();
  const offered = choices.choices
    .filter(
      ({ label, value }) => !rule.values.includes(value) && label.toLowerCase().includes(wanted),
    )
    .slice(0, shownChoices);
  return <ListEntry {...props} offered={offered} silence="Nothing matches" />;
}

const toolSilence = {
  failed: 'We could not look up tools. You can still type the full name.',
  found: 'No tool has that name',
  idle: 'Type the name of a tool, such as Clay',
  looking: 'Looking for tools',
} as const;

function describeTools({ phase, tools }: ToolLookup) {
  if (phase === 'idle') {
    return '';
  }
  return tools.length === 0 ? toolSilence[phase] : `${formatCount(tools.length, 'tool')} found`;
}

function describeLookup(lookup: ToolLookup, ownTools: readonly OwnTools[]) {
  const found = describeTools(lookup);
  const own = ownTools.map(({ label }) => `${label}: under Companies`);
  return (lookup.tools.length === 0 && own.length > 0 ? own : [found, ...own]).join('. ');
}

function ToolEntry(props: EntryProps) {
  const { onFindCompanies, onType, rule, text } = props;
  const lookup = useToolChoices(text);
  const choices = lookup.tools.map(({ name }) => ({ value: name, label: name }));
  const chosen = new Set(rule.values.map((value) => value.toLowerCase()));
  const ownTools = suggestOwnTools(text);
  const known = lookup.tools
    .filter(({ name }) => !chosen.has(name.toLowerCase()))
    .map(({ companyCount, name }) => ({
      ...{ value: name, label: name },
      note: companyCount === 1 ? '1 company' : `${formatNumber(companyCount)} companies`,
    }));
  const own = ownTools.map(({ label, slugs }) => ({
    ...{ value: label, label, note: 'In Companies' },
    onChoose: () => {
      onType('');
      onFindCompanies(slugs);
    },
  }));
  return (
    <>
      <ListEntry
        {...props}
        choices={{ choices, allowsOthers: true }}
        offered={[...known, ...own]}
        silence={toolSilence[lookup.phase]}
      />
      <VisuallyHidden role="status">{describeLookup(lookup, ownTools)}</VisuallyHidden>
    </>
  );
}

function Entry({ hasToolSearch, ...props }: EntryProps & { hasToolSearch: boolean }) {
  if (hasToolSearch) {
    return <ToolEntry {...props} />;
  }
  return props.choices.choices.length > 0 ? <ChoiceEntry {...props} /> : <PlainEntry {...props} />;
}

export function RuleValues(props: RuleValuesProps) {
  const { choices, onChange, rule } = props;
  const [text, setText] = useState('');
  const marker = useRef<HTMLSpanElement>(null);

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
