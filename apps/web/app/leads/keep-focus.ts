export function keepFocus() {
  for (const places of ['[role="grid"] [tabindex="0"]', 'main h1[tabindex]']) {
    for (const place of document.querySelectorAll<HTMLElement>(places)) {
      if (document.activeElement === document.body) {
        place.focus({ preventScroll: true });
      }
    }
  }
}
