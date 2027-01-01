import {
  columnFieldLabels,
  findColumnOfOutput,
  findOutputField,
  formatCreditCount,
  formatCredits,
  isStoreField,
} from '@swift-wing/shared';
import type {
  ColumnOutput,
  EnrichmentOptions,
  InputChoice,
  LeadField,
  StoreField,
} from '@swift-wing/shared';
import type { ColumnChoice, ColumnGroup } from '@swift-wing/ui';

export type ColumnOption = EnrichmentOptions['options'][number];
type OptionColumn = EnrichmentOptions['columns'][number];

const groups = [
  { value: 'people', name: 'People', outputs: ['work_email', 'phone_number', 'job_title'] },
  {
    value: 'store',
    name: 'Store',
    outputs: [
      'industry',
      'company_size',
      'commercial_registration',
      'tools',
      'product_count',
      'whatsapp',
      'company_domain',
      'google_rating',
    ],
  },
  {
    value: 'social',
    name: 'Social and Ads',
    outputs: [
      'instagram',
      'tiktok',
      'snapchat',
      'instagram_followers',
      'tiktok_followers',
      'meta_ads',
    ],
  },
] as const satisfies readonly {
  value: string;
  name: string;
  outputs: readonly ColumnOutput[];
}[];

export const groupTabs = [
  { value: 'all', label: 'All' },
  ...groups.map(({ name, value }) => ({ value, label: name })),
];

const usualFields: Record<InputChoice, readonly LeadField[]> = {
  name: ['name'],
  company: ['company', 'company_domain'],
  domain: ['company_domain'],
};

const missingInputs: Record<InputChoice, string> = {
  name: 'The list has no names',
  company: 'The list has no companies',
  domain: 'The list has no websites',
};

const aboutLookups: Record<Exclude<ColumnOutput, StoreField>, string> = {
  work_email: 'The address of the person at the company',
  phone_number: 'The number of the person',
  job_title: 'What the person does at the company',
  company_domain: 'The website of the company',
  industry: 'What the company does',
  company_size: 'How many people a source knows at the company',
  instagram_followers: 'Of the Instagram page on the website',
  tiktok_followers: 'Of the TikTok page on the website',
  google_rating: 'Of the place on Google Maps that names the website',
  meta_ads: 'Yes when a running ad leads to the website',
};

const panelNames: Partial<Record<ColumnOutput, string>> = {
  google_rating: 'Google rating and reviews',
  meta_ads: 'Runs Meta ads now',
};

export function nameOutput(output: ColumnOutput) {
  return panelNames[output] ?? columnFieldLabels[findOutputField(output)];
}

const aboutStores: Partial<Record<StoreField, string>> = {
  product_count: 'Products with a price, on WooCommerce websites only',
};

export function describeOutput(output: ColumnOutput) {
  return isStoreField(output)
    ? (aboutStores[output] ?? 'Read from the website of each lead')
    : aboutLookups[output];
}

export function describePrice(maximumMicros: number) {
  return maximumMicros === 0 ? 'Free' : `Up to ${formatCredits(maximumMicros, 'most')}`;
}

export function describeWithoutAnswer(micros: number) {
  return micros === 0
    ? null
    : `These sources charge without an answer too: up to ${formatCredits(micros, 'most')} for one lead.`;
}

function describeOptionPrice({ maximumMicros, output }: ColumnOption) {
  return output === 'company_size' && maximumMicros > 0
    ? `${formatCreditCount(maximumMicros, 'most')}, or free with Industry`
    : describePrice(maximumMicros);
}

function describeNeed(inputs: readonly InputChoice[]) {
  if (inputs.includes('domain')) {
    return 'Needs a website';
  }
  return inputs.includes('name') ? 'Needs a name and a company' : 'Needs a company';
}

export function describeOption(options: EnrichmentOptions, option: ColumnOption): ColumnChoice {
  const { inputs, isTaken, output } = option;
  const shared = { value: output, name: nameOutput(output) };
  if (isTaken) {
    return { ...shared, note: 'Already in this list', price: null };
  }
  const missing = inputs.find((input) => listInputColumns(options, output, input).length === 0);
  return missing === undefined
    ? { ...shared, note: describeNeed(inputs), price: describeOptionPrice(option) }
    : { ...shared, note: missingInputs[missing], price: null };
}

export function listGroups(
  options: EnrichmentOptions,
  { group, search }: { group: string; search: string },
): ColumnGroup[] {
  const wanted = search.trim().toLowerCase();
  const isSearching = wanted !== '';
  return groups
    .filter(({ value }) => isSearching || group === 'all' || group === value)
    .map(({ name, outputs }) => ({
      name,
      isNameHidden: !isSearching && group !== 'all',
      choices: outputs
        .flatMap((output) => options.options.filter((option) => option.output === output))
        .map((option) => describeOption(options, option))
        .filter((choice) => choice.name.toLowerCase().includes(wanted)),
    }))
    .filter(({ choices }) => choices.length > 0);
}

export function findFilledColumn({ columns }: EnrichmentOptions, output: ColumnOutput) {
  return findColumnOfOutput(columns, output);
}

export function listInputColumns(
  options: EnrichmentOptions,
  output: ColumnOutput,
  input: InputChoice,
) {
  const filled = findFilledColumn(options, output);
  const usual: readonly (string | null)[] = [null, ...usualFields[input]];
  return options.columns.filter(({ field, id }) => id !== filled?.id && usual.includes(field));
}

export function describeNameSource(columns: readonly Pick<OptionColumn, 'field'>[]) {
  return columns.some(({ field }) => field === 'name')
    ? undefined
    : 'No column here is known to hold names. This needs the name of a person, not of a company.';
}

export function guessInput(columns: readonly OptionColumn[], input: InputChoice): string | null {
  const found = usualFields[input]
    .map((field) => columns.find((column) => column.field === field))
    .find((column) => column !== undefined);
  return found?.id ?? null;
}
