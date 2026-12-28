import type { InstallCheck, InstallProblem, InstallStep, Site } from '@swift-wing/shared';
import { installSteps } from '@swift-wing/shared';
import type { CheckState } from '@swift-wing/ui';
import { describeAge } from '../describe-time.ts';
import type { Moments } from '../describe-time.ts';

export type CheckView = {
  step: InstallStep;
  state: CheckState;
  name: string;
  note: string;
  help?: string;
};

type Words = { name: string; note: string; help?: string };
type Place = { domain: string; origin: string };

const plain: Record<InstallStep, Words> = {
  page: { name: 'The site answers', note: "And doesn't lead to another address" },
  code: { name: 'The code is on the page', note: 'Once, and it is yours' },
  load: { name: 'The browser may load it', note: 'No security rule in the way' },
  visit: { name: 'A visit comes in', note: 'The only proof that counts' },
};

const running: Record<InstallStep, string> = {
  page: 'Opening the page as a visitor would',
  code: 'After the one above',
  load: 'After the ones above',
  visit: 'After the ones above',
};

function describeProblem(problem: InstallProblem, { domain, origin }: Place): Words {
  const words: Record<InstallProblem, Words> = {
    no_answer: {
      name: "The site doesn't answer",
      note: `We could not open ${domain}`,
      help: 'Is the address right, and is the site online? A firewall can also turn us away while visitors get in. Then open the site yourself: a visit that comes in is the better proof.',
    },
    other_address: {
      name: 'The site leads to another address',
      note: 'Visits from there are ignored',
      help: 'Add the address it leads to as its own website, and use the code of that one.',
    },
    code_missing: {
      name: 'The code is not on the page',
      note: `We could not find it on the first page of ${domain}`,
      help: 'Paste the code from step 2, then publish the site. If you just did, clear the cache of your site and check again.',
    },
    code_twice: {
      name: 'The code is on the page twice',
      note: 'One of them has to go',
      help: 'Look in your theme, your plugins and your tag manager, and keep only one.',
    },
    other_key: {
      name: 'The code belongs to another website',
      note: 'Its key is not the one of this website',
      help: 'Replace the code on the page with the one from step 2.',
    },
    tag_manager: {
      name: 'The code may come from Google Tag Manager',
      note: "We found Tag Manager on the page. We can't see what it loads, but a visit will show it",
    },
    script_blocked: {
      name: "The browser can't load it",
      note: 'The content security policy of the site holds it back',
      help: `Ask your developer to allow ${origin} in script-src and connect-src.`,
    },
    sending_blocked: {
      name: "The browser can't send visits",
      note: 'The content security policy of the site holds them back',
      help: `Ask your developer to allow ${origin} in connect-src.`,
    },
    after_consent: {
      name: 'The browser may load it',
      note: 'Your cookie banner loads it once a visitor says yes',
    },
    no_visit: {
      name: 'A visit comes in',
      note: 'Open the site in another tab to make one',
    },
  };
  return words[problem];
}

function describePassed(step: InstallStep, { host, milliseconds }: InstallCheck): Words {
  if (step === 'page' && host !== null && milliseconds !== null) {
    const seconds = Math.max(0.1, milliseconds / 1000).toFixed(1);
    return { ...plain.page, note: `In ${seconds} seconds, at ${host}` };
  }
  return step === 'visit' ? { name: 'A visit came in', note: 'It works' } : plain[step];
}

function describeStep(
  { problem, state, step }: InstallCheck['steps'][number],
  check: InstallCheck,
  place: Place,
): CheckView {
  if (state === 'skipped') {
    return { step, state, name: plain[step].name, note: 'Not checked, because one above failed' };
  }
  const words = problem === null ? describePassed(step, check) : describeProblem(problem, place);
  return { step, state, ...words };
}

function describeVisit(view: CheckView, lastVisitAt: string | null, moments: Moments): CheckView {
  if (view.step !== 'visit' || lastVisitAt === null) {
    return view;
  }
  const age = describeAge(lastVisitAt, moments);
  const isBefore =
    view.state !== 'passed' && Date.parse(lastVisitAt) < moments.now.getTime() - 86_400_000;
  return {
    step: 'visit',
    state: isBefore ? 'waiting' : 'passed',
    name: isBefore ? 'A new visit comes in' : 'A visit came in',
    note: `The last one: ${age.charAt(0).toLowerCase()}${age.slice(1)}`,
  };
}

export function listCheckViews(
  site: Pick<Site, 'check' | 'domain' | 'lastVisitAt'> | null,
  { isChecking, moments, origin }: { isChecking: boolean; moments: Moments; origin: string },
): CheckView[] {
  if (isChecking) {
    return installSteps.map((step) => ({
      step,
      state: step === 'page' ? 'running' : 'waiting',
      name: plain[step].name,
      note: running[step],
    }));
  }
  const check = site?.check ?? null;
  const views =
    site === null || check === null
      ? installSteps.map((step): CheckView => ({ step, state: 'waiting', ...plain[step] }))
      : check.steps.map((step) => describeStep(step, check, { domain: site.domain, origin }));
  return views.map((view) => describeVisit(view, site?.lastVisitAt ?? null, moments));
}
