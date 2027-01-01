import type { ToolQuestion } from './people-plan.ts';

export type ToolCompanyQuery = Omit<ToolQuestion, 'tools'> & { slugs: readonly string[] };
export type ToolCompanyPage = { domains: string[]; total: number; isLast: boolean };

export const toolCompanyCostMicros = 27_000;
const largestStep = 10;

export function readToolPageSize(companyLimit: number) {
  for (let size = largestStep; size > 1; size -= 1) {
    if (companyLimit % size === 0) {
      return size;
    }
  }
  return 1;
}

export function readToolPagePrice(limit: number) {
  return limit * toolCompanyCostMicros;
}
