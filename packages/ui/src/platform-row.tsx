import { useId } from 'react';
import type { ReactNode } from 'react';
import { Checkbox } from './checkbox.tsx';
import type { LogoName } from './logo-shapes.tsx';
import { Logo } from './logo.tsx';
import type { Optional } from './optional.ts';
import classes from './platform-row.module.css';

export type PlatformRowProps = { logo: LogoName; name: string; note: string } & Optional<{
  action: ReactNode;
  choice: {
    checked: boolean;
    onChange: (checked: boolean) => void;
    disabled?: boolean | undefined;
  };
}>;

export function PlatformRow({ logo, name, note, action, choice }: PlatformRowProps) {
  const noteId = useId();
  const words = (
    <>
      <span className={classes['logo']}>
        <Logo name={logo} size={20} />
      </span>
      <span className={classes['words']}>
        <span className={classes['name']}>{name}</span>
        <span id={noteId} className={classes['note']}>
          {note}
        </span>
      </span>
    </>
  );
  return (
    <div className={classes['root']}>
      {choice === undefined ? (
        <div className={classes['body']}>{words}</div>
      ) : (
        <label className={classes['body']}>
          <Checkbox {...choice} label={name} isLabelHidden describedBy={noteId} />
          {words}
        </label>
      )}
      {action}
    </div>
  );
}
