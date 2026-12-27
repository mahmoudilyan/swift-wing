import { useLayoutEffect } from 'react';

function findOpener() {
  const active = document.activeElement;
  const menuTriggerId = active?.closest('[role="menu"]')?.getAttribute('aria-labelledby');
  return (menuTriggerId ? document.getElementById(menuTriggerId) : null) ?? active;
}

function isFocusFree() {
  const active = document.activeElement;
  return (
    active === null || active === document.body || active.closest('[data-returns-focus]') !== null
  );
}

export function useReturnFocus(isOpen: boolean) {
  useLayoutEffect(() => {
    if (!isOpen) {
      return;
    }
    const opener = findOpener();
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected && isFocusFree()) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [isOpen]);
}
