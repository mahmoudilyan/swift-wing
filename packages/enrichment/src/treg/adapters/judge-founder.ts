import { foldText, isBlank, readLinkedinSlug } from '@swift-wing/shared';
import type { CompanyFacts } from '@swift-wing/shared';
import { cleanText } from '../clean-text.ts';

export type NamedPerson = {
  name: string | null | undefined;
  title: string | null | undefined;
  linkedin: string | null | undefined;
};

const longestName = 200;
const founderWords =
  /(?:^| )(?:co ?founder|founder|founding (?:ceo|partner)|(?:ال)?موسس|(?:ال)?موسسه(?= و| |$))(?= |$)/u;
const ownerWords = /(?:^| )(?:co ?owner|owner|(?:ال)?مالكه?|صاحبه?)(?= |$)/u;
const otherRoles =
  /(?:^| )(?:former(?:ly)?|ex|past|previous|assistant|office|advisor|product owner|process owner|system owner|project owner|task owner|سابقا?|السابقه?|مساعده?|مكتب|مستشاره?)(?= |$)/u;
const headsOfInstitution = /(?:^| )(?:مدير|مديره|رييس|رييسه|موظف|موظفه) (?:ال)?موسسه(?= |$)/u;

function foldTitle(title: string) {
  return foldText(title).replaceAll('ة', 'ه').replaceAll('ؤ', 'و').replaceAll('ئ', 'ي');
}

function readRank(title: string) {
  const words = foldTitle(title);
  if (otherRoles.test(words) || headsOfInstitution.test(words)) {
    return undefined;
  }
  if (founderWords.test(words)) {
    return 0;
  }
  return ownerWords.test(words) ? 1 : undefined;
}

function describeFounder({ linkedin, name, title }: NamedPerson) {
  const text = cleanText(name);
  const slug = readLinkedinSlug(cleanText(linkedin));
  const rank = readRank(title ?? '');
  return isBlank(text) || text.length > longestName || slug === undefined || rank === undefined
    ? []
    : [
        {
          rank,
          facts: {
            founder_name: text,
            founder_linkedin: `https://www.linkedin.com/in/${encodeURIComponent(slug)}`,
          },
        },
      ];
}

export function pickFounder(people: readonly NamedPerson[]): CompanyFacts {
  const [best] = people.flatMap(describeFounder).sort((left, right) => left.rank - right.rank);
  return best?.facts ?? {};
}
