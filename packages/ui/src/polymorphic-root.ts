import type { ComponentPropsWithRef, ElementType } from 'react';

export type PolymorphicRoot<Tag extends 'a' | 'button'> = Omit<
  ComponentPropsWithRef<Tag>,
  'children'
> & {
  component?: ElementType;
};
