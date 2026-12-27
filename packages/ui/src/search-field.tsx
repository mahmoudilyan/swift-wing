import { TextInput } from '@mantine/core';
import { useRef } from 'react';
import fieldClasses from './field.module.css';
import { flag } from './flag.ts';
import { IconButton } from './icon-button.tsx';
import { Icon } from './icon.tsx';
import { joinClasses } from './join-classes.ts';
import type { Optional } from './optional.ts';
import classes from './search-field.module.css';

export type SearchFieldProps = {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
} & Optional<{ disabled: boolean; name: string; isWide: boolean }>;

const classNames = {
  root: classes['root'],
  wrapper: fieldClasses['wrapper'],
  input: joinClasses(fieldClasses['input'], classes['input']),
  section: classes['section'],
};

export function SearchField({
  label,
  value,
  onChange,
  disabled,
  isWide,
  ...rest
}: SearchFieldProps) {
  const input = useRef<HTMLInputElement>(null);
  const canClear = value !== '' && disabled !== true;

  return (
    <TextInput
      {...rest}
      ref={input}
      data-wide={flag(isWide)}
      type="search"
      aria-label={label}
      value={value}
      onChange={(event) => {
        onChange(event.currentTarget.value);
      }}
      disabled={disabled}
      classNames={classNames}
      leftSection={<Icon name="search" />}
      leftSectionPointerEvents="none"
      rightSection={
        canClear && (
          <IconButton
            icon="cross"
            label="Clear search"
            onClick={() => {
              onChange('');
              input.current?.focus();
            }}
          />
        )
      }
    />
  );
}
