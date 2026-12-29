import { isPageBelow, isPrivatePage } from '@swift-wing/shared';
import type { CollectedEvent, SiteScriptSettings } from '@swift-wing/shared';
import { readForm } from './read-form.ts';
import { createId, createVisitor } from './visitor.ts';

export type SiteScriptOptions = SiteScriptSettings & { publicKey: string; collectUrl: string };

const campaignParts = /\butm_[a-z_]+=(?![^&]*(?:@|%40))[^&]*/g;
const titleDelayMs = 100;
const longestText = 500;
const longestSeconds = 3600;
const ownMachine = /^(?:localhost|127\.|0\.0\.0\.0|\[::1)|\.localhost$/;

function isTrue(owner: object, name: string) {
  return Reflect.get(owner, name) === true;
}

function mustStaySilent() {
  return (
    !location.protocol.startsWith('http') ||
    ownMachine.test(location.hostname) ||
    isTrue(navigator, 'globalPrivacyControl') ||
    navigator.doNotTrack === '1' ||
    navigator.webdriver
  );
}

function quietly<Input extends unknown[]>(work: (...input: Input) => void) {
  return (...input: Input) => {
    try {
      work(...input);
    } catch {
      return;
    }
  };
}

function listen(target: EventTarget, name: string, work: (event: Event) => void) {
  target.addEventListener(name, quietly(work), true);
}

function isHidden() {
  return document.visibilityState === 'hidden';
}

function readPath(rest: readonly string[] = []) {
  return `${location.pathname}?${rest.join('&')}`.slice(0, longestText);
}

function openScript({ collectUrl, consent, publicKey, quietPaths, readsForms }: SiteScriptOptions) {
  const isSilent = mustStaySilent();
  const visitor = createVisitor();
  let isAllowed = false;
  let page = '';
  let seenMs = 0;
  let startedAt = 0;
  let sentSeconds = 0;
  let pathname = '';
  let email = '';
  let timer: ReturnType<typeof setTimeout> | undefined;

  function send(event: CollectedEvent) {
    const message = { key: publicKey, visitor: visitor.read(), events: [event] };
    fetch(collectUrl, {
      method: 'POST',
      body: JSON.stringify(message),
      keepalive: true,
      credentials: 'omit',
    }).catch(() => undefined);
  }

  function isLeftOut() {
    return (
      !isAllowed ||
      isPrivatePage(pathname) ||
      quietPaths.some((quiet) => isPageBelow(pathname, quiet))
    );
  }

  function leave() {
    const now = performance.now();
    seenMs += startedAt === 0 ? 0 : now - startedAt;
    startedAt = isHidden() ? 0 : now;
    const seconds = Math.min(longestSeconds, Math.round(seenMs / 1000));
    if (page !== '' && seconds > sentSeconds) {
      sentSeconds = seconds;
      send({ id: page, kind: 'leave', seconds });
    }
  }

  function open() {
    if (isHidden()) {
      return;
    }
    leave();
    page = '';
    pathname = location.pathname;
    if (isLeftOut()) {
      return;
    }
    page = createId();
    seenMs = 0;
    sentSeconds = 0;
    send({
      ...{ id: page, kind: 'page', at: new Date().toISOString() },
      path: readPath(location.search.match(campaignParts) ?? []),
      title: document.title.slice(0, 300),
      referrer: document.referrer.split('/', 3).join('/').slice(0, longestText),
    });
  }

  function move() {
    if (location.pathname !== pathname) {
      clearTimeout(timer);
      timer = setTimeout(quietly(open), titleDelayMs);
    }
  }

  function sendEmail() {
    if (isAllowed && email !== '') {
      send({ id: createId(), kind: 'identify', email });
      email = '';
    }
  }

  function readSentForm({ target }: Event) {
    pathname = location.pathname;
    const found = target instanceof HTMLFormElement && !isLeftOut() ? readForm(target) : undefined;
    if (found !== undefined) {
      send({ id: createId(), kind: 'form', path: readPath(), ...found });
    }
  }

  function allow() {
    if (!isAllowed && !isSilent) {
      isAllowed = true;
      pathname = '';
      open();
      sendEmail();
    }
  }

  Object.assign(window, {
    swiftwing: {
      allow: quietly(allow),
      identify: quietly((person: { email: string }) => {
        email = person.email.trim();
        sendEmail();
      }),
      stop: quietly(() => {
        isAllowed = false;
        page = '';
        visitor.forget();
      }),
    },
  });
  for (const name of ['pushState', 'replaceState'] as const) {
    const change = history[name].bind(history);
    history[name] = (...input) => {
      change(...input);
      quietly(move)();
    };
  }
  listen(window, 'popstate', move);
  listen(window, 'pagehide', leave);
  listen(window, 'pageshow', (event) => {
    if (isTrue(event, 'persisted')) {
      open();
    }
  });
  listen(document, 'visibilitychange', () => {
    leave();
    move();
  });
  if (readsForms) {
    listen(document, 'submit', readSentForm);
  }
  if (consent === 'always' || isTrue(window, 'swiftwingAllowed')) {
    allow();
  }
}

export const startSiteScript = quietly((options: SiteScriptOptions) => {
  if (!('swiftwing' in window)) {
    openScript(options);
  }
});
