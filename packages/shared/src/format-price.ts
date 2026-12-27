function readDecimals(currency: string) {
  const { maximumFractionDigits } = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
  }).resolvedOptions();
  return maximumFractionDigits ?? 2;
}

type PriceOptions = { showsCents?: boolean };

export function formatPrice(
  amount: number,
  currency: string,
  { showsCents = false }: PriceOptions = {},
) {
  const decimals = readDecimals(currency);
  const unit = 10 ** decimals;
  const isWhole = !showsCents && amount % unit === 0;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: isWhole ? 0 : decimals,
    maximumFractionDigits: isWhole ? 0 : decimals,
  }).format(amount / unit);
}
