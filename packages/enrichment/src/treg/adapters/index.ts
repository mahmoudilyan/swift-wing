import type { LookupEndpointId } from '../../provider-catalog.ts';
import { aiarkPeoplePhoneFind } from './aiark-people-phone-find.ts';
import { blitzapiPeoplePhoneFind } from './blitzapi-people-phone-find.ts';
import { crawl4aiPeopleEmailFind } from './crawl4ai-people-email-find.ts';
import { crawl4aiPeopleEnrich } from './crawl4ai-people-enrich.ts';
import { dropleadsPeopleEnrich } from './dropleads-people-enrich.ts';
import { getleadsioCompaniesEnrich } from './getleadsio-companies-enrich.ts';
import { hunterDomainFinder } from './hunter-domain-finder.ts';
import type { LookupAdapter } from './lookup-adapter.ts';
import { quickenrichPeopleEmailFind } from './quickenrich-people-email-find.ts';
import { quickenrichPeoplePhoneFind } from './quickenrich-people-phone-find.ts';
import { tombaPeopleEmailFind } from './tomba-people-email-find.ts';
import { trykittPeopleEmailFind } from './trykitt-people-email-find.ts';

export const lookupAdapters: Readonly<Record<LookupEndpointId, LookupAdapter>> = {
  'crawl4ai.people.email.find': crawl4aiPeopleEmailFind,
  'trykitt.people.email.find': trykittPeopleEmailFind,
  'quickenrich.people.email.find': quickenrichPeopleEmailFind,
  'tomba.people.email.find': tombaPeopleEmailFind,
  'blitzapi.people.phone.find': blitzapiPeoplePhoneFind,
  'quickenrich.people.phone.find': quickenrichPeoplePhoneFind,
  'aiark.people.phone.find': aiarkPeoplePhoneFind,
  'hunter.domain-finder': hunterDomainFinder,
  'getleadsio.companies.enrich': getleadsioCompaniesEnrich,
  'crawl4ai.people.enrich': crawl4aiPeopleEnrich,
  'dropleads.people.enrich': dropleadsPeopleEnrich,
};
