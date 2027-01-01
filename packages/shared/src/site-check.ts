import type { TechnologySlug } from './technology-catalog.ts';
import type { ToolSlug } from './tool-catalog.ts';

export const websiteStates = ['live', 'gone', 'blocked'] as const;
export type WebsiteState = (typeof websiteStates)[number];

export type SiteCheck = {
  state: WebsiteState;
  technologies: readonly TechnologySlug[];
  missingTechnologies?: readonly TechnologySlug[];
  tools?: readonly ToolSlug[];
  countryHint: string | null;
  emails: readonly string[];
  phones: readonly string[];
  whatsapp: string | null;
  instagram: string | null;
  tiktok: string | null;
  snapchat: string | null;
  commercialRegistration: string | null;
  productCount: number | null;
  checkedAt: Date;
  isCut?: boolean;
  network?: string;
};

export type SiteWait = {
  state: 'waiting';
  network: string;
  waitMs: number;
  isPaused: boolean;
  wasRefused: boolean;
  hasAnsweredOthers: boolean;
};

export type SiteAnswer = SiteCheck | SiteWait;
export type CheckSite = (domain: string) => Promise<SiteAnswer>;

export type PaceTurn = { isMine: true } | { isMine: false; waitMs: number; isPaused: boolean };
export type SitePace = {
  claim: (network: string) => Promise<PaceTurn>;
  noteAnswer: (network: string) => Promise<void>;
  notePause: (
    network: string,
    retryAfterMs: number | null,
  ) => Promise<{ waitMs: number; hasAnsweredOthers: boolean }>;
  noteRefusal: (network: string) => Promise<{ isWholeNetwork: boolean }>;
};
