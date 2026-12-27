import { useEffect, useId, useRef } from 'react';
import type { FocusEvent, KeyboardEvent, ReactNode } from 'react';
import { flag } from './flag.ts';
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
  tools: ReactNode;
  footer: ReactNode;
  covers: 'tablet' | 'phone' | 'nothing';
}>;

export type PanelSectionProps = { children: ReactNode } & Optional<{
  title: string;
  isCompact: boolean;
}>;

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

const tabStops = ['a[href]', 'button', 'input', 'select', 'textarea', '[tabindex="0"]']
  .map((selector) => `${selector}:not(:disabled, [data-panel-edge])`)
  .join(', ');

function focusLastStop({ currentTarget }: FocusEvent<HTMLElement>) {
  const stops = currentTarget.parentElement?.querySelectorAll<HTMLElement>(tabStops) ?? [];
  Array.from(stops).findLast((stop) => {
    stop.focus();
    return document.activeElement === stop;
  });
}

export function SidePanel({
  title,
  note,
  tools,
  onClose,
  children,
  footer,
  covers = 'tablet',
}: SidePanelProps) {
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
      data-covers={covers}
      onKeyDown={(event) => {
        if (isOwnEscape(event)) {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <span
        tabIndex={0}
        className={classes['edge']}
        data-panel-edge="start"
        onFocus={focusLastStop}
      />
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
      {tools !== undefined && <div className={classes['tools']}>{tools}</div>}
      <div className={classes['body']}>{children}</div>
      {footer !== undefined && <div className={classes['footer']}>{footer}</div>}
      <span
        tabIndex={0}
        className={classes['edge']}
        data-panel-edge="end"
        onFocus={() => {
          heading.current?.focus();
        }}
      />
    </aside>
  );
}

export function PanelSection({ title, isCompact, children }: PanelSectionProps) {
  const id = useId();
  if (title === undefined) {
    return (
      <div className={classes['section']} data-compact={flag(isCompact)}>
        {children}
      </div>
    );
  }
  return (
    <section aria-labelledby={id} className={classes['section']} data-compact={flag(isCompact)}>
      <h3 id={id} className={classes['sectionTitle']}>
        {title}
      </h3>
      {children}
    </section>
  );
}
