import { Modal } from '@mantine/core';
import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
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
}>;

const fields = ['input:not([type="hidden"], [type="radio"]:not(:checked))', 'select', 'textarea']
  .map((selector) => `${selector}:not(:disabled)`)
  .join(', ');

type DialogContentProps = Pick<DialogProps, 'actions' | 'children' | 'footerNote'>;

function DialogContent({ actions, children, footerNote }: DialogContentProps) {
  const body = useRef<HTMLDivElement>(null);
  const footer = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const start = body.current?.querySelector<HTMLElement>(`[data-autofocus], ${fields}`);
    const buttons = footer.current?.querySelectorAll<HTMLElement>('a[href], button:not(:disabled)');
    const target = start ?? Array.from(buttons ?? []).at(-1);
    target?.focus({ preventScroll: true });
  }, []);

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
  children,
}: DialogProps) {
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
            <Modal.Title className={classes['title']}>{title}</Modal.Title>
            {note !== undefined && <div className={classes['note']}>{note}</div>}
          </div>
          <IconButton icon="cross" label="Close" disabled={isBusy} onClick={close} />
        </div>
        <DialogContent actions={actions} footerNote={footerNote}>
          {children}
        </DialogContent>
      </Modal.Content>
    </Modal.Root>
  );
}
