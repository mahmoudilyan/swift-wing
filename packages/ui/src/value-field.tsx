import { TagsInput } from '@mantine/core';
import { Chip } from './chip.tsx';
import fieldClasses from './field.module.css';
import { Icon } from './icon.tsx';
import { joinClasses } from './join-classes.ts';
import type { Optional } from './optional.ts';
import selectClasses from './select-field.module.css';
import classes from './value-field.module.css';

export type ValueFieldProps = {
  label: string;
  states: readonly { value: string; label: string }[];
  state: string | null;
  texts: readonly string[];
  onChooseState: (state: string) => void;
  onChangeTexts: (texts: string[]) => void;
} & Optional<{ error: string; placeholder: string; maxTexts: number }>;

const statePrefix = 'state:';

const classNames = {
  root: fieldClasses['root'],
  error: fieldClasses['error'],
  wrapper: fieldClasses['wrapper'],
  input: joinClasses(fieldClasses['input'], classes['input']),
  pillsList: classes['list'],
  inputField: classes['field'],
  section: selectClasses['section'],
  dropdown: selectClasses['dropdown'],
  options: selectClasses['options'],
  option: selectClasses['option'],
  empty: selectClasses['empty'],
};

export function ValueField({
  label,
  states,
  state,
  texts,
  onChooseState,
  onChangeTexts,
  error,
  placeholder = 'Type a value',
  maxTexts = 20,
}: ValueFieldProps) {
  const value = state === null ? [...texts] : [`${statePrefix}${state}`];
  const nameOf = (key: string) =>
    states.find((option) => `${statePrefix}${option.value}` === key)?.label;

  function change(next: string[]) {
    const added = next.find((item) => !value.includes(item));
    const chosen = states.find(
      (option) =>
        `${statePrefix}${option.value}` === added ||
        option.label.toLowerCase() === added?.trim().toLowerCase(),
    );
    if (chosen !== undefined) {
      onChooseState(chosen.value);
      return;
    }
    onChangeTexts(
      next.map((item) => item.trim()).filter((item) => item !== '' && nameOf(item) === undefined),
    );
  }

  return (
    <TagsInput
      aria-label={label}
      data={states.map((option) => ({
        value: `${statePrefix}${option.value}`,
        label: option.label,
      }))}
      value={value}
      onChange={change}
      maxTags={maxTexts}
      {...(value.length === 0 ? { placeholder } : {})}
      error={error}
      withAsterisk={false}
      classNames={classNames}
      rightSection={<Icon name="chevron-down" />}
      rightSectionPointerEvents="none"
      comboboxProps={{ offset: 4, transitionProps: { duration: 0 } }}
      renderPill={({ value: item = '', onRemove }) => {
        const name = nameOf(item);
        return name === undefined ? (
          <Chip {...(onRemove === undefined ? {} : { onRemove })}>{item}</Chip>
        ) : (
          <span className={classes['state']}>{name}</span>
        );
      }}
    />
  );
}
