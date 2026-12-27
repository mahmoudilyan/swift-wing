import { useId } from 'react';
import type { ReactNode } from 'react';
import type { Optional } from './optional.ts';
import classes from './setting-part.module.css';

export type SettingPartProps = { title: string; children: ReactNode } & Optional<{
  note: ReactNode;
  width: 480 | 720 | 880;
}>;

export function SettingPart({ title, note, children, width = 480 }: SettingPartProps) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={classes['root']}>
      <div className={classes['names']}>
        <h2 id={id} className={classes['title']}>
          {title}
        </h2>
        {note !== undefined && <div className={classes['note']}>{note}</div>}
      </div>
      <div className={classes['fields']} data-width={width}>
        {children}
      </div>
    </section>
  );
}
