import { Resolver } from 'node:dns/promises';
import { fetchPage } from './fetch-page.ts';
import type { PageRequest } from './fetch-page.ts';

export type DomainRecords = { mail: readonly string[]; texts: readonly string[] };
export type ToolSources = {
  readRecords: (domain: string) => Promise<DomainRecords>;
  readTags: (containerId: string) => Promise<string>;
};
type ToolSourceOptions = Pick<PageRequest, 'allowsPrivate' | 'findAddresses' | 'userAgent'> & {
  tagsAddress?: string;
  nameServers?: readonly string[];
  timeoutMs?: number;
};

const defaultTimeoutMs = 5000;

export function createToolSources({
  nameServers,
  tagsAddress = 'https://www.googletagmanager.com',
  timeoutMs = defaultTimeoutMs,
  ...options
}: ToolSourceOptions): ToolSources {
  const resolver = new Resolver({ timeout: timeoutMs, tries: 1 });
  if (nameServers !== undefined) {
    resolver.setServers(nameServers);
  }

  return {
    readRecords: async (domain) => {
      const [mail, texts] = await Promise.allSettled([
        resolver.resolveMx(domain),
        resolver.resolveTxt(domain),
      ]);
      return {
        mail: mail.status === 'fulfilled' ? mail.value.map(({ exchange }) => exchange) : [],
        texts: texts.status === 'fulfilled' ? texts.value.map((parts) => parts.join('')) : [],
      };
    },
    readTags: async (containerId) => {
      const answer = await fetchPage({
        ...options,
        url: `${tagsAddress}/gtm.js?id=${encodeURIComponent(containerId)}`,
        signal: AbortSignal.timeout(timeoutMs),
        mostRedirects: 0,
      });
      return answer.kind === 'page' && answer.status === 200 ? answer.text : '';
    },
  };
}
