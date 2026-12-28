import { VisuallyHidden } from '@mantine/core';
import type { ComponentPropsWithRef } from 'react';
import { flag } from './flag.ts';
import type { IconName } from './icon-shapes.tsx';
import { Icon } from './icon.tsx';
import { joinClasses } from './join-classes.ts';
import type { LogoName } from './logo-shapes.tsx';
import { Logo } from './logo.tsx';
import type { Optional } from './optional.ts';
import classes from './workflow-step.module.css';

type StepState = 'failed' | 'problem' | 'not-taken';

type StepOwnProps = { icon: IconName; name: string; note: string } & Optional<{
  logo: LogoName;
  count: string;
  state: StepState;
  isSelected: boolean;
  onOpen: () => void;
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

type StepPartsProps = Pick<StepOwnProps, 'count' | 'icon' | 'logo' | 'name' | 'note' | 'state'>;

function StepParts({ icon, logo, name, note, count, state }: StepPartsProps) {
  return (
    <>
      <span className={classes['icon']}>
        <StepIcon icon={icon} logo={logo} state={state} />
      </span>
      <span className={classes['words']}>
        <span className={classes['name']}>{name}</span>{' '}
        <span className={classes['note']}>{note}</span>
      </span>{' '}
      {count !== undefined && <span className={classes['count']}>{count}</span>}
      {state === 'not-taken' && <VisuallyHidden>Not taken</VisuallyHidden>}
    </>
  );
}

export function WorkflowStep({
  icon,
  logo,
  name,
  note,
  count,
  state,
  isSelected,
  onOpen,
  className,
  'aria-label': label,
  ...rest
}: WorkflowStepProps) {
  const parts = (
    <StepParts icon={icon} logo={logo} name={name} note={note} count={count} state={state} />
  );
  const look = {
    className: joinClasses(classes['step'], className),
    'data-state': state,
    'data-selected': flag(isSelected),
  };
  return onOpen === undefined ? (
    <div {...look}>{parts}</div>
  ) : (
    <button
      {...rest}
      {...look}
      type="button"
      aria-label={label}
      aria-current={isSelected === true ? 'true' : undefined}
      onClick={onOpen}
    >
      {parts}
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

export type StepLinkProps = Optional<{ onAdd: () => void; label: string; isFaded: boolean }>;

export function StepLink({ onAdd, label = 'Add a step here', isFaded }: StepLinkProps) {
  return (
    <div className={classes['link']} data-faded={flag(isFaded)}>
      {onAdd !== undefined && (
        <button type="button" className={classes['add']} aria-label={label} onClick={onAdd}>
          <Icon name="plus" size={12} />
        </button>
      )}
    </div>
  );
}

export type StepTargetProps = { label: string } & Optional<{
  onChoose: () => void;
  isNearest: boolean;
  isCompact: boolean;
}>;

export function StepTarget({ label, onChoose, isNearest, isCompact }: StepTargetProps) {
  return (
    <div className={classes['link']} data-compact={flag(isCompact)}>
      {onChoose === undefined ? (
        <div className={classes['target']} data-nearest={flag(isNearest)} />
      ) : (
        <button type="button" className={classes['target']} aria-label={label} onClick={onChoose}>
          Move here
        </button>
      )}
    </div>
  );
}
