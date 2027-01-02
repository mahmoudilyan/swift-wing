import { countries } from '@swift-wing/shared';

const usedAnywhere = new Set(
  'ac ag ai am as bz cc cd cf cv cx dj fm ga gd gg gl gq gs hn im io is la lc ly me mg ml ms mu nu nr pm pn pw re sc sh si so st su sx tc tf tk tl tm to tt tv vc vg vu wf ws'.split(
    ' ',
  ),
);
const otherEndings: Readonly<Partial<Record<string, string>>> = {
  uk: 'GB',
  'xn--mgberp4a5d4ar': 'SA',
  'xn--mgbaam7a8h': 'AE',
  'xn--wgbl6a': 'QA',
  'xn--mgb9awbf': 'OM',
  'xn--wgbh1c': 'EG',
  'xn--mgbayh7gpa': 'JO',
  'xn--mgbc0a9azcg': 'MA',
  'xn--mgbcpq6gpa1a': 'BH',
  'xn--qxam': 'GR',
  'xn--90ae': 'BG',
};
const codes = new Set(countries.map(({ code }) => code));

export function readDomainCountry(domain: string) {
  const ending = domain.split('.').at(-1)?.toLowerCase() ?? '';
  const code = otherEndings[ending] ?? ending.toUpperCase();
  return !usedAnywhere.has(ending) && ending !== 'co' && codes.has(code) ? code : null;
}
