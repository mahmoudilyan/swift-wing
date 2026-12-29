import { foldText } from '@swift-wing/shared';
import { z } from 'zod';
import { newsPriceMicros, roundsPriceMicros } from '../funding-query.ts';
import { readCompanyName } from '../read-company-name.ts';
import { newsSearchId } from '../treg/funding-news.ts';
import type { ProviderAnswer } from './answers.ts';
import { sampleCompanies } from './directory.ts';
import type { FundingSourceId, Parameters } from './endpoints.ts';
import { readBytes } from './sample-person.ts';
import { sampleStores } from './sample-stores.ts';

const searchSchema = z.strictObject({
  query: z.string().regex(/^.+ when:\d+d$/),
  country: z.string().regex(/^[a-z]{2}$/),
  lang: z.enum(['en', 'ar']),
  limit: z.number().int().min(1).max(100),
});
const eventsSchema = z.strictObject({
  company_id_or_domain: z.string().min(1),
  limit: z.coerce.number().int().min(1).max(1000),
});

const dayMs = 24 * 60 * 60 * 1000;
const publishedAfterMs = 5 * 60 * 60 * 1000;
const daysBetweenRounds = 200;
const daysKnown = 400;
const rounds = ['seed', 'series_a', 'series_b', 'series_c'] as const;
const investors = ['Harbor Ventures', 'Northern Capital', 'Palm Partners'] as const;

type Company = { domain: string; name: string };
const companies: readonly Company[] = [
  ...sampleCompanies,
  ...sampleStores.map(({ domain, title }) => ({ domain, name: readCompanyName(title, domain) })),
];
const companiesByName = Map.groupBy(companies, ({ name }) => foldText(name));
const companiesByDomain = new Map(companies.map((company) => [company.domain, company]));

function listRounds({ domain }: Company, now: Date) {
  const seed = readBytes(domain).readUInt32BE(0);
  const today = Math.floor(now.getTime() / dayMs);
  return Array.from({ length: daysKnown }, (_, daysAgo) => today - daysAgo).flatMap((day) =>
    (seed + day) % daysBetweenRounds === 0
      ? [
          {
            day,
            millions: 2 + (seed % 60),
            type: rounds[seed % rounds.length] ?? 'seed',
            publishedAt: new Date(day * dayMs + publishedAfterMs),
          },
        ]
      : [],
  );
}

function answerNews(parameters: Parameters, now: Date): ProviderAnswer | null {
  const { data: search } = searchSchema.safeParse(parameters);
  if (search === undefined) {
    return null;
  }
  const { lang, limit, query } = search;
  const days = Number(/when:(\d+)d$/.exec(query)?.[1] ?? 0);
  const asked = [...query.matchAll(/"([^"]+)"/g)].map(([, phrase = '']) => foldText(phrase));
  const rows = asked
    .flatMap((name) => companiesByName.get(name) ?? [])
    .flatMap((company) => listRounds(company, now).map((round) => ({ ...round, ...company })))
    .filter(({ publishedAt }) => {
      const age = now.getTime() - publishedAt.getTime();
      return age >= 0 && age < days * dayMs;
    })
    .slice(0, limit)
    .map(({ day, domain, millions, name, publishedAt }) => {
      const title =
        lang === 'en'
          ? `${name} raises $${String(millions)} million in new funding round`
          : `${name} تجمع ${String(millions)} مليون دولار في جولة تمويل`;
      return {
        published: publishedAt.toUTCString(),
        source: 'Sample News',
        title: `${title} - Sample News`,
        url: `https://news.example/${domain}/${String(day)}`,
        summary: `<a href="https://news.example/">${title}</a>`,
      };
    });
  return {
    status: 200,
    body: { data: { rows } },
    costMicros: rows.length === 0 ? 0 : newsPriceMicros,
    isMiss: rows.length === 0,
  };
}

function answerEvents(parameters: Parameters, now: Date): ProviderAnswer | null {
  const { data: question } = eventsSchema.safeParse(parameters);
  if (question === undefined) {
    return null;
  }
  const company = companiesByDomain.get(question.company_id_or_domain);
  if (company === undefined) {
    const body = { error: { type: 'not_found', message: 'The company is not known.' } };
    return { status: 404, body, costMicros: roundsPriceMicros, isMiss: true };
  }
  const { domain, name } = company;
  const describe = (id: string, attributes: { domain: string; company_name: string }) => ({
    ...{ id, type: 'company' },
    attributes: { ...attributes, ticker: null },
  });
  const data = listRounds(company, now).map(({ day, millions, publishedAt, type }) => ({
    id: `sample-${domain}-${String(day)}`,
    type: 'financing_event',
    attributes: {
      effective_date: publishedAt.toISOString().slice(0, 10),
      found_at: publishedAt.toISOString(),
      categories: [type],
      financing_type: type,
      financing_type_normalized: type,
      amount: `$${String(millions)} million`,
      amount_normalized: millions * 1_000_000,
      source_urls: [`https://news.example/${domain}/${String(day)}`],
    },
    relationships: {
      company: { data: { id: domain, type: 'company' } },
      investors: {
        data: investors
          .slice(millions % investors.length)
          .map((investor) => ({ id: investor, type: 'company' })),
      },
    },
  }));
  const included = [
    describe(domain, { domain, company_name: name }),
    ...investors.map((investor) =>
      describe(investor, {
        domain: `${foldText(investor).replaceAll(' ', '-')}.example`,
        company_name: investor,
      }),
    ),
  ];
  return {
    status: 200,
    body: { data: data.slice(0, question.limit), included },
    costMicros: roundsPriceMicros,
    isMiss: false,
  };
}

export function answerFunding(
  endpointId: FundingSourceId,
  parameters: Parameters,
  now: Date,
): ProviderAnswer | null {
  return endpointId === newsSearchId ? answerNews(parameters, now) : answerEvents(parameters, now);
}
