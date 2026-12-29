import { defineSignal, proxyActivities, setHandler } from '@temporalio/workflow';
import type { CompanySearchActivities, PreviewReference } from './company-search-activities.ts';

const { countCompanies } = proxyActivities<CompanySearchActivities>({
  startToCloseTimeout: '75 seconds',
  scheduleToCloseTimeout: '80 seconds',
  retry: { initialInterval: '1 second', maximumInterval: '10 seconds' },
});

const { failCompanySearch } = proxyActivities<CompanySearchActivities>({
  startToCloseTimeout: '10 seconds',
  retry: { maximumAttempts: 5 },
});

export async function companySearch(queryHash: string, attempt: string): Promise<void> {
  setHandler(defineSignal('look'), () => undefined);
  const reference: PreviewReference = { queryHash, attempt: Number(attempt) };
  try {
    await countCompanies(reference);
  } catch {
    await failCompanySearch(reference);
  }
}
