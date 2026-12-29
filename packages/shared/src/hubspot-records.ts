import { findCompanyDomain } from './company-of-email.ts';
import type { LeadFacts } from './evaluate-rules.ts';
import { readEmail } from './lead-values.ts';
import type { AccountState } from './workflow-context.ts';
import type { WorkflowRule, WorkflowStep } from './workflow-definition.ts';

export const hubspotCompaniesScope = 'crm.objects.companies.read';

export const hubspotObstacles = [
  'not_set_up',
  'not_connected',
  'signed_out',
  'needs_sign_in',
] as const;
export type HubspotObstacle = (typeof hubspotObstacles)[number];
export type HubspotAccount = { state: AccountState; readsCompanies: boolean };

export type HubspotKeys = { email: string | null; domain: string | null };

export function findHubspotObstacle({ state, readsCompanies }: HubspotAccount) {
  if (state !== 'connected') {
    return state;
  }
  return readsCompanies ? null : 'needs_sign_in';
}

export function isAboutHubspot({ field }: Pick<WorkflowRule, 'field'>) {
  return field.kind === 'hubspot';
}

export function asksHubspot(step: WorkflowStep) {
  return step.type === 'if_else' && step.rules.some(isAboutHubspot);
}

export function chooseHubspotKeys({ fields }: Pick<LeadFacts, 'fields'>): HubspotKeys {
  const email = readEmail(fields.work_email ?? '');
  return email === undefined
    ? { email: null, domain: findCompanyDomain(fields.company_domain ?? '') }
    : { email, domain: null };
}
