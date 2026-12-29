import {
  signalFeedQuerySchema,
  signalFilters,
  signalSources,
  signalStates,
} from '@swift-wing/shared';
import type { SignalFilter } from '@swift-wing/shared';

export type SignalView = { search: string; filters: readonly SignalFilter[]; page: number };

export const firstView: SignalView = { search: '', filters: [], page: 1 };

const longestSearch = 200;

export function readSignalView(parameters: URLSearchParams): SignalView {
  const asked = (parameters.get('view') ?? '').split(',');
  const { data } = signalFeedQuerySchema.shape.page.safeParse(parameters.get('page') ?? undefined);
  return {
    search: (parameters.get('q') ?? '').trim().slice(0, longestSearch),
    filters: signalFilters.filter((filter) => asked.includes(filter)),
    page: data ?? 1,
  };
}

export function writeSignalView({ filters, page, search }: SignalView) {
  return new URLSearchParams([
    ...(search === '' ? [] : [['q', search]]),
    ...(filters.length === 0 ? [] : [['view', filters.join(',')]]),
    ...(page === 1 ? [] : [['page', String(page)]]),
  ]);
}

export function toggleSignalFilter(
  filters: readonly SignalFilter[],
  filter: SignalFilter,
  isChosen: boolean,
) {
  return signalFilters.filter((option) =>
    option === filter ? isChosen : filters.includes(option),
  );
}

export const signalFilterLabels: Record<SignalFilter, string> = {
  script: 'Visits to your website',
  form: 'Forms on your website',
  link: 'Links you sent',
  website_check: 'Checks of their website',
  job_post: 'Job posts',
  news: 'News',
  calendly: 'Calendly',
  running: 'On its way',
  done: 'Done',
  failed: 'Failed',
  held: 'Held back',
  watching: 'Only watched',
  wrong: 'Marked as wrong',
};

const cameFrom: Record<(typeof signalSources)[number], string> = {
  script: 'a visit',
  form: 'a form',
  link: 'a link',
  website_check: 'a website check',
  job_post: 'a job post',
  news: 'the news',
  calendly: 'Calendly',
};

const endings: Record<(typeof signalStates)[number], string> = {
  running: 'is on its way',
  done: 'is done',
  failed: 'failed',
  held: 'was held back',
  watching: 'was only watched',
  wrong: 'was marked as wrong',
};

const pluralEndings: Record<(typeof signalStates)[number], string> = {
  ...endings,
  running: 'are on their way',
  done: 'are done',
  held: 'were held back',
  watching: 'were only watched',
  wrong: 'were marked as wrong',
};

type Nothing = { title: string; text: string };

function describeSearch({ filters, search }: SignalView): Nothing {
  return {
    title: `No signal matches "${search}"`,
    text: filters.length === 0 ? 'Try fewer words.' : 'Try fewer words, or take out a filter.',
  };
}

function describePart(count: number, one: string, many: string) {
  return `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;
}

export function describeNothing(view: SignalView, counts: Record<SignalFilter, number>): Nothing {
  if (view.search !== '') {
    return describeSearch(view);
  }
  const sources = signalSources.filter((source) => view.filters.includes(source));
  const states = signalStates.filter((state) => view.filters.includes(state));
  const [source, ...otherSources] = sources;
  const [state, ...otherStates] = states;
  if (otherSources.length > 0 || otherStates.length > 0) {
    return { title: 'No signal matches', text: 'Take out a filter to see more.' };
  }
  if (source !== undefined && state !== undefined) {
    const came = `came from ${cameFrom[source]}`;
    return {
      title: `No signal from ${cameFrom[source]} ${endings[state]}`,
      text: `${describePart(counts[source], came, came)} and ${describePart(counts[state], endings[state], pluralEndings[state])}, but none did both.`,
    };
  }
  return source === undefined
    ? {
        title: `No signal ${state === undefined ? 'matches' : endings[state]}`,
        text: 'Take out the filter to see all of them.',
      }
    : {
        title: `No signal came from ${cameFrom[source]}`,
        text: 'Take out the filter to see all of them.',
      };
}
