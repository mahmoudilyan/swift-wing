import { newsPriceMicros, roundsPriceMicros } from '@swift-wing/enrichment';
import type { AreaContext } from '../src/index.ts';
import { answerWith, openSourceWorker } from './source-world.ts';
import type { Database, Rules } from './source-world.ts';

type Company = { domain: string; name?: string; country?: string };
type Watch = Rules & {
  companies: readonly Company[];
  amountFrom?: number | null;
};
type Round = {
  id?: string;
  amount?: number | null;
  happenedAfter?: number | null;
  foundAfter?: number;
  type?: string;
};

export const newsSearch = 'crawl4ai.google.serp.news';
export const roundSearch = 'predictleads.companies.financing_events';

export function openFundingWorker(database: Database, change: Partial<AreaContext> = {}) {
  const worker = openSourceWorker(database, change);
  const { dateAfter, logged, runAfter, signals, track, treg } = worker;

  return {
    ...{ dateAfter, logged, signals, treg },
    questions: worker.listQuestions,
    searchAfter: (ms: number) => runAfter('checkFundingNews', ms),
    confirmAfter: (ms: number) => runAfter('confirmFunding', ms),
    async checkAfter(ms: number) {
      await runAfter('checkFundingNews', ms);
      await runAfter('confirmFunding', ms);
    },
    news: (ms: number, title: string) => ({
      ...{ title: `${title} - Wamda`, source: 'Wamda', summary: '<a>x</a>' },
      published: dateAfter(ms).toUTCString(),
      url: `https://news.example/${encodeURIComponent(title)}`,
    }),
    answerNews(...rows: object[]) {
      treg.script(newsSearch, [
        answerWith({ data: { rows } }, rows.length === 0 ? 0 : newsPriceMicros),
      ]);
    },
    answerRounds(domain: string, ...rounds: Round[]) {
      const describe = ({
        amount = 25_000_000,
        foundAfter = 0,
        happenedAfter = 0,
        id = 'round-1',
        type = 'series_b',
      }: Round) => ({
        ...{ id, type: 'financing_event' },
        attributes: {
          effective_date:
            happenedAfter === null ? null : dateAfter(happenedAfter).toISOString().slice(0, 10),
          found_at: dateAfter(foundAfter).toISOString(),
          ...{ categories: [type], financing_type_normalized: type, amount_normalized: amount },
          source_urls: [
            'https://press.example/a-conference',
            `https://press.example/${domain.replace('.example', '-raises')}`,
          ],
        },
        relationships: {
          company: { data: { id: 'asked', type: 'company' } },
          investors: { data: [{ id: 'investor', type: 'company' }] },
        },
      });
      const included = [
        { id: 'asked', type: 'company', attributes: { domain, company_name: domain } },
        {
          ...{ id: 'investor', type: 'company' },
          attributes: { domain: 'fund.example', company_name: 'Mubadala' },
        },
      ];
      treg.script(roundSearch, [
        answerWith({ data: rounds.map(describe), included }, roundsPriceMicros),
      ]);
    },
    watch: ({ amountFrom = null, companies, ...rules }: Watch) =>
      track({
        fields: ['company', 'company_domain', 'country'],
        rows: companies.map(({ country = '', domain, name = 'Sarwa' }) => [name, domain, country]),
        describe: (sheetId) => ({ kind: 'funding_raised', sheetId, amountFrom }),
        rules,
      }),
  };
}
