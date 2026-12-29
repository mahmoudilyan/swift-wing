export function cleanText(value: string | null | undefined) {
  return (value ?? '').replaceAll('\0', '').toWellFormed().trim();
}
