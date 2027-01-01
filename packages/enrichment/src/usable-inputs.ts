import {
  findCountryCode,
  foldText,
  isBlank,
  readDomain,
  readLinkedinSlug,
} from '@swift-wing/shared';

export const enrichmentInputs = [
  'name',
  'company',
  'domain',
  'linkedin_url',
  'country',
  'instagram',
  'tiktok',
] as const;
export type EnrichmentInput = (typeof enrichmentInputs)[number];
export type EnrichmentInputs = Partial<Record<EnrichmentInput, string>>;

type PersonName = { full: string; first: string; last: string };
export type UsableInputs = {
  name: PersonName | undefined;
  company: string | undefined;
  domain: string | undefined;
  linkedin_url: string | undefined;
  country: string | undefined;
  instagram: string | undefined;
  tiktok: string | undefined;
};

const titles = new Set(['dr', 'prof', 'mr', 'mrs', 'ms']);

function readPersonName(value: string): PersonName | undefined {
  const words = (value.split(',')[0] ?? '')
    .split(/\s+/)
    .filter((word) => word !== '' && !titles.has(word.toLowerCase().replace(/\.$/, '')));
  const [first] = words;
  const last = words.at(-1);
  return words.length < 2 || first === undefined || last === undefined
    ? undefined
    : { full: words.join(' '), first, last };
}

const profileHosts = { instagram: 'instagram.com', tiktok: 'tiktok.com' } as const;

function readProfileName(inputs: EnrichmentInputs, network: keyof typeof profileHosts) {
  const text = inputs[network]?.trim() ?? '';
  const host = readDomain(text);
  const isLink = text.includes('/') || host === profileHosts[network];
  const isOwnLink = host?.split('.').slice(-2).join('.') === profileHosts[network];
  if (isLink && !isOwnLink) {
    return undefined;
  }
  const name = isLink ? text.replace(/^(?:https?:\/\/)?[^/]*\/?/i, '') : text;
  return /^@?([\w.]{1,30})(?:[/?#]|$)/.exec(name)?.[1]?.toLowerCase();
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
    country: findCountryCode(inputs.country ?? ''),
    instagram: readProfileName(inputs, 'instagram'),
    tiktok: readProfileName(inputs, 'tiktok'),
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
