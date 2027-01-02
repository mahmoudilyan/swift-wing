import { namePlatforms } from '@swift-wing/shared';
import type { AdCountryRule, AdLevel } from '@swift-wing/shared';
import { describeFullDay } from '../describe-time.ts';

const levelWords: Record<AdLevel, string> = {
  opt_out: 'Everybody who did not say no, but only with details you have yourself',
  agreement:
    'Only people with a date when they agreed to ads, and only with details they gave themselves',
  closed: 'Nobody',
};

function describeWho({ isOff, level, platforms }: AdCountryRule) {
  if (isOff) {
    return 'Nobody, it is off for now';
  }
  const place = platforms === null ? '' : `, at ${namePlatforms(platforms)} only`;
  return `${levelWords[level]}${place}`;
}

export function describeRule(rule: AdCountryRule) {
  const { certainty, checkedOn, name, sources, why } = rule;
  return {
    name,
    who: describeWho(rule),
    why,
    certainty,
    checkedOn: checkedOn === null ? 'Not checked yet' : describeFullDay(new Date(checkedOn), 'UTC'),
    sources,
  };
}
