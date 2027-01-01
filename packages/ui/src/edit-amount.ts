const longestAmount = 12;

type AmountEdit = {
  previous: string;
  next: string;
  caret: number;
  isForwardDelete: boolean;
  hasTenths?: boolean;
};

export type AmountParts = { value: number | null; ending: '' | '.' | '.0' };

const typedPoints = [',', '٫'];

export function formatAmount(value: number | null) {
  return value === null ? '' : new Intl.NumberFormat('en-US').format(value);
}

function keepSigns(text: string, hasTenths: boolean) {
  return text.replaceAll(hasTenths ? /[^\d.]/g : /\D/g, '');
}

function readTypedPoint(edit: AmountEdit): AmountEdit {
  const { caret, hasTenths, next, previous } = edit;
  const isPoint =
    hasTenths === true &&
    next.length === previous.length + 1 &&
    typedPoints.includes(next.charAt(caret - 1));
  return isPoint ? { ...edit, next: `${next.slice(0, caret - 1)}.${next.slice(caret)}` } : edit;
}

function removeSignBesideComma({ next, caret, isForwardDelete, hasTenths = false }: AmountEdit) {
  const signs = keepSigns(next, hasTenths);
  const before = keepSigns(next.slice(0, caret), hasTenths).length;
  const removed = isForwardDelete ? before : before - 1;
  return {
    signs: signs.slice(0, Math.max(0, removed)) + signs.slice(removed + 1),
    signsBeforeCaret: Math.max(0, removed),
  };
}

function shorten(signs: string) {
  const [whole = '', ...rest] = signs.split('.');
  const kept = whole.slice(0, longestAmount);
  return rest.length === 0 ? kept : `${kept}.${rest.join('').slice(0, 1)}`;
}

function readParts(signs: string): AmountParts {
  if (signs === '') {
    return { value: null, ending: '' };
  }
  const [whole = '', tenth] = signs.split('.');
  const value = Number(`${whole === '' ? '0' : whole}.${tenth ?? ''}`);
  if (tenth === undefined || Number(tenth) > 0) {
    return { value, ending: '' };
  }
  return { value, ending: tenth === '' ? '.' : '.0' };
}

export function editAmount(given: AmountEdit) {
  const edit = readTypedPoint(given);
  const { previous, next, caret, hasTenths = false } = edit;
  const signs = keepSigns(next, hasTenths);
  const lostOnlyComma =
    next.length === previous.length - 1 && signs === keepSigns(previous, hasTenths);
  const changed = lostOnlyComma
    ? removeSignBesideComma(edit)
    : { signs, signsBeforeCaret: keepSigns(next.slice(0, caret), hasTenths).length };
  const kept = shorten(changed.signs);
  return {
    ...readParts(kept),
    signsAfterCaret: Math.max(0, kept.length - changed.signsBeforeCaret),
  };
}

export function findCaret(text: string, signsAfterCaret: number) {
  let caret = text.length;
  let passed = 0;
  while (passed < signsAfterCaret && caret > 0) {
    caret -= 1;
    if (text.charAt(caret) !== ',') {
      passed += 1;
    }
  }
  return caret;
}
