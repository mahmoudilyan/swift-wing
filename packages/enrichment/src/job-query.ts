import type { JobRule } from '@swift-wing/shared';

export type JobQuestion = 'title' | 'text';
export type JobPostQuery = {
  companyDomains: readonly string[];
  words: readonly string[];
  question: JobQuestion;
  from: Date;
  to: Date;
  limit: number;
  cursor: string | null;
};
export type JobPost = {
  id: string;
  title: string;
  text: string;
  link: string;
  place: string;
  publishedOn: string;
  savedAt: Date;
  companyDomain: string;
};
export type JobPostPage = { posts: JobPost[]; cursor: string | null; paidPosts: number };

export const jobPageSize = 100;
export const mostJobCompanies = 100;
export const webPagePriceMicros = 2000;
const postPriceMicros = 1750;

export function readJobPagePrice(limit: number) {
  return limit * postPriceMicros;
}

export function describeJobQuestions(lookIn: JobRule['lookIn']): readonly JobQuestion[] {
  return lookIn === 'title' ? ['title'] : ['title', 'text'];
}
