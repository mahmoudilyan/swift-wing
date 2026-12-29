import {
  createDetail,
  createFeed,
  createOptions,
  createTracked,
  createTrackedList,
  customersId,
  emptyFeed,
  freshOptions,
  fundingTracked,
  hiringTracked,
  meetingTracked,
  personHit,
  shutOutPreview,
  stoppedTracked,
  writeId,
  writeMoment,
} from '../../tests/signal-example.ts';
import type { Answers } from '../leads/example-api.ts';
import { expect, expectAccessible, phone, test, wide } from '../leads/open-leads.ts';
import { answerSignals, hitId, signalId } from './example-signals.ts';
import { now } from './example-signals.ts';

type Screen = {
  name: string;
  address: string;
  shows: string;
  answers?: Answers;
  isLong?: true;
};

const wholePage = 1800;
const sizes = [wide, { width: 768, height: 1024 }, phone, { width: 320, height: 640 }];

const screens: Screen[] = [
  { name: 'what happened', address: '/signals', shows: 'Signals' },
  {
    name: 'a website that went quiet',
    address: '/signals',
    shows: 'No visit from kestrel.example since',
    answers: {
      'GET /signals': {
        body: createFeed({
          silentSites: [
            {
              id: writeId(300),
              domain: 'kestrel.example',
              lastVisitAt: writeMoment(1200),
              usualMinutes: 20,
            },
          ],
        }),
      },
    },
  },
  {
    name: 'nothing found',
    address: '/signals?view=form,failed',
    shows: 'No signal from a form failed',
    answers: { 'GET /signals': { body: createFeed({ hits: [], matching: 0, total: 98 }) } },
  },
  {
    name: 'nothing set up',
    address: '/signals',
    shows: 'Hear when a company is worth a call',
    answers: {
      'GET /signals': { body: emptyFeed },
      'GET /signals/tracked': { body: createTrackedList([]) },
      'GET /signals/options': { body: freshOptions },
    },
  },
  {
    name: 'nothing happened yet',
    address: '/signals',
    shows: 'Nothing has happened yet',
    answers: { 'GET /signals': { body: emptyFeed } },
  },
  { name: 'the story of a signal', address: `/signals/hits/${hitId}`, shows: 'Osprey Tile' },
  {
    name: 'the story of a person without a company',
    address: `/signals/hits/${personHit.id}`,
    shows: 'No company, this is a personal email.',
    answers: {
      'GET /signals': { body: createFeed({ hits: [personHit] }) },
      [`GET /signals/hits/${personHit.id}`]: { body: createDetail({ hit: personHit, visits: [] }) },
    },
  },
  { name: 'what you track', address: '/signals/tracked', shows: 'Signals' },
  {
    name: 'nothing tracked',
    address: '/signals/tracked',
    shows: 'You track nothing yet',
    answers: { 'GET /signals/tracked': { body: createTrackedList([]) } },
  },
  {
    name: 'paid signals that stopped',
    address: '/signals/tracked',
    shows: 'Stopped at 100 credits',
    answers: { 'GET /signals/tracked': { body: createTrackedList(stoppedTracked) } },
  },
  {
    name: 'a paid signal with its price and limit',
    address: `/signals/${hiringTracked.id}`,
    shows: 'Credits a month',
    answers: { 'GET /signals/tracked': { body: createTrackedList(stoppedTracked) } },
  },
  {
    name: 'signals that wait for HubSpot',
    address: '/signals/tracked',
    shows: 'An admin has to sign in to HubSpot once more',
    answers: {
      'GET /signals/tracked': {
        body: createTrackedList([
          createTracked({
            leaveOutCustomers: true,
            check: {
              state: 'hubspot_not_ready',
              obstacle: 'needs_sign_in',
              since: null,
              waiting: 4,
            },
          }),
        ]),
      },
    },
  },
  {
    name: 'signals HubSpot gives no answer about',
    address: '/signals/tracked',
    shows: "HubSpot doesn't say who is a customer",
    answers: {
      'GET /signals/tracked': {
        body: createTrackedList([
          createTracked({
            leaveOutCustomers: true,
            check: { state: 'hubspot_silent', waiting: 4 },
          }),
        ]),
      },
    },
  },
  { name: 'choosing a signal', address: '/signals/new', shows: 'New signal' },
  {
    name: 'choosing before anything is set up',
    address: '/signals/new',
    shows: 'Needs the script on your website',
    answers: { 'GET /signals/options': { body: freshOptions } },
    isLong: true,
  },
  { name: 'a page signal', address: '/signals/new/page', shows: '8 companies in 30 days' },
  {
    name: 'a page signal whose customers cannot be read yet',
    address: '/signals/new/page',
    shows: 'An admin has to sign in once more',
    answers: {
      'GET /signals/options': {
        body: createOptions({
          accounts: {
            slack: { state: 'connected', name: 'Kestrel Robotics', since: null },
            hubspot: {
              state: 'connected',
              name: 'Kestrel Robotics',
              since: null,
              readsCompanies: false,
            },
          },
        }),
      },
    },
  },
  {
    name: 'a page signal nobody fits',
    address: '/signals/new/page',
    shows: 'Nobody in 30 days',
    answers: { 'POST /signals/preview': { body: shutOutPreview } },
  },
  {
    name: 'a form signal',
    address: '/signals/new/form',
    shows: 'Read the work email from sent forms',
  },
  { name: 'a tool signal', address: '/signals/new/tool', shows: 'How often would it come in?' },
  {
    name: 'a meeting signal',
    address: '/signals/new/meeting',
    shows: 'It starts with the next meeting',
  },
  {
    name: 'a meeting signal without Calendly',
    address: '/signals/new/meeting',
    shows: 'Connect Calendly first',
    answers: { 'GET /signals/options': { body: freshOptions } },
  },
  {
    name: 'changing a meeting signal',
    address: `/signals/${meetingTracked.id}`,
    shows: 'It starts with the next meeting',
    answers: { 'GET /signals/tracked': { body: createTrackedList([meetingTracked]) } },
  },
  {
    name: 'a hiring signal',
    address: '/signals/new/job',
    shows: '84 companies are watched. 3 companies have no website address and are not watched.',
  },
  {
    name: 'a hiring signal for a long list',
    address: '/signals/new/job',
    shows: '240 more are not, because one signal watches at most 1,000.',
    answers: {
      'GET /signals/options': {
        body: createOptions({
          lists: createOptions().lists.filter(({ id }) => id === customersId),
        }),
      },
    },
  },
  {
    name: 'a signal about rounds',
    address: '/signals/new/funding',
    shows: 'It starts with the next round',
  },
  {
    name: 'changing a signal about large rounds',
    address: `/signals/${fundingTracked.id}`,
    shows: 'US dollars',
    answers: { 'GET /signals/tracked': { body: createTrackedList(stoppedTracked) } },
  },
  { name: 'changing a signal', address: `/signals/${signalId}`, shows: '8 companies in 30 days' },
];

for (const { address, answers, isLong = false, name, shows } of screens) {
  test(`${name}: no WCAG 2.2 AA problem and no sideways scroll`, async ({ open, page }) => {
    test.slow();
    await page.clock.setFixedTime(now);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(answerSignals(answers), address);
    for (const size of sizes) {
      await page.setViewportSize(isLong ? { ...size, height: wholePage } : size);
      await expect(page.getByText(shows).filter({ visible: true }).first()).toBeVisible();
      await expectAccessible(page);
    }
  });
}
