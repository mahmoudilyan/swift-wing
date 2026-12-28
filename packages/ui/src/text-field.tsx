import { TextInput } from '@mantine/core';
import type { ComponentPropsWithRef, ReactNode } from 'react';
import classes from './field.module.css';
import type { Optional } from './optional.ts';

type NativeProps = Omit<
  ComponentPropsWithRef<'input'>,
  'className' | 'color' | 'height' | 'size' | 'style' | 'type' | 'width'
>;

export type TextFieldProps = { label: string } & NativeProps &
  Optional<{
    isLabelHidden: boolean;
    note: ReactNode;
    error: string;
    size: 'control' | 'form';
    type: 'text' | 'date' | 'email' | 'url';
  }>;

export function TextField({
  label,
  isLabelHidden,
  note,
  error,
  size = 'control',
  type = 'text',
  ...rest
}: TextFieldProps) {
  return (
    <TextInput
      {...rest}
      {...(isLabelHidden === true ? { 'aria-label': label } : { label })}
      type={type}
      classNames={classes}
      description={error === undefined ? note : undefined}
      error={error}
      withAsterisk={false}
      inputWrapperOrder={['label', 'input', 'description', 'error']}
      data-field-size={size}
    />
  );
}
