import { createPolymorphicComponent } from '@mantine/core';
import type { IconName } from './icon-shapes.tsx';
import { Icon } from './icon.tsx';
import { joinClasses } from './join-classes.ts';
import type { Optional } from './optional.ts';
import classes from './phone-tab.module.css';
import type { PolymorphicRoot } from './polymorphic-root.ts';

export type PhoneTabProps = { icon: IconName; children: string } & Optional<{
  isCurrent: boolean;
}>;

function PhoneTabRoot({
  icon,
  isCurrent,
  children,
  className,
  component: Root = 'a',
  ...rest
}: PhoneTabProps & PolymorphicRoot<'a'>) {
  return (
    <Root
      {...rest}
      className={joinClasses(classes['root'], className)}
      aria-current={isCurrent === true ? 'page' : undefined}
    >
      <Icon name={icon} size={20} />
      <span>{children}</span>
    </Root>
  );
}

export const PhoneTab = createPolymorphicComponent<'a', PhoneTabProps>(PhoneTabRoot);
