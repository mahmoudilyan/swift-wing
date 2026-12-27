import type { PaymentMethod } from '@swift-wing/shared';

const cardNames: Readonly<Record<string, string>> = {
  amex: 'American Express',
  cartes_bancaires: 'Cartes Bancaires',
  diners: 'Diners Club',
  eftpos_au: 'Eftpos',
  jcb: 'JCB',
  unionpay: 'UnionPay',
};

function readName(code: string) {
  const words = code.replaceAll('_', ' ');
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}

function describeCard({ brand, lastFour }: PaymentMethod) {
  if (lastFour === null) {
    return null;
  }
  const name = brand === null || brand === 'unknown' ? null : (cardNames[brand] ?? readName(brand));
  return { name, lastFour };
}

export function describePaymentMethod(method: PaymentMethod) {
  const card = describeCard(method);
  return card === null
    ? readName(method.type)
    : `${card.name ?? 'Card'} ending in ${card.lastFour}`;
}

export function describePaidWith(method: PaymentMethod) {
  const card = describeCard(method);
  if (card === null) {
    return `Paid with ${readName(method.type)}.`;
  }
  const kind = card.name === null ? 'card' : `${card.name} card`;
  return `Paid with the ${kind} ending in ${card.lastFour}.`;
}
