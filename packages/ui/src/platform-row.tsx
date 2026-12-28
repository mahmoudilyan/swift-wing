import { useId } from 'react';
import type { ReactNode } from 'react';
import { Checkbox } from './checkbox.tsx';
import { flag } from './flag.ts';
import type { IconName } from './icon-shapes.tsx';
import { Icon } from './icon.tsx';
import type { LogoName } from './logo-shapes.tsx';
import { Logo } from './logo.tsx';
import type { Optional } from './optional.ts';
import classes from './platform-row.module.css';

type Mark = { logo: LogoName; icon?: never } | { icon: IconName; logo?: never };

export type PlatformRowProps = Mark & { name: string; note: string } & Optional<{
    action: ReactNode;
    link: (name: string) => ReactNode;
    isSelected: boolean;
    isLocked: boolean;
    isFailed: boolean;
    noteId: string;
    choice: {
      checked: boolean;
      onChange: (checked: boolean) => void;
      disabled?: boolean | undefined;
      describedBy?: string | undefined;
      isInvalid?: boolean | undefined;
    };
  }>;

export function PlatformRow({
  logo,
  icon,
  name,
  note,
  action,
  choice,
  isFailed,
  isLocked,
  isSelected,
  link,
  noteId: ownNoteId,
}: PlatformRowProps) {
  const generatedId = useId();
  const noteId = ownNoteId ?? generatedId;
  const words = (
    <>
      <span className={classes['logo']}>
        {logo === undefined ? <Icon name={icon} size={20} /> : <Logo name={logo} size={20} />}
      </span>
      <span className={classes['words']}>
        <span className={classes['name']}>{link === undefined ? name : link(name)}</span>
        <span id={noteId} className={classes['note']} data-failed={flag(isFailed)}>
          {note}
        </span>
      </span>
    </>
  );
  return (
    <div
      className={classes['root']}
      data-linked={flag(link !== undefined)}
      data-selected={flag(isSelected)}
      data-locked={flag(isLocked)}
    >
      {choice === undefined ? (
        <div className={classes['body']}>{words}</div>
      ) : (
        <label className={classes['body']}>
          <Checkbox
            {...choice}
            label={name}
            isLabelHidden
            describedBy={[noteId, choice.describedBy].filter(Boolean).join(' ')}
          />
          {words}
        </label>
      )}
      {action !== undefined && <div className={classes['action']}>{action}</div>}
    </div>
  );
}
