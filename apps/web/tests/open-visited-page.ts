import { createRequire } from 'node:module';
import { collectedMessageSchema } from '@swift-wing/shared';
import type { CollectedEvent } from '@swift-wing/shared';
import { z } from 'zod';
import { writeScript } from '../app/site-script/create-script-answers.server.ts';
import type { SiteScriptOptions } from '../app/site-script/start-site-script.ts';
import { buildSiteScript } from '../server/build-site-script.ts';

type PageWindow = Pick<
  Window,
  'document' | 'history' | 'localStorage' | 'navigator' | 'performance'
> & {
  Event: typeof Event;
  Element: typeof Element;
  close: () => void;
  dispatchEvent: (event: Event) => boolean;
  eval: (code: string) => unknown;
  swiftwing: {
    allow: () => void;
    identify: (person: unknown) => void;
    stop: () => void;
  };
};
type PageOptions = {
  pretendToBeVisual: true;
  runScripts: 'outside-only';
  url: string;
  referrer: string;
  beforeParse: (window: PageWindow) => void;
};
type OpenPage = new (html: string, options: PageOptions) => { window: PageWindow };

const jsdom = z
  .object({ JSDOM: z.custom<OpenPage>((value) => typeof value === 'function') })
  .parse(createRequire(import.meta.url)('jsdom'));
const code = await buildSiteScript();

export const siteOptions: SiteScriptOptions = {
  collectUrl: 'https://app.example/collect',
  consent: 'always',
  publicKey: `sw_${'a1'.repeat(12)}`,
  quietPaths: [],
  readsForms: false,
};

type VisitedPage = {
  url?: string;
  html?: string;
  prepare?: (window: PageWindow) => void;
} & Partial<SiteScriptOptions>;

export function set(target: object, name: string, value: unknown) {
  Object.defineProperty(target, name, { value, configurable: true });
}

export function openVisitedPage({
  url = 'https://shop.example/pricing',
  html = '',
  prepare = () => undefined,
  ...options
}: VisitedPage = {}) {
  const requests: { url: string; init: RequestInit }[] = [];
  const clock = { now: 1000 };
  const { window } = new jsdom.JSDOM(`<title>Pricing</title>${html}`, {
    pretendToBeVisual: true,
    runScripts: 'outside-only',
    url,
    referrer: 'https://search.example/find?q=secret',
    beforeParse(opened) {
      set(opened, 'fetch', (address: string, init: RequestInit) => {
        requests.push({ url: address, init });
        return Promise.reject(new Error('The network is away'));
      });
      set(opened.performance, 'now', () => clock.now);
      set(opened.Element.prototype, 'getClientRects', function (this: Element) {
        return { length: this.hasAttribute('hidden') ? 0 : 1 };
      });
      prepare(opened);
    },
  });
  const run = (change: Partial<SiteScriptOptions> = {}) =>
    window.eval(writeScript(code, { ...siteOptions, ...options, ...change }));
  run();
  const bodies = () =>
    requests.map(({ init }) => (typeof init.body === 'string' ? init.body : 'not a text'));
  const messages = () => bodies().map((body) => collectedMessageSchema.parse(JSON.parse(body)));
  return {
    bodies,
    clock,
    messages,
    requests,
    run,
    window,
    events: (): CollectedEvent[] => messages().flatMap(({ events }) => events),
    submit: () => {
      window.document
        .querySelector('form')
        ?.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    },
    show: (visibility: 'hidden' | 'visible') => {
      set(window.document, 'visibilityState', visibility);
      window.document.dispatchEvent(new window.Event('visibilitychange'));
    },
  };
}
