const longestAmount = 12;

type AmountEdit = {
  previous: string;
  next: string;
  caret: number;
  isForwardDelete: boolean;
};

const countDigits = (text: string) => text.replaceAll(/\D/g, '').length;

export function formatAmount(value: number | null) {
  return value === null ? '' : new Intl.NumberFormat('en-US').format(value);
}

function removeDigitBesideComma({ next, caret, isForwardDelete }: AmountEdit) {
  const digits = next.replaceAll(/\D/g, '');
  const before = countDigits(next.slice(0, caret));
  const removed = isForwardDelete ? before : before - 1;
  return {
    digits: digits.slice(0, Math.max(0, removed)) + digits.slice(removed + 1),
    digitsBeforeCaret: Math.max(0, removed),
  };
}

export function editAmount(edit: AmountEdit) {
  const { previous, next, caret } = edit;
  const digits = next.replaceAll(/\D/g, '');
  const lostOnlyComma =
    next.length === previous.length - 1 && digits === previous.replaceAll(/\D/g, '');
  const changed = lostOnlyComma
    ? removeDigitBesideComma(edit)
    : { digits, digitsBeforeCaret: countDigits(next.slice(0, caret)) };
  const kept = changed.digits.slice(0, longestAmount);
  return {
    value: kept === '' ? null : Number(kept),
    digitsAfterCaret: Math.max(0, kept.length - changed.digitsBeforeCaret),
  };
}

export function findCaret(text: string, digitsAfterCaret: number) {
  let caret = text.length;
  let passed = 0;
  while (passed < digitsAfterCaret && caret > 0) {
    caret -= 1;
    if (text.charAt(caret) !== ',') {
      passed += 1;
    }
  }
  return caret;
}
