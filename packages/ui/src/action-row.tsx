import { useId } from 'react';
import type { ReactNode } from 'react';
import classes from './action-row.module.css';
import { Checkbox } from './checkbox.tsx';
import { flag } from './flag.ts';
import type { IconName } from './icon-shapes.tsx';
import { Icon } from './icon.tsx';
import type { LogoName } from './logo-shapes.tsx';
import { Logo } from './logo.tsx';
import type { Optional } from './optional.ts';

type Mark = { icon: IconName; logo?: never } | { logo: LogoName; icon?: never };

export type ActionRowProps = Mark & {
  name: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
} & Optional<{
    note: string;
    isFailed: boolean;
    disabled: boolean;
    target: ReactNode;
    action: ReactNode;
  }>;

export function ActionRow({
  icon,
  logo,
  name,
  checked,
  onChange,
  note,
  isFailed,
  disabled,
  target,
  action,
}: ActionRowProps) {
  const noteId = useId();
  return (
    <div
      className={classes['root']}
      data-ticked={flag(checked)}
      data-disabled={flag(disabled === true)}
    >
      <label className={classes['choice']}>
        <Checkbox
          label={name}
          isLabelHidden
          checked={checked}
          onChange={onChange}
          disabled={disabled}
          describedBy={note === undefined ? undefined : noteId}
        />
        <span className={classes['icon']}>
          {logo === undefined ? <Icon name={icon} /> : <Logo name={logo} />}
        </span>
        <span className={classes['words']}>
          <span className={classes['name']}>{name}</span>
          {note !== undefined && (
            <span id={noteId} className={classes['note']} data-failed={flag(isFailed)}>
              {note}
            </span>
          )}
        </span>
      </label>
      {target !== undefined && checked && (
        <div className={classes['end']} data-field="">
          {target}
        </div>
      )}
      {action !== undefined && <div className={classes['end']}>{action}</div>}
    </div>
  );
}
