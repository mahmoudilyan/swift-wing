import { foldText, isBlank, readDomain, readLinkedinSlug } from '@swift-wing/shared';

export const enrichmentInputs = ['name', 'company', 'domain', 'linkedin_url'] as const;
export type EnrichmentInput = (typeof enrichmentInputs)[number];
export type EnrichmentInputs = Partial<Record<EnrichmentInput, string>>;

export type PersonName = { full: string; first: string; last: string };
export type UsableInputs = {
  name: PersonName | undefined;
  company: string | undefined;
  domain: string | undefined;
  linkedin_url: string | undefined;
};

const titles = new Set(['dr', 'prof', 'mr', 'mrs', 'ms']);

export function readPersonName(value: string): PersonName | undefined {
  const words = (value.split(',')[0] ?? '')
    .split(/\s+/)
    .filter((word) => word !== '' && !titles.has(word.toLowerCase().replace(/\.$/, '')));
  const [first] = words;
  const last = words.at(-1);
  return words.length < 2 || first === undefined || last === undefined
    ? undefined
    : { full: words.join(' '), first, last };
}

export function readUsableInputs(inputs: EnrichmentInputs): UsableInputs {
  const company = inputs.company?.trim() ?? '';
  const slug = readLinkedinSlug(inputs.linkedin_url ?? '');
  return {
    name: readPersonName(inputs.name ?? ''),
    company: isBlank(company) ? undefined : company,
    domain: readDomain(inputs.domain ?? ''),
    linkedin_url:
      slug === undefined ? undefined : `https://www.linkedin.com/in/${encodeURIComponent(slug)}`,
  };
}

function readOuterWords(value: string) {
  const words = foldText(readPersonName(value)?.full ?? '').split(' ');
  return words.length > 1 ? `${words[0] ?? ''} ${words.at(-1) ?? ''}` : undefined;
}

export function isSamePerson(asked: string, returned: string) {
  const askedWords = readOuterWords(asked);
  return askedWords !== undefined && askedWords === readOuterWords(returned);
}
