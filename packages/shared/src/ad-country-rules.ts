import type { AdPlatform } from './workflow-context.ts';

export const adLevels = ['opt_out', 'agreement', 'closed'] as const;
export type AdLevel = (typeof adLevels)[number];

export type AdCountryRule = {
  name: string;
  countries: readonly string[];
  level: AdLevel;
  isOff: boolean;
  platforms: readonly AdPlatform[] | null;
  why: string;
  certainty: 'Our reading' | 'Our careful choice' | 'Not settled' | 'Not checked';
  sources: readonly { label: string; url: string }[];
  checkedOn: string | null;
};

const openToAll = { isOff: false, platforms: null };

export const otherCountriesRule: AdCountryRule = {
  ...openToAll,
  name: 'Switzerland, every other country, and not known',
  countries: ['CH'],
  level: 'agreement',
  why: 'We have not read the law.',
  certainty: 'Not checked',
  sources: [],
  checkedOn: null,
};

export const adCountryRules: readonly AdCountryRule[] = [
  {
    ...openToAll,
    name: 'United States',
    countries: ['US'],
    level: 'opt_out',
    why: 'We found no federal law that asks for consent before ads are shown to the people on a list. Outside California, people addressed in their job are mostly left out of the state privacy laws. We follow every opt-out anyway. California asks more of larger companies.',
    certainty: 'Our reading',
    sources: [
      {
        label: 'FTC: hashing does not make data anonymous',
        url: 'https://www.ftc.gov/policy/advocacy-research/tech-at-ftc/2024/07/no-hashing-still-doesnt-make-your-data-anonymous',
      },
      {
        label: 'California: privacy regulations, sections 7050, 7053 and 7150',
        url: 'https://cppa.ca.gov/regulations/pdf/ccpa_regs_coic.pdf',
      },
    ],
    checkedOn: '2027-01-01',
  },
  {
    name: 'Saudi Arabia',
    countries: ['SA'],
    level: 'agreement',
    isOff: true,
    platforms: ['meta'],
    why: 'The data law allows marketing with details taken from the person directly and with their consent (Articles 25 and 26). Sending details abroad needs its own ground (Article 29), and consent is not one of those listed. It is not settled that the standard contract covers a daily upload. Once it is on, we send to Meta only, and only after a Saudi lawyer confirmed it.',
    certainty: 'Not settled',
    sources: [
      {
        label: 'Data law and its regulation in one document, from a legal society',
        url: 'https://qadha.org.sa/files/shares/نظام%20حماية%20البيانات%20الشخصية%20ولوائحه%20التنفيذية.pdf',
      },
      {
        label: 'Umm Al-Qura: regulation of the data law, Articles 11, 28 and 29',
        url: 'https://www.uqn.gov.sa/details?p=23595',
      },
      {
        label: 'Rules for sending data abroad, August 2024, Articles 2, 4 and 7, a copy',
        url: 'https://www.wadiraksa.com/docs/transfer-regulation.pdf',
      },
      {
        label: 'IAPP: cases about marketing without consent',
        url: 'https://iapp.org/news/a/saudi-arabia-s-data-protection-authority-steps-up-enforcement',
      },
      {
        label: 'Umm Al-Qura: consumer law of November 2026',
        url: 'https://www.uqn.gov.sa/decisions-and-regulations/4002491',
      },
      {
        label: 'Clyde & Co: draft changes of the data law',
        url: 'https://www.clydeco.com/en/insights/2026/10/sdaia-publishes-draft-amendments-to-the-pdpl',
      },
    ],
    checkedOn: '2027-01-01',
  },
  {
    ...openToAll,
    name: 'European Union, Iceland, Liechtenstein and Norway',
    countries:
      'EU AT BE BG CY CZ DE DK EE ES FI FR GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK IS LI NO'.split(
        ' ',
      ),
    level: 'agreement',
    why: 'Consent is the safe ground. European guidance leaves a narrow way for existing customers, which we do not use. France fined a company for uploading contact details to a social network for ads without valid consent.',
    certainty: 'Our careful choice',
    sources: [
      {
        label: 'EDPB: guidelines 8/2020 on targeting people on social media',
        url: 'https://www.edpb.europa.eu/system/files/2021-04/edpb_guidelines_082020_on_the_targeting_of_social_media_users_en.pdf',
      },
      {
        label: 'CNIL: the French fine',
        url: 'https://www.cnil.fr/fr/transmission-de-donnees-un-reseau-social-des-fins-publicitaires-sanction',
      },
    ],
    checkedOn: '2026-12-30',
  },
  {
    ...openToAll,
    name: 'Qatar, Oman and Morocco',
    countries: ['QA', 'OM', 'MA'],
    level: 'agreement',
    why: 'All three ask for consent before marketing. Whether matched ads count is not decided.',
    certainty: 'Our careful choice',
    sources: [
      {
        label: 'Qatar: guideline on electronic marketing',
        url: 'https://ncsa.gov.qa/shared/document_library/94787172324409/33000/8860/1.0~41288b9d-9fd0-474b-9e8c-7eca3eedf743?mimetype=application/pdf&filename=Electronic%20Communications%20for%20Direct%20Marketing%20-%20Guideline%20for%20Regulated%20Entities%20(4).pdf',
      },
      {
        label: 'Oman: Royal Decree 68/2026, a copy of the gazette',
        url: 'https://qanoon.om/p/2026/rd2026068/',
      },
      {
        label: 'Morocco: Law 09-08, in French',
        url: 'https://www.cndp.ma/wp-content/uploads/2023/11/Loi-09-08-Fr.pdf',
      },
    ],
    checkedOn: '2027-01-01',
  },
  {
    ...openToAll,
    name: 'United Kingdom, United Arab Emirates and Jordan',
    countries: ['GB', 'AE', 'JO'],
    level: 'agreement',
    why: 'The law has exceptions, which we do not use until a lawyer confirms them.',
    certainty: 'Our careful choice',
    sources: [
      {
        label: 'United Kingdom: Data (Use and Access) Act 2025, section 70',
        url: 'https://www.legislation.gov.uk/ukpga/2025/18/section/70',
      },
      {
        label: 'United Arab Emirates: Law 45 of 2021, not the official text',
        url: 'https://legaladviceme.com/legislation/166/uae-federal-decree-law-45-2021-protection-personal-data',
      },
      {
        label: 'Jordan: Law 24 of 2023, a copy of the gazette',
        url: 'https://vdpo.org/laws/jordan/personal-data-protection-law-24-2023-official-arabic-gazette.pdf',
      },
    ],
    checkedOn: '2026-12-30',
  },
  {
    ...openToAll,
    name: 'Bahrain and Kuwait',
    countries: ['BH', 'KW'],
    level: 'agreement',
    why: 'Bahrain allows other grounds, but its authority is reported to ask for consent. In Kuwait an older law forbids some uses without consent, and its reach is unclear.',
    certainty: 'Not settled',
    sources: [
      {
        label: 'Bahrain: Law 30 of 2018 on personal data',
        url: 'https://www.bahrain.bh/wps/wcm/connect/9956c467-1dd4-4bc6-a117-f88ca8f6f473/LAW+NO.+(30)+OF+2018+WITH+RESPECT+TO+PERSONAL+DATA+PROTECTION+LAW.pdf?MOD=AJPERES&CVID=o8-89-X',
      },
      {
        label: 'News of Bahrain: businesses warned over unwanted marketing messages',
        url: 'https://www.newsofbahrain.com/en/article/businesses-warned-over-unwanted-marketing-messages',
      },
      {
        label: 'Kuwait: Law 20 of 2014 on electronic transactions, a translation',
        url: 'https://kdipa.gov.kw/wp-content/uploads/2022/08/%D9%82%D8%A7%D9%86%D9%88%D9%86-%D8%A7%D9%84%D9%85%D8%B9%D8%A7%D9%85%D9%84%D8%A7%D8%AA-%D8%A7%D9%84%D8%A7%D9%84%D9%83%D8%AA%D8%B1%D9%88%D9%86%D9%8A%D8%A9-20-%D9%84%D8%B3%D9%86%D8%A9-2014-%D9%85%D8%AA%D8%B1%D8%AC%D9%85-%D8%A8%D8%A7%D9%84%D9%84%D8%BA%D8%A9-%D8%A7%D9%84%D8%A7%D9%86%D8%AC%D9%84%D9%8A%D8%B2%D9%8A%D8%A9.pdf',
      },
    ],
    checkedOn: '2027-01-01',
  },
  otherCountriesRule,
  {
    ...openToAll,
    name: 'Egypt',
    countries: ['EG'],
    level: 'closed',
    why: 'Besides consent, the law asks for a licence for direct marketing, and one for sending data abroad. The law also follows Egyptian citizens who live abroad.',
    certainty: 'Our careful choice',
    sources: [
      {
        label: 'Decree 816/2025, a private copy',
        url: 'https://ahmedazimelgamel.blogspot.com/2026/02/816-2025.html',
      },
    ],
    checkedOn: '2026-12-30',
  },
];

export function cleanCountryCode(country: string | null) {
  const code = country?.trim().toUpperCase() ?? '';
  return code === '' ? null : code;
}

export function findAdCountryRule(
  country: string | null,
  rules: readonly AdCountryRule[] = adCountryRules,
): AdCountryRule {
  const code = cleanCountryCode(country);
  return (
    rules.find(({ countries }) => code !== null && countries.includes(code)) ?? otherCountriesRule
  );
}
