import type { Site } from '@swift-wing/shared';
import { SwiftwingProvider } from '@swift-wing/ui';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createRoutesStub } from 'react-router';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { newSiteExample, siteExample, writeCheck } from '../../tests/site-example.ts';
import { CheckPart } from './check-part.tsx';
import { CodePart } from './install-parts.tsx';
import { SiteListPart } from './site-list-part.tsx';
import { WebsiteSettings } from './website-settings.tsx';

const moments = { now: new Date('2026-12-28T12:00:00.000Z'), timeZone: 'UTC' };
const appUrl = 'https://app.swiftwing.example';
const writeText = vi.fn<(text: string) => Promise<void>>();

beforeAll(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
});

beforeEach(() => {
  writeText.mockReset().mockResolvedValue();
});

afterEach(cleanup);

function show(children: ReactNode) {
  const sent: FormData[] = [];
  const Stub = createRoutesStub([
    {
      path: '*',
      Component: () => <SwiftwingProvider>{children}</SwiftwingProvider>,
      action: async ({ request }) => {
        sent.push(await request.formData());
        return null;
      },
    },
  ]);
  render(<Stub initialEntries={['/settings/website-script']} />);
  return sent;
}

function showCheck(site: Site | null, isChecking = false) {
  show(<CheckPart site={site} origin={appUrl} moments={moments} isChecking={isChecking} />);
}

function listRows() {
  return within(screen.getByRole('list', { name: 'What the check looks at' })).getAllByRole(
    'listitem',
  );
}

test('without a website there is nothing to copy or check', () => {
  show(
    <>
      <CodePart site={null} place={null} />
      <CheckPart site={null} origin={appUrl} moments={moments} isChecking={false} />
    </>,
  );
  expect(screen.getByRole('button', { name: 'Copy' })).toHaveProperty('disabled', true);
  expect(screen.getByRole('button', { name: 'Check the site' })).toHaveProperty('disabled', true);
  expect(screen.queryByRole('link', { name: 'Open the site' })).toBeNull();
  expect(screen.getByText('Name your website first.')).toBeDefined();
});

test('the code is one line with one button to copy it', async () => {
  const place = { appUrl, publicKey: siteExample.publicKey };
  show(<CodePart site={siteExample} place={place} />);
  expect(screen.queryAllByRole('radio')).toEqual([]);
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(screen.queryByRole('list')).toBeNull();
  expect(screen.getAllByRole('button').map(({ textContent }) => textContent)).toEqual(['Copy']);
  fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
  await waitFor(() => {
    expect(writeText).toHaveBeenCalledWith(
      `<script async src="${appUrl}/signals.js?site=${siteExample.publicKey}"></script>`,
    );
  });
});

test('the first row turns while the site is checked', () => {
  showCheck(newSiteExample, true);
  const [first, second] = listRows();
  expect(within(first ?? document.body).getByRole('img', { name: 'Checking' })).toBeDefined();
  expect(within(second ?? document.body).getByRole('img', { name: 'Waiting' })).toBeDefined();
  expect(
    screen.getByRole('button', { name: 'Checking' }).getAttribute('aria-disabled'),
  ).not.toBeNull();
});

test('the page promises an email only when one is sent', () => {
  const check = (site: Site, isChecking: boolean, emailsFirstVisit: boolean) => {
    show(<CheckPart {...{ emailsFirstVisit, isChecking, moments, origin: appUrl, site }} />);
    const words = screen.getByRole('status').textContent;
    cleanup();
    return words;
  };
  const leave = 'You can leave this page.';
  const byEmail = 'An email tells you when the first visit comes in.';
  const byItself = 'The first visit shows up here by itself.';
  expect(check(newSiteExample, false, true)).toBe(byEmail);
  expect(check(newSiteExample, true, true)).toBe(`${leave} ${byEmail}`);
  expect(check(newSiteExample, false, false)).toBe(byItself);
  expect(check(newSiteExample, true, false)).toBe(`${leave} ${byItself}`);
  expect(check(siteExample, true, true)).toBe(leave);
});

test('a failed row opens its help and stops the rows below', () => {
  showCheck({ ...newSiteExample, check: writeCheck('load', 'script_blocked') });
  expect(screen.getByText("The browser can't load it")).toBeDefined();
  expect(
    screen.getByText(`Ask your developer to allow ${appUrl} in script-src and connect-src.`),
  ).toBeDefined();
  expect(screen.getByText('Not checked, because one above failed')).toBeDefined();
  expect(screen.getByText('Last checked just now.')).toBeDefined();
  expect(screen.getByRole('button', { name: 'Check again' })).toBeDefined();
});

test('a check that waits for a visit offers to make one', () => {
  showCheck({ ...newSiteExample, check: writeCheck(null) });
  expect(screen.getByRole('link', { name: 'Open the site' }).getAttribute('href')).toBe(
    'https://docs.kestrelrobotics.example',
  );
});

test('a visit is the proof, whatever the check said', () => {
  showCheck({ ...siteExample, check: writeCheck(null) });
  expect(screen.getByText('A visit came in')).toBeDefined();
  expect(screen.queryByRole('link', { name: 'Open the site' })).toBeNull();
});

