import type { TechnologySlug } from './technology-catalog.ts';

export const websiteStates = ['live', 'gone', 'blocked'] as const;
export type WebsiteState = (typeof websiteStates)[number];

export type SiteCheck = {
  state: WebsiteState;
  technologies: readonly TechnologySlug[];
  missingTechnologies?: readonly TechnologySlug[];
  countryHint: string | null;
  emails: readonly string[];
  phones: readonly string[];
  whatsapp: string | null;
  instagram: string | null;
  checkedAt: Date;
};

export type CheckSite = (domain: string) => Promise<SiteCheck>;
