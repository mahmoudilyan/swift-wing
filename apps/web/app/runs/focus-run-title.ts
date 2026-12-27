export function focusRunTitle() {
  for (const title of document.querySelectorAll<HTMLElement>('[data-run-title]')) {
    title.focus({ preventScroll: true });
  }
}
