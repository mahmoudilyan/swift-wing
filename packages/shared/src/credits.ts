import { z } from 'zod';

export const microsPerCredit = 10_000;
export const creditStepMicros = 1000;
export const fewCredits = 100;

export const creditAmountSchema = z.number().min(0);

const stepsPerCredit = microsPerCredit / creditStepMicros;
const oneDecimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });

export type CreditRounding = 'spent' | 'most';

export function roundCreditsDown(micros: number) {
  return Math.floor(micros / creditStepMicros) / stepsPerCredit;
}

export function roundCreditsUp(micros: number) {
  return Math.ceil(micros / creditStepMicros) / stepsPerCredit;
}

export function toCredits({
  spentMicros,
  allowanceMicros,
}: {
  spentMicros: number;
  allowanceMicros: number | null;
}) {
  const usedMicros = Math.ceil(spentMicros / creditStepMicros) * creditStepMicros;
  const left =
    allowanceMicros === null ? null : Math.max(0, roundCreditsDown(allowanceMicros - usedMicros));
  return { used: roundCreditsUp(spentMicros), left };
}

export function toMicros(credits: number) {
  return Math.round(credits * microsPerCredit);
}

export function countPayable(credits: number, priceMicros: number) {
  return Math.floor(toMicros(credits) / priceMicros);
}

export function formatCreditCount(micros: number, rounding: CreditRounding = 'spent') {
  if (rounding === 'most') {
    return oneDecimal.format(roundCreditsUp(micros));
  }
  return micros > 0 && micros < creditStepMicros / 2
    ? '<0.1'
    : oneDecimal.format(Math.round(micros / creditStepMicros) / stepsPerCredit);
}

export function nameCredits(count: string) {
  return `${count} ${count === '1' ? 'credit' : 'credits'}`;
}

export function formatCredits(micros: number, rounding: CreditRounding = 'spent') {
  return nameCredits(formatCreditCount(micros, rounding));
}
