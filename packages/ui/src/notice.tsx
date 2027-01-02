import type { ReactNode } from 'react';
import type { IconName } from './icon-shapes.tsx';
import { Icon } from './icon.tsx';
import classes from './notice.module.css';
import type { Optional } from './optional.ts';

const toneIcons = {
  failed: 'failed',
  capped: 'limit',
  running: 'running',
  done: 'check',
  plain: null,
} as const satisfies Record<string, IconName | null>;

export type NoticeTone = keyof typeof toneIcons;
export type NoticeProps = { title: string } & Optional<{
  children: ReactNode;
  action: ReactNode;
  tone: NoticeTone;
  isAnnounced: boolean;
  wordsRole: 'alert' | 'status';
}>;

export function Notice({
  title,
  children,
  action,
  tone = 'failed',
  isAnnounced,
  wordsRole,
}: NoticeProps) {
  const icon = toneIcons[tone];
  return (
    <div className={classes['root']} role={isAnnounced === true ? 'alert' : undefined}>
      <div className={classes['body']}>
        {icon !== null && (
          <span className={classes['icon']} data-tone={tone}>
            <Icon name={icon} isSpinning={tone === 'running'} />
          </span>
        )}
        <div className={classes['words']} role={wordsRole}>
          <span className={classes['title']}>{title}</span>
          {children !== undefined && <span className={classes['text']}>{children}</span>}
        </div>
      </div>
      {action}
    </div>
  );
}
