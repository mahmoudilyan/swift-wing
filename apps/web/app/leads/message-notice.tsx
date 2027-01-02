import { Button, IconButton, Notice } from '@swift-wing/ui';
import { CopyButton } from '../websites/copy-button.tsx';
import { useList } from './list-context.tsx';
import type { PageMessage } from './list-context.tsx';
import classes from './list-states.module.css';

type MessageNoticeProps = {
  message: PageMessage;
  onBlock?: () => void;
  onDismiss: () => void;
};

export function MessageNotice({ message, onBlock, onDismiss }: MessageNoticeProps) {
  const { copy, text, title, tone } = message;
  return (
    <Notice
      title={title}
      tone={tone}
      wordsRole={tone === 'failed' ? 'alert' : 'status'}
      action={
        <div className={classes['noticeActions']}>
          {copy !== undefined && <CopyButton text={copy.text}>{copy.words}</CopyButton>}
          {onBlock !== undefined && <Button onClick={onBlock}>Don&apos;t contact</Button>}
          <IconButton icon="cross" label="Dismiss" onClick={onDismiss} />
        </div>
      }
    >
      {text}
    </Notice>
  );
}

export function ListMessage() {
  const { ask, message, say } = useList();
  if (message === null) {
    return null;
  }
  const { withoutDate } = message;
  return (
    <MessageNotice
      message={message}
      onDismiss={() => {
        say(null);
      }}
      {...(withoutDate === undefined
        ? {}
        : {
            onBlock: () => {
              ask({ kind: 'do-not-contact', leads: withoutDate });
            },
          })}
    />
  );
}
