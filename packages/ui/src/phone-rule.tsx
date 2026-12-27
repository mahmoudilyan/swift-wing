import { createPolymorphicComponent } from '@mantine/core';
import { Icon } from './icon.tsx';
import { joinClasses } from './join-classes.ts';
import classes from './phone-rule.module.css';
import type { PolymorphicRoot } from './polymorphic-root.ts';

export type PhoneRuleProps = { subject: string; values: string };

function PhoneRuleRoot({
  subject,
  values,
  className,
  component: Root = 'button',
  ...rest
}: PhoneRuleProps & PolymorphicRoot<'button'>) {
  return (
    <Root
      {...rest}
      {...(Root === 'button' ? { type: 'button' } : {})}
      className={joinClasses(classes['root'], className)}
    >
      <span className={classes['words']}>
        <span className={classes['subject']}>{subject}</span>
        <span className={classes['values']}>{values}</span>
      </span>
      <Icon name="chevron-right" />
    </Root>
  );
}

export const PhoneRule = createPolymorphicComponent<'button', PhoneRuleProps>(PhoneRuleRoot);
