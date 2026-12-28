import {
  countries,
  readCountry,
  technologies,
  technologyCategories,
  technologyCategoryLabels,
} from '@swift-wing/shared';
import type { TechnologySlug } from '@swift-wing/shared';

export type ChipChoice<Value extends string> = {
  value: Value;
  label: string;
  group: string | null;
  otherNames: readonly string[];
  codes: readonly string[];
};

const arabicRegions = new Intl.DisplayNames(['ar'], { type: 'region', fallback: 'none' });

const shortNames: Readonly<Partial<Record<string, readonly string[]>>> = {
  AE: ['UAE'],
  SA: ['KSA'],
};

export const technologyChoices: readonly ChipChoice<TechnologySlug>[] =
  technologyCategories.flatMap((category) =>
    technologies
      .filter((technology) => technology.category === category)
      .map(({ arabicName, name, slug }) => ({
        value: slug,
        label: name,
        group: technologyCategoryLabels[category],
        otherNames: arabicName === null ? [] : [arabicName],
        codes: [slug],
      })),
  );

export const countryChoices: readonly ChipChoice<string>[] = countries.map(
  ({ code, alpha3, name }) => {
    const arabicName = arabicRegions.of(code);
    return {
      value: code,
      label: name,
      group: null,
      otherNames: arabicName === undefined ? [] : [arabicName],
      codes: [code, alpha3, ...(shortNames[code] ?? [])],
    };
  },
);

export function simplify(text: string) {
  return text
    .normalize('NFKC')
    .replaceAll(/[\u064b-\u0652\u0640]/g, '')
    .replaceAll(/[أإآ]/g, 'ا')
    .replaceAll('ة', 'ه')
    .replaceAll('ى', 'ي')
    .trim()
    .toLowerCase();
}

function isExactly<Value extends string>(
  { codes, label, otherNames }: ChipChoice<Value>,
  typed: string,
) {
  const wanted = [simplify(typed), simplify(readCountry(typed))];
  return [label, ...otherNames, ...codes].some((name) => wanted.includes(simplify(name)));
}

export function filterChoices<Value extends string>(
  choices: readonly ChipChoice<Value>[],
  typed: string,
) {
  const wanted = simplify(typed);
  return choices.filter(
    (choice) =>
      [choice.label, ...choice.otherNames].some((name) => simplify(name).includes(wanted)) ||
      isExactly(choice, typed),
  );
}

export function findExactChoice<Value extends string>(
  choices: readonly ChipChoice<Value>[],
  typed: string,
) {
  return choices.find((choice) => isExactly(choice, typed));
}

export function groupChoices<Value extends string>(choices: readonly ChipChoice<Value>[]) {
  const groups = new Map<string | null, ChipChoice<Value>[]>();
  for (const choice of choices) {
    groups.set(choice.group, [...(groups.get(choice.group) ?? []), choice]);
  }
  return [...groups];
}
