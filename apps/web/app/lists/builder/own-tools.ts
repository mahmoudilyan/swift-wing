import { listRules, maximumSearchedTechnologies } from '@swift-wing/shared';
import type { RuleGroup, TechnologySlug } from '@swift-wing/shared';
import { filterChoices, findExactChoice, technologyChoices } from '../companies/chip-choices.ts';
import { isOnlyStores, nameAnyTechnology } from '../companies/company-form.ts';

export type OwnTools = { slugs: readonly TechnologySlug[]; label: string };

const fewestLetters = 2;
const mostSuggested = 3;

function nameCompanies(slugs: readonly TechnologySlug[]) {
  const tools = nameAnyTechnology(slugs);
  return isOnlyStores(slugs) ? `Stores on ${tools}` : `Companies using ${tools}`;
}

export function suggestOwnTools(typed: string): OwnTools[] {
  return typed.trim().length < fewestLetters
    ? []
    : filterChoices(technologyChoices, typed)
        .slice(0, mostSuggested)
        .map(({ value }) => ({ slugs: [value], label: nameCompanies([value]) }));
}

export function findOwnTools(rules: RuleGroup): OwnTools | null {
  const named = listRules(rules)
    .filter(({ rule }) => rule.field === 'company_uses' && rule.operator === 'any_of')
    .flatMap(({ rule }) => rule.values)
    .flatMap((name) => findExactChoice(technologyChoices, name)?.value ?? []);
  const slugs = [...new Set(named)].slice(0, maximumSearchedTechnologies);
  return slugs.length === 0 ? null : { slugs, label: nameCompanies(slugs) };
}
