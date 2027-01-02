import { Button, IconButton, Notice } from '@swift-wing/ui';
import { flushSync } from 'react-dom';
import { CopyButton } from '../websites/copy-button.tsx';
import { describeAgreementNotes, noNotes } from './describe-agreement.ts';
import { keepFocus } from './keep-focus.ts';
import { useList } from './list-context.tsx';
import type { PageMessage, PageNotice } from './list-context.tsx';
import classes from './list-states.module.css';
import { findLoadedLead } from './store/list-state.ts';

type MessageNoticeProps = {
  message: PageNotice;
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
  const { ask, message, say, state } = useList();
  const notes = describeAgreementNotes(message?.agreement, {
    columns: state.head.columns,
    findLead: (id) => findLoadedLead(state, id)?.lead,
  });

  function dismiss(next: PageMessage | null) {
    flushSync(() => {
      say(next);
    });
    keepFocus();
  }

  return (
    <>
      {message?.title !== undefined && (
        <MessageNotice
          message={message}
          onDismiss={() => {
            dismiss(message.agreement === undefined ? null : { agreement: message.agreement });
          }}
        />
      )}
      {notes !== null && (
        <MessageNotice
          message={{ ...notes, tone: 'plain' }}
          onDismiss={() => {
            dismiss(message?.title === undefined ? null : { ...message, agreement: noNotes });
          }}
          {...(notes.gone.length === 0
            ? {}
            : {
                onBlock: () => {
                  ask({ kind: 'do-not-contact', leads: notes.gone });
                },
              })}
        />
      )}
    </>
  );
}
