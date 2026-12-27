import { useEffect, useId, useRef } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { IconButton } from './icon-button.tsx';
import type { Optional } from './optional.ts';
import classes from './side-panel.module.css';
import { useReturnFocus } from './use-return-focus.ts';

export type SidePanelProps = {
  title: string;
  onClose: () => void;
  children: ReactNode;
} & Optional<{
  note: ReactNode;
  footer: ReactNode;
}>;

export type PanelSectionProps = { title: string; children: ReactNode };

function isOwnEscape(event: KeyboardEvent<HTMLElement>) {
  return (
    event.key === 'Escape' &&
    !event.defaultPrevented &&
    !event.nativeEvent.isComposing &&
    event.target instanceof Element &&
    event.currentTarget.contains(event.target) &&
    event.target.getAttribute('data-mantine-stop-propagation') !== 'true'
  );
}

export function SidePanel({ title, note, onClose, children, footer }: SidePanelProps) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  useReturnFocus(true);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);

  return (
    <aside
      aria-labelledby={id}
      className={classes['root']}
      data-returns-focus=""
      onKeyDown={(event) => {
        if (isOwnEscape(event)) {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div className={classes['header']}>
        <div className={classes['names']}>
          <h2 id={id} ref={heading} tabIndex={-1} className={classes['title']}>
            {title}
          </h2>
          {note !== undefined && <div className={classes['note']}>{note}</div>}
        </div>
        <span className={classes['close']}>
          <IconButton icon="cross" label="Close" onClick={onClose} />
        </span>
      </div>
      <div className={classes['body']}>{children}</div>
      {footer !== undefined && <div className={classes['footer']}>{footer}</div>}
    </aside>
  );
}

export function PanelSection({ title, children }: PanelSectionProps) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={classes['section']}>
      <h3 id={id} className={classes['sectionTitle']}>
        {title}
      </h3>
      {children}
    </section>
  );
}
