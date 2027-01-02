import type { AudienceLead } from '@swift-wing/database';
import type { LeadField } from '@swift-wing/shared';
import { readPhoneDetails } from '@swift-wing/shared/phone';

type Texts = Partial<Record<LeadField, string>>;
type Facts = Partial<Omit<AudienceLead, 'lead' | 'phone'>>;

export function lead(texts: Texts, facts: Facts = {}): AudienceLead {
  const values: AudienceLead['lead'] = {
    ...{ name: null, company: null, company_domain: null, job_title: null, industry: null },
    ...{ company_size: null, work_email: null, phone: null, linkedin_url: null, country: null },
    ...{ agreed_to_ads_on: null, ads_agreement: null },
    ...texts,
  };
  const { country, phone } = values;
  const home = country === 'United States' ? 'US' : country === 'Germany' ? 'DE' : null;
  return {
    ...{ rowId: 'row', lead: values, origins: {}, agreement: null },
    ...{ other: [], isPersonLost: false },
    ...{ isOptedOut: false, isNameBlocked: false, isPhoneBlocked: false },
    phone: phone === null ? null : readPhoneDetails(phone, home),
    ...facts,
  };
}
