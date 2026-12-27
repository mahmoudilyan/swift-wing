import { formatCredits, leadFieldLabels, lookupOutputFields } from '@swift-wing/shared';
import type { EnrichmentOptions, LeadField, LookupOutput } from '@swift-wing/shared';
import type { OptionListOption } from '@swift-wing/ui';

type Option = EnrichmentOptions['options'][number];
type OptionColumn = EnrichmentOptions['columns'][number];

export function describeOption({
  inputs,
  isTaken,
  maximumMicros,
  output,
}: Option): OptionListOption {
  const shared = { value: output, name: leadFieldLabels[lookupOutputFields[output]] };
  if (isTaken) {
    return { ...shared, note: 'Already in this list', disabled: true };
  }
  return {
    ...shared,
    note: inputs.includes('name') ? 'Needs a name and a company' : 'Needs a company',
    end: maximumMicros === 0 ? 'Free' : `Up to ${formatCredits(maximumMicros, 'most')}`,
  };
}

export function findFilledColumn({ columns }: EnrichmentOptions, output: LookupOutput) {
  const field = lookupOutputFields[output];
  return columns.find((column) => column.field === field);
}

const usualFields: Record<Option['inputs'][number], readonly LeadField[]> = {
  name: ['name'],
  company: ['company_domain', 'company'],
};

export function guessInput(
  columns: readonly OptionColumn[],
  input: Option['inputs'][number],
): string | null {
  const found = usualFields[input]
    .map((field) => columns.find((column) => column.field === field))
    .find((column) => column !== undefined);
  return found?.id ?? null;
}
