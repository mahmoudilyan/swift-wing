import type { LookupEndpointId } from '../../provider-catalog.ts';
import { aiarkPeoplePhoneFind } from './aiark-people-phone-find.ts';
import { blitzapiPeoplePhoneFind } from './blitzapi-people-phone-find.ts';
import { crawl4aiCompaniesEnrich } from './crawl4ai-companies-enrich.ts';
import { crawl4aiGoogleMaps } from './crawl4ai-google-maps.ts';
import { crawl4aiMetaAds } from './crawl4ai-meta-ads.ts';
import { crawl4aiPeopleEmailFind } from './crawl4ai-people-email-find.ts';
import { crawl4aiPeopleEnrich } from './crawl4ai-people-enrich.ts';
import { crawl4aiInstagramProfile, crawl4aiTiktokProfile } from './crawl4ai-profiles.ts';
import { dataforseoGoogleMaps } from './dataforseo-google-maps.ts';
import { dropleadsPeopleEnrich } from './dropleads-people-enrich.ts';
import { getleadsioCompaniesEnrich } from './getleadsio-companies-enrich.ts';
import {
  aviatoCompaniesFounders,
  crawl4aiPeopleSearch,
  leadoceanPeopleSearch,
  quickenrichPeopleSearch,
} from './founders.ts';
import { hunterDomainFinder } from './hunter-domain-finder.ts';
import { jobspipeTechnologies } from './jobspipe-technologies.ts';
import type { LookupAdapter } from './lookup-adapter.ts';
import { foragerPersonalEmail } from './personal-emails.ts';
import { quickenrichPeopleEmailFind } from './quickenrich-people-email-find.ts';
import { quickenrichPeoplePhoneFind } from './quickenrich-people-phone-find.ts';
import { tombaPeopleEmailFind } from './tomba-people-email-find.ts';
import { trykittPeopleEmailFind } from './trykitt-people-email-find.ts';
import { foragerVisits } from './website-visits.ts';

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
  'crawl4ai.companies.enrich': crawl4aiCompaniesEnrich,
  'crawl4ai.instagram.user.profile': crawl4aiInstagramProfile,
  'crawl4ai.tiktok.user.profile': crawl4aiTiktokProfile,
  'crawl4ai.google.serp.maps': crawl4aiGoogleMaps,
  'dataforseo.serp-google-maps-live-advanced': dataforseoGoogleMaps,
  'crawl4ai.meta-ads.library.search': crawl4aiMetaAds,
  'quickenrich.people.search': quickenrichPeopleSearch,
  'crawl4ai.people.search': crawl4aiPeopleSearch,
  'leadocean.people.search': leadoceanPeopleSearch,
  'aviato.companies.founders': aviatoCompaniesFounders,
  'forager.people.email.find.personal': foragerPersonalEmail,
  'forager.companies.tech_stack': foragerVisits,
  'jobspipe.companies.technologies': jobspipeTechnologies,
};