function showList(change: Partial<Site> = {}, isAdmin = true) {
  show(
    <SiteListPart
      checkFormId="check"
      isAdmin={isAdmin}
      moments={moments}
      sites={[{ ...siteExample, ...change }, newSiteExample]}
    />,
  );
}

test('the list says which website is live and which waits', () => {
  showList({ check: writeCheck(null) });
  expect(screen.getByText('Live. Last visit 2 minutes ago, 1,204 in 30 days')).toBeDefined();
  expect(screen.getByText('No visit yet. Added on 23 December')).toBeDefined();
  expect(
    screen
      .getByRole('button', { name: 'Check again: kestrelrobotics.example' })
      .getAttribute('formaction'),
  ).toBe(`/settings/website-script/${siteExample.id}`);
  expect(
    screen.getByRole('button', { name: 'Check now: docs.kestrelrobotics.example' }),
  ).toBeDefined();
  expect(screen.getByRole('link', { name: 'Add website' })).toBeDefined();
});

test('a silent or a full website says what to do, and a member cannot add one', () => {
  showList({ lastVisitAt: '2026-12-26T09:00:00.000Z' }, false);
  expect(screen.getByText(/^No visits for 51 hours/)).toBeDefined();
  expect(screen.getByText(/^Was the site changed\?/)).toBeDefined();
  expect(screen.queryByRole('link', { name: 'Add website' })).toBeNull();
  cleanup();
  showList({ isFull: true });
  expect(screen.getByText(/reached 100,000 events this month/)).toBeDefined();
});

function addText(name: string, value: string) {
  const field = screen.getByLabelText(name, { selector: 'input' });
  field.focus();
  fireEvent.change(field, { target: { value } });
  fireEvent.keyDown(field, { key: 'Enter' });
}

function showSettings(change: Partial<Site> = {}, isAdmin = true) {
  return show(
    <>
      <WebsiteSettings
        appUrl={appUrl}
        formId="settings"
        isAdmin={isAdmin}
        moments={moments}
        serverErrors={undefined}
        site={{ ...siteExample, ...change }}
      />
      <button type="submit" form="settings">
        Save
      </button>
    </>,
  );
}

test('saving sends what the website sees and whom it leaves alone', async () => {
  const sent = showSettings();
  fireEvent.click(screen.getByRole('checkbox', { name: /The work email in a form/ }));
  addText('Visits to these pages', 'legal/');
  expect(screen.getByText('/legal and below')).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => {
    expect(sent).toHaveLength(1);
  });
  const [form] = sent;
  expect(form?.get('siteId')).toBe(siteExample.id);
  expect(form?.has('readsForms')).toBe(false);
  expect(form?.get('consent')).toBe('always');
  expect(form?.getAll('quietPaths')).toEqual(['/careers', '/app', '/legal']);
  expect(form?.getAll('officeAddresses')).toEqual(['81.2.69.142']);
});

test('a wrong office address stays on the page with its reason', () => {
  const sent = showSettings({ officeAddresses: [] });
  addText('Your own office', 'head office');
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(screen.getByText('“head office” is not an IP address, like 81.2.69.142.')).toBeDefined();
  expect(sent).toHaveLength(0);
});

test('a site that waits shows the code for its banner', () => {
  showSettings();
  expect(screen.queryByRole('group', { name: 'Code for somebody who says yes' })).toBeNull();
  cleanup();
  showSettings({ consent: 'wait' });
  expect(
    screen.getByRole('group', { name: 'Code for somebody who says yes' }).textContent,
  ).toContain('window.swiftwing?.allow();');
  expect(screen.getByRole('group', { name: 'Code for somebody who says no' })).toBeDefined();
});

test('a member reads everything and changes nothing', () => {
  showSettings({}, false);
  expect(screen.getByRole('checkbox', { name: /The work email in a form/ })).toHaveProperty(
    'disabled',
    true,
  );
  expect(screen.queryByRole('link', { name: 'Remove website' })).toBeNull();
  expect(screen.getByText('Only an admin of this workspace can change this.')).toBeDefined();
});

test('another domain with the code is counted and can be added', () => {
  showSettings({
    otherHosts: [{ host: 'shop.example', count: 12, lastSeenAt: '2026-12-28T10:00:00.000Z' }],
  });
  expect(screen.getByText('Left out 12 times. Last seen: 2 hours ago')).toBeDefined();
  expect(screen.getByRole('link', { name: 'Add website: shop.example' }).getAttribute('href')).toBe(
    '/settings/website-script/new?address=shop.example',
  );
});

test('the privacy text is copied in the language that is shown', async () => {
  showSettings();
  fireEvent.click(screen.getByRole('radio', { name: 'العربية' }));
  const text = screen.getByRole('textbox', { name: 'Text for your privacy page' });
  expect(text.closest('[dir]')?.getAttribute('dir')).toBe('rtl');
  fireEvent.click(screen.getByRole('button', { name: 'Copy the text' }));
  await waitFor(() => {
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('نستخدم Swiftwing'));
  });
  expect(await screen.findByText('Copied.')).toBeDefined();
});

test('a browser that refuses to copy says so', async () => {
  writeText.mockRejectedValue(new Error('refused'));
  showSettings();
  fireEvent.click(screen.getByRole('button', { name: 'Copy the text' }));
  expect(await screen.findByText('Your browser did not let us copy.')).toBeDefined();
});
