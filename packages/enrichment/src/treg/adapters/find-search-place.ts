const firstCountryCode = 2000;
const arabicCountries: Readonly<Record<string, number>> = {
  DZ: 12,
  BH: 48,
  KM: 174,
  DJ: 262,
  EG: 818,
  IQ: 368,
  JO: 400,
  KW: 414,
  LB: 422,
  LY: 434,
  MR: 478,
  MA: 504,
  OM: 512,
  PS: 275,
  QA: 634,
  SA: 682,
  SO: 706,
  SD: 729,
  SY: 760,
  TN: 788,
  AE: 784,
  YE: 887,
};
const otherCountries: Readonly<Record<string, number>> = {
  AU: 36,
  AT: 40,
  BE: 56,
  BR: 76,
  CA: 124,
  DK: 208,
  FI: 246,
  FR: 250,
  DE: 276,
  IN: 356,
  ID: 360,
  IE: 372,
  IT: 380,
  JP: 392,
  MY: 458,
  MX: 484,
  NL: 528,
  NZ: 554,
  NG: 566,
  NO: 578,
  PK: 586,
  PH: 608,
  PL: 616,
  PT: 620,
  SG: 702,
  ZA: 710,
  KR: 410,
  ES: 724,
  SE: 752,
  CH: 756,
  TR: 792,
  GB: 826,
  US: 840,
};

export function findSearchPlace(country = '') {
  const arabic = arabicCountries[country];
  const number = arabic ?? otherCountries[country];
  return number === undefined
    ? undefined
    : {
        location_code: firstCountryCode + number,
        language_code: arabic === undefined ? 'en' : 'ar',
      };
}
