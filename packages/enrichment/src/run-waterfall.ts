export type WaterfallResult<Value> =
  | { status: 'matched'; providerId: string; value: Value; attemptedProviderIds: string[] }
  | { status: 'exhausted'; attemptedProviderIds: string[] };

export async function runWaterfall<Value>(
  providerIds: readonly string[],
  lookup: (providerId: string) => Promise<Value | null>,
): Promise<WaterfallResult<Value>> {
  const attemptedProviderIds: string[] = [];
  for (const providerId of providerIds) {
    attemptedProviderIds.push(providerId);
    const value = await lookup(providerId);
    if (value !== null) {
      return { status: 'matched', providerId, value, attemptedProviderIds };
    }
  }
  return { status: 'exhausted', attemptedProviderIds };
}
