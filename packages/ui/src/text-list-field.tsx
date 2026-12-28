import { TagsInput } from '@mantine/core';
import type { ReactNode } from 'react';
import { Chip } from './chip.tsx';
import fieldClasses from './field.module.css';
import { joinClasses } from './join-classes.ts';
import type { Optional } from './optional.ts';
import classes from './value-field.module.css';

export type TextListFieldProps = {
  label: string;
  texts: readonly string[];
  onChange: (texts: string[]) => void;
} & Optional<{
  note: ReactNode;
  error: string;
  disabled: boolean;
  isLabelHidden: boolean;
  maxTexts: number;
  placeholder: string;
  describeText: (text: string) => string;
}>;

const classNames = {
  root: fieldClasses['root'],
  label: fieldClasses['label'],
  description: fieldClasses['description'],
  error: fieldClasses['error'],
  wrapper: fieldClasses['wrapper'],
  input: joinClasses(fieldClasses['input'], classes['input']),
  pillsList: classes['list'],
  inputField: classes['field'],
};

export function TextListField({
  label,
  texts,
  onChange,
  note,
  error,
  disabled = false,
  isLabelHidden,
  maxTexts = 20,
  placeholder = 'Type and press Enter',
  describeText = (text) => text,
}: TextListFieldProps) {
  return (
    <TagsInput
      {...(isLabelHidden === true ? { 'aria-label': label } : { label })}
      value={[...texts]}
      onChange={(next) => {
        onChange(next.map((text) => text.trim()).filter((text) => text !== ''));
      }}
      maxTags={maxTexts}
      disabled={disabled}
      {...(texts.length === 0 ? { placeholder } : {})}
      description={error === undefined ? note : undefined}
      error={error}
      withAsterisk={false}
      inputWrapperOrder={['label', 'input', 'description', 'error']}
      classNames={classNames}
      renderPill={({ value: text = '', onRemove }) => (
        <Chip {...(disabled || onRemove === undefined ? {} : { onRemove })}>
          {describeText(text)}
        </Chip>
      )}
    />
  );
}
