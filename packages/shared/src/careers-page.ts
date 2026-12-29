export type CareersJob = { title: string; link: string };
export type CareersPlace = { domain: string; url: string | null };
export type CareersAnswer =
  | { state: 'read'; url: string; jobs: readonly CareersJob[] }
  | { state: 'no_page' }
  | { state: 'unreadable' }
  | { state: 'waiting'; waitMs: number };
export type ReadCareers = (place: CareersPlace) => Promise<CareersAnswer>;
