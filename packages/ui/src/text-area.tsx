import { Textarea } from '@mantine/core';
import type { ComponentPropsWithRef, ReactNode } from 'react';
import classes from './field.module.css';
import { joinClasses } from './join-classes.ts';
import type { Optional } from './optional.ts';
import areaClasses from './text-area.module.css';

type NativeProps = Omit<
  ComponentPropsWithRef<'textarea'>,
  'className' | 'color' | 'height' | 'rows' | 'size' | 'style' | 'width'
>;

export type TextAreaProps = { label: string } & NativeProps &
  Optional<{ note: ReactNode; error: string }>;

const classNames = { ...classes, input: joinClasses(classes['input'], areaClasses['input']) };

export function TextArea({ note, error, ...rest }: TextAreaProps) {
  return (
    <Textarea
      {...rest}
      classNames={classNames}
      description={error === undefined ? note : undefined}
      error={error}
      withAsterisk={false}
      autosize
      minRows={4}
      maxRows={12}
      inputWrapperOrder={['label', 'input', 'description', 'error']}
    />
  );
}
