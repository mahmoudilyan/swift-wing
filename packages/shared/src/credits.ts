export const microsPerCredit = 1000;

const wholeNumber = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

export type CreditRounding = 'spent' | 'most';

export function toCredits({
  spentMicros,
  allowanceMicros,
}: {
  spentMicros: number;
  allowanceMicros: number | null;
}) {
  const used = Math.ceil(spentMicros / microsPerCredit);
  const left =
    allowanceMicros === null
      ? null
      : Math.max(0, Math.floor(allowanceMicros / microsPerCredit) - used);
  return { used, left };
}

export function toMicros(credits: number) {
  return Math.round(credits * microsPerCredit);
}

export function formatCreditCount(micros: number, rounding: CreditRounding = 'spent') {
  if (rounding === 'most') {
    return wholeNumber.format(Math.ceil(micros / microsPerCredit));
  }
  return micros > 0 && micros < microsPerCredit / 2
    ? '<1'
    : wholeNumber.format(Math.round(micros / microsPerCredit));
}

function withUnit(count: string) {
  return count === '1' || count === '<1' ? `${count} credit` : `${count} credits`;
}

export function formatCredits(micros: number, rounding: CreditRounding = 'spent') {
  return withUnit(formatCreditCount(micros, rounding));
}

export function formatAverageCredits(micros: number) {
  return `${oneDecimal.format(micros / microsPerCredit)} credits`;
}
