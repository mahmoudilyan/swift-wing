import type { ReactNode } from 'react';
import { Icon } from './icon.tsx';
import classes from './notice.module.css';
import type { Optional } from './optional.ts';

export type NoticeProps = { title: string } & Optional<{
  children: ReactNode;
  action: ReactNode;
  tone: 'failed' | 'plain';
  isAnnounced: boolean;
}>;

export function Notice({ title, children, action, tone = 'failed', isAnnounced }: NoticeProps) {
  return (
    <div className={classes['root']} role={isAnnounced === true ? 'alert' : undefined}>
      <div className={classes['body']}>
        {tone === 'failed' && (
          <span className={classes['icon']}>
            <Icon name="failed" />
          </span>
        )}
        <div className={classes['words']}>
          <span className={classes['title']}>{title}</span>
          {children !== undefined && <span className={classes['text']}>{children}</span>}
        </div>
      </div>
      {action}
    </div>
  );
}
