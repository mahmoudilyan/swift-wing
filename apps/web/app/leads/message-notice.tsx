import { IconButton, Notice } from '@swift-wing/ui';
import { CopyButton } from '../websites/copy-button.tsx';
import type { PageMessage } from './list-context.tsx';
import classes from './list-states.module.css';

type MessageNoticeProps = { message: PageMessage; onDismiss: () => void };

export function MessageNotice({ message, onDismiss }: MessageNoticeProps) {
  const { copy, text, title, tone } = message;
  return (
    <Notice
      title={title}
      tone={tone}
      wordsRole={tone === 'failed' ? 'alert' : 'status'}
      action={
        <div className={classes['noticeActions']}>
          {copy !== undefined && <CopyButton text={copy.text}>{copy.words}</CopyButton>}
          <IconButton icon="cross" label="Dismiss" onClick={onDismiss} />
        </div>
      }
    >
      {text}
    </Notice>
  );
}
