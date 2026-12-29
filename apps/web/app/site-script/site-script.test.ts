import { expect, test, vi } from 'vitest';
import { openVisitedPage, set, siteOptions } from '../../tests/open-visited-page.ts';

const names = (events: { kind: string }[]) =>
  events.map((event) =>
    'path' in event ? `${event.kind} ${String(event.path).replace(/\?$/, '')}` : event.kind,
  );
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test('sends one page view that says no more than it must', () => {
  const { events, messages, requests } = openVisitedPage({
    url: 'https://shop.example/pricing?token=secret&utm_source=mail&utm_term=a%40b.example#top',
  });

  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatchObject({
    url: siteOptions.collectUrl,
    init: { method: 'POST', keepalive: true, credentials: 'omit' },
  });
  expect(requests[0]?.init.headers).toBeUndefined();
  expect(messages()[0]?.key).toBe(siteOptions.publicKey);
  expect(events()[0]).toMatchObject({
    kind: 'page',
    path: '/pricing?utm_source=mail',
    title: 'Pricing',
    referrer: 'https://search.example',
  });
});

test('keeps one visitor for 90 days after the last visit', () => {
  const first = openVisitedPage();
  const [message] = first.messages();
  const stored = first.window.localStorage.getItem('swiftwing_visitor') ?? '';
  const openAgain = (value: string) =>
    openVisitedPage({
      prepare: ({ localStorage }) => {
        localStorage.setItem('swiftwing_visitor', value);
      },
    }).messages()[0]?.visitor;

  expect(stored.split(' ')[0]).toBe(message?.visitor);
  expect(openAgain(stored)).toBe(message?.visitor);
  expect(openAgain(`${message?.visitor ?? ''} ${String(Date.now() - 91 * 86_400_000)}`)).not.toBe(
    message?.visitor,
  );
  expect(openAgain('broken')).toMatch(/^[\da-f-]{36}$/);
});

test('works where nothing can be stored', () => {
  const { messages } = openVisitedPage({
    prepare: (window) => {
      Object.defineProperty(window, 'localStorage', {
        get: () => {
          throw new Error('Not allowed');
        },
      });
    },
  });
  expect(messages()).toHaveLength(1);
});

test.each([
  { name: 'globalPrivacyControl', value: true },
  { name: 'doNotTrack', value: '1' },
  { name: 'webdriver', value: true },
])('sends and stores nothing when the browser says $name', ({ name, value }) => {
  const { requests, submit, window } = openVisitedPage({
    html: '<form><input type="email" value="sara@acme.example"></form>',
    readsForms: true,
    prepare: ({ navigator }) => {
      set(navigator, name, value);
    },
  });
  window.swiftwing.allow();
  window.swiftwing.identify({ email: 'sara@acme.example' });
  submit();
  expect(requests).toEqual([]);
  expect(window.localStorage).toHaveLength(0);
});

test.each([
  'http://localhost:3000/',
  'http://127.0.0.1/',
  'http://[::1]/',
  'http://shop.localhost/',
  'https://shop.example/checkout/step-1',
  'https://shop.example/ar/cart',
  'https://shop.example/my-account/orders',
  'https://shop.example/wp-admin/',
  'https://shop.example/careers',
  'https://shop.example/en/Careers/engineer/',
])('says nothing about %s', (url) => {
  expect(openVisitedPage({ url, quietPaths: ['/careers'] }).requests).toEqual([]);
});

test('waits for consent, and forgets everything when it is withdrawn', () => {
  const { events, requests, window } = openVisitedPage({ consent: 'wait' });
  window.swiftwing.identify({ email: 'sara@acme.example' });
  expect(requests).toEqual([]);
  expect(window.localStorage).toHaveLength(0);

  window.swiftwing.allow();
  window.swiftwing.allow();
  expect(names(events())).toEqual(['page /pricing', 'identify']);

  window.swiftwing.stop();
  window.swiftwing.identify({ email: 'sara@acme.example' });
  expect(requests).toHaveLength(2);
  expect(window.localStorage).toHaveLength(0);
});

test('takes a consent that was given before it was there', () => {
  const { requests } = openVisitedPage({
    consent: 'wait',
    prepare: (window) => {
      set(window, 'swiftwingAllowed', true);
    },
  });
  expect(requests).toHaveLength(1);
});

