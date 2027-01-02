import { findAdCountryRule, listCountryNames } from '@swift-wing/shared';

function describeEffect(countries: readonly string[], effect: string) {
  return countries.length === 0
    ? undefined
    : `Your company works in ${listCountryNames(countries)}, so ${effect}.`;
}

export function describeStop(countries: readonly string[]) {
  const stopping = countries.filter((country) => {
    const { isOff, level } = findAdCountryRule(country);
    return isOff || level === 'closed';
  });
  return describeEffect(stopping, 'nobody can be sent to ad platforms');
}

export function describeCountries(countries: readonly string[]) {
  const asking = countries.filter((country) => findAdCountryRule(country).level === 'agreement');
  return (
    describeStop(countries) ??
    describeEffect(asking, 'only people with a date when they agreed to ads can be sent')
  );
}
