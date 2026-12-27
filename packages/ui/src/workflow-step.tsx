import type { ComponentPropsWithRef } from 'react';
import type { IconName } from './icon-shapes.tsx';
import { Icon } from './icon.tsx';
import { joinClasses } from './join-classes.ts';
import type { LogoName } from './logo-shapes.tsx';
import { Logo } from './logo.tsx';
import type { Optional } from './optional.ts';
import classes from './workflow-step.module.css';

type StepState = 'selected' | 'failed' | 'problem';

type StepOwnProps = { icon: IconName; name: string; note: string; onOpen: () => void } & Optional<{
  logo: LogoName;
  count: string;
  state: StepState;
}>;

export type WorkflowStepProps = StepOwnProps &
  Omit<ComponentPropsWithRef<'button'>, 'children' | 'name' | 'onClick' | 'type'>;

function StepIcon({ icon, logo, state }: Pick<StepOwnProps, 'icon' | 'logo' | 'state'>) {
  if (state === 'failed') {
    return <Icon name="failed" />;
  }
  if (state === 'problem') {
    return <Icon name="alert" />;
  }
  return logo === undefined ? <Icon name={icon} /> : <Logo name={logo} />;
}

export function WorkflowStep({
  icon,
  logo,
  name,
  note,
  count,
  state,
  onOpen,
  className,
  ...rest
}: WorkflowStepProps) {
  return (
    <button
      {...rest}
      type="button"
      className={joinClasses(classes['step'], className)}
      onClick={onOpen}
      aria-pressed={state === 'selected'}
      data-state={state}
    >
      <span className={classes['icon']}>
        <StepIcon icon={icon} logo={logo} state={state} />
      </span>
      <span className={classes['words']}>
        <span className={classes['name']}>{name}</span>
        <span className={classes['note']}>{note}</span>
      </span>
      {count !== undefined && <span className={classes['count']}>{count}</span>}
    </button>
  );
}

export type NewStepSlotProps = Optional<{ children: string; onChoose: () => void }>;

export function NewStepSlot({ children = 'New step', onChoose }: NewStepSlotProps) {
  const parts = (
    <>
      <Icon name="plus" />
      <span>{children}</span>
    </>
  );
  return onChoose === undefined ? (
    <div className={classes['slot']}>{parts}</div>
  ) : (
    <button type="button" className={classes['slot']} onClick={onChoose}>
      {parts}
    </button>
  );
}

export type StepLinkProps = Optional<{ onAdd: () => void; label: string }>;

export function StepLink({ onAdd, label = 'Add a step here' }: StepLinkProps) {
  return (
    <div className={classes['link']}>
      {onAdd !== undefined && (
        <button type="button" className={classes['add']} aria-label={label} onClick={onAdd}>
          <Icon name="plus" size={12} />
        </button>
      )}
    </div>
  );
}
