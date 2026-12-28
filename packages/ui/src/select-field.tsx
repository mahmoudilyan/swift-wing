import { Select } from '@mantine/core';
import type { ComboboxParsedItem } from '@mantine/core';
import { useContext } from 'react';
import type { ReactNode } from 'react';
import fieldClasses from './field.module.css';
import { flag } from './flag.ts';
import { Icon } from './icon.tsx';
import { joinClasses } from './join-classes.ts';
import type { Optional } from './optional.ts';
import { PopoverContext } from './popover-context.ts';
import classes from './select-field.module.css';

export type SelectFieldOption = { value: string; label: string; disabled?: boolean };

export type SelectFieldProps = {
  label: string;
  options: readonly SelectFieldOption[];
  value: string | null;
  onChange: (value: string) => void;
} & Optional<{
  isLabelHidden: boolean;
  look: 'toolbar' | 'form' | 'night' | 'cell';
  placeholder: string;
  error: string;
  note: ReactNode;
  name: string;
  disabled: boolean;
  isSearchable: boolean;
  isMuted: boolean;
  onSearch: (search: string) => void;
}>;

const classNames = {
  root: fieldClasses['root'],
  label: fieldClasses['label'],
  description: fieldClasses['description'],
  error: fieldClasses['error'],
  wrapper: fieldClasses['wrapper'],
  input: joinClasses(fieldClasses['input'], classes['input']),
  section: classes['section'],
  dropdown: classes['dropdown'],
  options: classes['options'],
  option: classes['option'],
  empty: classes['empty'],
};

export function SelectField({
  label,
  isLabelHidden,
  look = 'toolbar',
  options,
  value,
  onChange,
  error,
  note,
  isSearchable,
  isMuted,
  onSearch,
  ...rest
}: SelectFieldProps) {
  const isInPopover = useContext(PopoverContext);
  const searchedElsewhere =
    onSearch === undefined
      ? {}
      : {
          filter: ({ options: found }: { options: ComboboxParsedItem[] }) => found,
          onSearchChange: onSearch,
        };
  return (
    <Select
      {...rest}
      {...searchedElsewhere}
      {...(isLabelHidden === true ? { 'aria-label': label } : { label })}
      data={options.map((option) => ({ ...option }))}
      value={value}
      onChange={(next) => {
        if (next !== null) {
          onChange(next);
        }
      }}
      allowDeselect={false}
      checkIconPosition="right"
      searchable={isSearchable === true || onSearch !== undefined}
      nothingFoundMessage="Nothing matches"
      classNames={classNames}
      description={error === undefined ? note : undefined}
      error={error}
      withAsterisk={false}
      inputWrapperOrder={['label', 'input', 'description', 'error']}
      rightSection={<Icon name="chevron-down" size={look === 'cell' ? 14 : 16} />}
      rightSectionPointerEvents="none"
      comboboxProps={{
        offset: 4,
        transitionProps: { duration: 0 },
        withinPortal: !isInPopover,
      }}
      data-look={look}
      data-muted={flag(isMuted)}
    />
  );
}