test('follows the pages of a single-page app', async () => {
  const { events, window } = openVisitedPage();
  window.history.replaceState(null, '', '/pricing?sort=price');
  window.history.pushState(null, '', '/redirecting');
  window.history.pushState(null, '', '/features');
  await vi.waitFor(() => {
    expect(names(events())).toEqual(['page /pricing', 'page /features']);
  });
  window.history.pushState(null, '', '/login');
  await wait(150);
  expect(events()).toHaveLength(2);
});

test('tells how long a page was looked at, and not how long it was hidden', () => {
  const { clock, events, show } = openVisitedPage();
  clock.now += 20_000;
  show('hidden');
  clock.now += 60_000;
  show('visible');
  clock.now += 5000;
  show('hidden');

  const [page, ...leaves] = events();
  expect(leaves).toEqual([
    { id: page?.id, kind: 'leave', seconds: 20 },
    { id: page?.id, kind: 'leave', seconds: 25 },
  ]);
});

test('a page opened in the background counts when it is looked at', async () => {
  const { requests, show } = openVisitedPage({
    prepare: ({ document }) => {
      set(document, 'visibilityState', 'hidden');
    },
  });
  expect(requests).toEqual([]);
  show('visible');
  await vi.waitFor(() => {
    expect(requests).toHaveLength(1);
  });
});

const contactForm = `<form>
  <input type="hidden" name="company_id" value="hidden company">
  <input name="website_name" hidden value="for robots">
  <input name="first_name" value=" Sara ">
  <input name="last_name" value="Haddad">
  <input name="work_email" value="Sara@Acme.example">
  <input name="company" value="Acme">
  <input type="tel" name="phone" value="+966500000000">
  <input name="budget" value="secret budget">
  <textarea name="company_story">secret story</textarea>
</form>`;

test('reads only the email, the name and the company of a sent form', () => {
  const { bodies, events, submit } = openVisitedPage({ html: contactForm, readsForms: true });
  submit();
  const { id, ...form } = events()[1] ?? { id: '' };
  expect(id).not.toBe('');
  expect(form).toEqual({
    ...{ kind: 'form', path: '/pricing?', email: 'sara@acme.example' },
    ...{ name: 'Sara Haddad', company: 'Acme' },
  });
  expect(bodies()[1]).not.toMatch(/secret|hidden|robots|966500/);
});

test.each([
  ['a turned off setting', contactForm, false],
  ['no email', '<form><input name="name" value="Sara"></form>', true],
  ['a wrong email', '<form><input type="email" value="sara"></form>', true],
  [
    'a password to sign in',
    '<form><input type="email" value="a@b.example"><input type="password" value="x"></form>',
    true,
  ],
  [
    'a payment card in an address group',
    '<form><input type="email" value="a@b.example"><input autocomplete="billing cc-number"></form>',
    true,
  ],
  [
    'a payment card in capitals',
    '<form><input type="email" value="a@b.example"><input name="CardNumber"></form>',
    true,
  ],
  [
    'a payment card',
    '<form><input type="email" value="a@b.example"><input autocomplete="cc-number"></form>',
    true,
  ],
])('leaves a form alone with %s', (_reason, html, readsForms) => {
  const { requests, submit } = openVisitedPage({ html, readsForms });
  submit();
  expect(requests).toHaveLength(1);
});

test('reads a sign-up form without its new password', () => {
  const { bodies, submit } = openVisitedPage({
    html: '<form><input type="email" value="a@b.example"><input type="password" autocomplete="new-password" value="hunter2"></form>',
    readsForms: true,
  });
  submit();
  expect(bodies()).toHaveLength(2);
  expect(bodies()[1]).not.toContain('hunter2');
});

test('the same code twice on a page counts once', () => {
  const { requests, run } = openVisitedPage();
  run();
  expect(requests).toHaveLength(1);
});

test('never throws into the page', () => {
  const { window } = openVisitedPage({
    prepare: (opened) => {
      set(opened, 'fetch', () => {
        throw new Error('Blocked by the security policy');
      });
    },
  });
  expect(() => {
    window.swiftwing.identify(null);
    window.swiftwing.identify({ email: 7 });
    window.swiftwing.allow();
    window.swiftwing.stop();
  }).not.toThrow();
});
