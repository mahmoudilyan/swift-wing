import { Modal } from '@mantine/core';
import { useEffect, useRef } from 'react';
import type { ReactNode, RefObject } from 'react';
import classes from './dialog.module.css';
import { IconButton } from './icon-button.tsx';
import type { Optional } from './optional.ts';
import { useReturnFocus } from './use-return-focus.ts';

export type DialogProps = {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
} & Optional<{
  note: ReactNode;
  width: 480 | 560 | 640 | 760;
  footerNote: ReactNode;
  actions: ReactNode;
  isBusy: boolean;
  startsAt: 'content' | 'title';
}>;

const fields = ['input:not([type="hidden"], [type="radio"]:not(:checked))', 'select', 'textarea']
  .map((selector) => `${selector}:not(:disabled)`)
  .join(', ');

type DialogContentProps = Pick<DialogProps, 'actions' | 'children' | 'footerNote'> & {
  title: RefObject<HTMLHeadingElement | null>;
};

function DialogContent({ actions, children, footerNote, title }: DialogContentProps) {
  const body = useRef<HTMLDivElement>(null);
  const footer = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (title.current !== null) {
      title.current.focus({ preventScroll: true });
      return;
    }
    const start = body.current?.querySelector<HTMLElement>(`[data-autofocus], ${fields}`);
    const buttons = footer.current?.querySelectorAll<HTMLElement>('a[href], button:not(:disabled)');
    const target = start ?? Array.from(buttons ?? []).at(-1);
    target?.focus({ preventScroll: true });
  }, [title]);

  return (
    <>
      <div ref={body} className={classes['body']}>
        {children}
      </div>
      {(actions !== undefined || footerNote !== undefined) && (
        <div ref={footer} className={classes['footer']}>
          <div className={classes['footerNote']}>{footerNote}</div>
          <div className={classes['actions']}>{actions}</div>
        </div>
      )}
    </>
  );
}

export function Dialog({
  isOpen,
  onClose,
  title,
  note,
  width = 560,
  footerNote,
  actions,
  isBusy = false,
  startsAt = 'content',
  children,
}: DialogProps) {
  const titleStart = useRef<HTMLHeadingElement>(null);
  useReturnFocus(isOpen);
  const close = () => {
    if (!isBusy) {
      onClose();
    }
  };

  return (
    <Modal.Root
      opened={isOpen}
      onClose={close}
      closeOnClickOutside={false}
      closeOnEscape={!isBusy}
      returnFocus={false}
      transitionProps={{ duration: 0 }}
      classNames={{ inner: classes['inner'], content: classes['content'] }}
    >
      <Modal.Overlay className={classes['overlay']} />
      <Modal.Content data-width={width} data-returns-focus="">
        <div className={classes['header']}>
          <div className={classes['names']}>
            <Modal.Title
              {...(startsAt === 'title'
                ? { ref: titleStart, tabIndex: -1, 'data-autofocus': '' }
                : {})}
              className={classes['title']}
            >
              {title}
            </Modal.Title>
            {note !== undefined && <div className={classes['note']}>{note}</div>}
          </div>
          <IconButton icon="cross" label="Close" disabled={isBusy} onClick={close} />
        </div>
        <DialogContent actions={actions} footerNote={footerNote} title={titleStart}>
          {children}
        </DialogContent>
      </Modal.Content>
    </Modal.Root>
  );
}
