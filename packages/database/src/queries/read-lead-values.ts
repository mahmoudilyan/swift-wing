import {
  isBlank,
  leadFields,
  originFields,
  readAgreementAnswer,
  readAgreementDate,
} from '@swift-wing/shared';
import type { DetailOrigins, LeadField } from '@swift-wing/shared';
import type { FieldKeys } from './list-columns.ts';

export type LeadTexts = Record<LeadField, string | null>;

export function readClearDay(text: string) {
  const day = readAgreementDate(text, { order: null, now: new Date() });
  return 'on' in day ? day.on : null;
}

type TextReader = (text: string) => string | null;
export type LeadReaders = { readAnswer: TextReader; readDay: TextReader };

function remember(read: TextReader): TextReader {
  const known = new Map<string, string | null>();
  return (text) => {
    const earlier = known.get(text);
    if (earlier !== undefined) {
      return earlier;
    }
    const value = read(text);
    known.set(text, value);
    return value;
  };
}

const plainReaders: LeadReaders = { readAnswer: readAgreementAnswer, readDay: readClearDay };

export function createLeadReaders(): LeadReaders {
  return { readAnswer: remember(readAgreementAnswer), readDay: remember(readClearDay) };
}

export function readLeadValues(
  values: Readonly<Record<string, string>>,
  fieldKeys: FieldKeys,
  { readAnswer, readDay } = plainReaders,
): LeadTexts {
  const lead: LeadTexts = {
    name: null,
    company: null,
    job_title: null,
    company_domain: null,
    country: null,
    industry: null,
    company_size: null,
    linkedin_url: null,
    work_email: null,
    phone: null,
    agreed_to_ads_on: null,
    ads_agreement: null,
  };
  for (const field of leadFields) {
    const key = fieldKeys.get(field);
    const value = key === undefined ? undefined : values[key];
    lead[field] = value === undefined || isBlank(value) ? null : value.trim();
  }
  const { agreed_to_ads_on: day, ads_agreement: answer } = lead;
  lead.agreed_to_ads_on = day === null ? null : readDay(day);
  lead.ads_agreement = answer === null ? null : readAnswer(answer);
  return lead;
}

export function readLeadOrigins(
  origins: Readonly<Record<string, string>>,
  lead: LeadTexts,
  fieldKeys: FieldKeys,
): DetailOrigins {
  return Object.fromEntries(
    originFields.flatMap((field) => {
      const key = fieldKeys.get(field);
      const origin = key === undefined ? undefined : origins[key];
      return origin === undefined || lead[field] === null ? [] : [[field, origin]];
    }),
  );
}
