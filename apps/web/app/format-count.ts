const numberFormat = new Intl.NumberFormat('en-US');

export function formatNumber(value: number) {
  return numberFormat.format(value);
}

export function formatCount(count: number, noun: string) {
  return `${formatNumber(count)} ${noun}${count === 1 ? '' : 's'}`;
}
