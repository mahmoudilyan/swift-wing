import { useEffect, useRef } from 'react';
import { findPinnedProgress, findStop } from './find-pinned-progress.ts';

const pinCondition =
  'screen and (min-width: 75em) and (min-height: 42.5em) and (prefers-reduced-motion: no-preference)';

function showProgress(section: HTMLElement, thresholds: readonly number[]) {
  const { top, height } = section.getBoundingClientRect();
  const viewport = section.firstElementChild?.clientHeight ?? height;
  const progress = findPinnedProgress({ top, height, viewport });
  section.style.setProperty('--scroll-progress', progress.toFixed(4));
  section.dataset['stop'] = String(findStop(progress, thresholds));
}

function followScroll(section: HTMLElement, thresholds: readonly number[]) {
  let frame = 0;
  const requestUpdate = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      showProgress(section, thresholds);
    });
  };
  showProgress(section, thresholds);
  window.addEventListener('scroll', requestUpdate, { passive: true });
  window.addEventListener('resize', requestUpdate);
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener('scroll', requestUpdate);
    window.removeEventListener('resize', requestUpdate);
    section.style.removeProperty('--scroll-progress');
    delete section.dataset['stop'];
  };
}

export function usePinnedProgress(thresholds: readonly number[]) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const section = ref.current;
    if (section === null) {
      return;
    }
    const pinned = window.matchMedia(pinCondition);
    let stopFollowing: (() => void) | undefined;
    const update = () => {
      stopFollowing?.();
      stopFollowing = pinned.matches ? followScroll(section, thresholds) : undefined;
    };
    update();
    pinned.addEventListener('change', update);
    return () => {
      pinned.removeEventListener('change', update);
      stopFollowing?.();
    };
  }, [thresholds]);

  return ref;
}
