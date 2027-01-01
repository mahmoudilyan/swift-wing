import {
  columnFieldLabels,
  findColumnOfOutput,
  findOutputField,
  formatCredits,
  isStoreField,
} from '@swift-wing/shared';
import type {
  ColumnOutput,
  EnrichmentOptions,
  InputChoice,
  LeadField,
  LookupOutput,
} from '@swift-wing/shared';
import type { ColumnChoice, ColumnGroup } from '@swift-wing/ui';

export type ColumnOption = EnrichmentOptions['options'][number];
type OptionColumn = EnrichmentOptions['columns'][number];

const groups = [
  { value: 'people', name: 'People', outputs: ['work_email', 'phone_number', 'job_title'] },
  {
    value: 'store',
    name: 'Store',
    outputs: ['commercial_registration', 'tools', 'whatsapp', 'company_domain'],
  },
  { value: 'social', name: 'Social and Ads', outputs: ['instagram', 'tiktok', 'snapchat'] },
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

const aboutLookups: Record<LookupOutput, string> = {
  work_email: 'The address of the person at the company',
  phone_number: 'The number of the person',
  job_title: 'What the person does at the company',
  company_domain: 'The website of the company',
};

export function nameOutput(output: ColumnOutput) {
  return columnFieldLabels[findOutputField(output)];
}

export function describeOutput(output: ColumnOutput) {
  return isStoreField(output) ? 'Read from the website of each lead' : aboutLookups[output];
}

export function describePrice(maximumMicros: number) {
  return maximumMicros === 0 ? 'Free' : `Up to ${formatCredits(maximumMicros, 'most')}`;
}

function describeNeed(inputs: readonly InputChoice[]) {
  if (inputs.includes('domain')) {
    return 'Needs a website';
  }
  return inputs.includes('name') ? 'Needs a name and a company' : 'Needs a company';
}

export function describeOption(options: EnrichmentOptions, option: ColumnOption): ColumnChoice {
  const { inputs, isTaken, maximumMicros, output } = option;
  const shared = { value: output, name: nameOutput(output) };
  if (isTaken) {
    return { ...shared, note: 'Already in this list', price: null };
  }
  const missing = inputs.find((input) => listInputColumns(options, output, input).length === 0);
  return missing === undefined
    ? { ...shared, note: describeNeed(inputs), price: describePrice(maximumMicros) }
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
