import { listCountryNames } from '@swift-wing/shared';

export function describeStoredCountries(stored: readonly string[]) {
  return `The countries of your company are already saved: ${listCountryNames(stored)}.`;
}
