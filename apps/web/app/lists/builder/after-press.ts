export function afterPress(run: () => void) {
  if (document.documentElement.matches(':active')) {
    document.addEventListener('mouseup', run, { capture: true, once: true });
  } else {
    run();
  }
}
