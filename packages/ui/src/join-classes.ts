export function joinClasses(...names: readonly (string | undefined)[]) {
  return names.filter((name) => name !== undefined && name !== '').join(' ');
}
