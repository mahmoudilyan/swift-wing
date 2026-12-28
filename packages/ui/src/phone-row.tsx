import { createPolymorphicComponent } from '@mantine/core';
import { Children } from 'react';
import type { ReactNode } from 'react';
import { flag } from './flag.ts';
import { Icon } from './icon.tsx';
import { joinClasses } from './join-classes.ts';
import type { Optional } from './optional.ts';
import classes from './phone-row.module.css';
import type { PolymorphicRoot } from './polymorphic-root.ts';

export type PhoneRowProps = { title: string } & Optional<{
  note: string;
  state: ReactNode;
  isMuted: boolean;
  isOneLine: boolean;
}>;

function PhoneRowRoot({
  title,
  note,
  state,
  isMuted,
  isOneLine,
  className,
  component: Root = 'a',
  ...rest
}: PhoneRowProps & PolymorphicRoot<'a'>) {
  return (
    <Root
      {...rest}
      {...(Root === 'button' ? { type: 'button' } : {})}
      className={joinClasses(classes['root'], className)}
      data-muted={flag(isMuted)}
      data-one-line={flag(isOneLine)}
    >
      <span className={classes['words']}>
        <span className={classes['title']}>{title}</span>
        {note !== undefined && <span className={classes['note']}>{note}</span>}
        {state}
      </span>
      <Icon name="chevron-right" />
    </Root>
  );
}

export const PhoneRow = createPolymorphicComponent<'a', PhoneRowProps>(PhoneRowRoot);

export type PhoneRowsProps = { label: string; children: ReactNode };

export function PhoneRows({ label, children }: PhoneRowsProps) {
  return (
    <ul role="list" aria-label={label} className={classes['rows']}>
      {Children.map(children, (row) => (
        <li>{row}</li>
      ))}
    </ul>
  );
}
