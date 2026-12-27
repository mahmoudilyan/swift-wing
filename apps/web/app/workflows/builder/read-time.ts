export function readTime(text: string) {
  const [, hours, minutes = '00'] = /^(\d{1,2})(?:[:.]?(\d{2}))?$/u.exec(text.trim()) ?? [];
  const hour = Number(hours);
  return hours === undefined || hour > 23 || Number(minutes) > 59
    ? undefined
    : `${String(hour).padStart(2, '0')}:${minutes}`;
}
