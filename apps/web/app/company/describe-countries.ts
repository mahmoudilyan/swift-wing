import { findAdCountryRule, listClosingCountries, listCountryNames } from '@swift-wing/shared';
import type { AdPlatform } from '@swift-wing/shared';

function describeEffect(countries: readonly string[], effect: string) {
  return countries.length === 0
    ? undefined
    : `Your company works in ${listCountryNames(countries)}, so ${effect}.`;
}

export function describeClosing(closingCountries: readonly string[]) {
  return describeEffect(closingCountries, 'nobody can be sent for now');
}

export function describeCountries(
  countries: readonly string[],
  platforms: readonly AdPlatform[] = [],
) {
  const asking = countries.filter((country) => findAdCountryRule(country).level === 'agreement');
  return (
    describeClosing(listClosingCountries(countries, platforms)) ??
    describeEffect(asking, 'only people with a date when they agreed to ads can be sent')
  );
}
