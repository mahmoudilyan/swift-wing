import { searchCountries, searchIndustries } from '@swift-wing/enrichment';
import { maximumRuleValues, readCountry } from '@swift-wing/shared';
import type { ListBuilder, RuleField } from '@swift-wing/shared';
import type { PeopleSource } from './edit-rules.ts';

export type RuleChoice = { value: string; label: string };
export type RuleFacts = Pick<ListBuilder, 'industries' | 'lists'>;
export type RuleChoices = { choices: readonly RuleChoice[]; allowsOthers: boolean };

const countryChoices = searchCountries.map(({ name }) => ({ value: name, label: name }));
const emailChoices = [
  { value: 'verified', label: 'Verified' },
  { value: 'not_verified', label: 'Not verified' },
];

export function listChoices(
  source: PeopleSource,
  field: RuleField,
  { industries, lists }: RuleFacts,
): RuleChoices {
  switch (field) {
    case 'country':
      return { choices: countryChoices, allowsOthers: false };
    case 'work_email':
      return { choices: emailChoices, allowsOthers: false };
    case 'list':
      return {
        choices: lists.map(({ id, name }) => ({ value: id, label: name })),
        allowsOthers: false,
      };
    case 'industry':
      return source === 'people'
        ? { choices: searchIndustries, allowsOthers: false }
        : { choices: industries.map((name) => ({ value: name, label: name })), allowsOthers: true };
    default:
      return { choices: [], allowsOthers: true };
  }
}

export function labelValue(field: RuleField, value: string, { choices }: RuleChoices) {
  const known = choices.find((choice) => choice.value === value)?.label;
  return known ?? (field === 'list' ? 'Deleted list' : value);
}

export function splitValues(text: string) {
  return text.split(/[,\n\r]+/).flatMap((part) => {
    const value = part.trim();
    return value === '' ? [] : [value];
  });
}

export function findChoice(typed: string, { choices }: RuleChoices) {
  const text = typed.trim().toLowerCase();
  const country = readCountry(typed).toLowerCase();
  return (
    choices.find(({ label, value }) =>
      [label, value].some((name) => name.toLowerCase() === text),
    ) ?? choices.find(({ label }) => label.toLowerCase() === country)
  );
}

export function addValues(
  values: readonly string[],
  typed: readonly string[],
  choices: RuleChoices,
) {
  const added = [...values];
  const unknown: string[] = [];
  for (const text of typed) {
    const value =
      findChoice(text, choices)?.value ?? (choices.allowsOthers ? text.trim().slice(0, 100) : null);
    if (value === null) {
      unknown.push(text);
    } else if (!added.some((earlier) => earlier.toLowerCase() === value.toLowerCase())) {
      added.push(value);
    }
  }
  return { values: added.slice(0, maximumRuleValues), unknown };
}
