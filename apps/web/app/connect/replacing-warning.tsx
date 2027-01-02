import { useLayoutEffect, useRef } from 'react';
import classes from './account-chooser.module.css';

const leastRoomForAccounts = 80;

function keepFocusClear(warning: HTMLElement, scroller: HTMLElement) {
  const height = warning.offsetHeight;
  const isPinned = scroller.clientHeight - height >= leastRoomForAccounts;
  warning.toggleAttribute('data-pinned', isPinned);
  scroller.style.scrollPaddingBottom = isPinned ? `${height}px` : '';
}

type ReplacingWarningProps = { id: string; words: string | undefined };

export function ReplacingWarning({ id, words }: ReplacingWarningProps) {
  const warning = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = warning.current;
    const scroller = element?.parentElement;
    if (!element || !scroller) {
      return undefined;
    }
    const update = () => {
      keepFocusClear(element, scroller);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    observer.observe(scroller);
    return () => {
      observer.disconnect();
    };
  }, [words]);
  return (
    <div ref={warning} id={id} role="status" className={classes['news']}>
      {words}
    </div>
  );
}
