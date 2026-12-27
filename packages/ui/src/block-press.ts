import type { MouseEvent } from 'react';

export function blockPress(event: MouseEvent<HTMLElement>) {
  event.preventDefault();
  event.stopPropagation();
}
