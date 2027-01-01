import { foldText } from '@swift-wing/shared';
import type { ProviderAnswer } from './answers.ts';
import { samplePeople } from './directory.ts';
import { readSamplePrice } from './endpoints.ts';
import type { OwnerSourceId, Parameters } from './endpoints.ts';
import { findSamplePerson, readAskedDomain, readBytes } from './sample-person.ts';

type Owner = { domain: string; name: string; link: string; mailbox: string };
type Reply = { found: (owner: Owner) => unknown; miss: unknown };

const answeredLimit = 110;
const personalId = 'forager.people.email.find.personal';

function splitName(name: string) {
  const [first = '', ...rest] = name.split(' ');
  return { first_name: first, last_name: rest.join(' ') };
}

const replies: Readonly<Record<OwnerSourceId, Reply>> = {
  'quickenrich.people.search': {
    found: ({ domain, link, name }) => ({
      success: true,
      data: [
        {
          ...splitName(name),
          title: 'Founder & CEO',
          employee_linkedin: link,
          company_url: domain,
        },
      ],
    }),
    miss: { success: true, data: [] },
  },
  'crawl4ai.people.search': {
    found: ({ domain, link, name }) => ({
      data: [{ name, title: 'Owner', linkedin_url: link, company: { domain } }],
    }),
    miss: { data: [] },
  },
  'leadocean.people.search': {
    found: ({ domain, link, name }) => ({
      data: [
        {
          profile_data: { profile_url: link, profile_full_name: name },
          contact_data: {
            contact_current_experiences: [{ company_domain: domain, job_title: 'Co-Founder' }],
          },
        },
      ],
    }),
    miss: { data: [] },
  },
  'aviato.companies.founders': {
    found: ({ link, name }) => ({ founders: [{ fullName: name, URLs: { linkedin: link } }] }),
    miss: { founders: [] },
  },
  [personalId]: {
    found: ({ mailbox }) => [
      { email: mailbox, email_type: 'personal', validation_status: 'valid' },
    ],
    miss: [],
  },
};

function findOwner(parameters: Parameters, isPersonal: boolean): Owner {
  if (isPersonal) {
    const { domain, name, slug } = findSamplePerson(parameters);
    return { domain, name, link: slug, mailbox: buildMailbox(name) };
  }
  const domain = readAskedDomain(parameters) ?? '';
  const person = samplePeople[readBytes(domain).readUInt16BE(2) % samplePeople.length];
  const name = person?.name ?? 'Alex Sample';
  const slug = `${foldText(name)} ${domain}`.replaceAll(/[^a-z0-9]+/g, '-');
  return {
    domain,
    name,
    link: `https://www.linkedin.com/in/sample-${slug}`,
    mailbox: buildMailbox(name),
  };
}

function buildMailbox(name: string) {
  return `sample_${foldText(name).replaceAll(/[^a-z0-9]+/g, '_')}@gmail.com`;
}

export function answerOwner(
  endpointId: OwnerSourceId,
  parameters: Parameters,
  isAlwaysMissed: boolean,
): ProviderAnswer {
  const owner = findOwner(parameters, endpointId === personalId);
  const byte = readBytes(endpointId + owner.domain + owner.link).readUInt8(0);
  const isFound = !isAlwaysMissed && byte < answeredLimit;
  const { found, miss } = replies[endpointId];
  const isFree = !isFound && endpointId === personalId;
  return {
    status: 200,
    body: isFound ? found(owner) : miss,
    costMicros: isFree ? 0 : readSamplePrice(endpointId),
    isMiss: false,
  };
}
