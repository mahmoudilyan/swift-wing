import { fireEvent, screen, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { readText, renderUi } from '../tests/render-ui.tsx';
import { Button } from './button.tsx';
import { CrumbLink } from './crumb-link.tsx';
import { LandingSheet, LandingSheetRow } from './landing-sheet-row.tsx';
import { PageBar } from './page-bar.tsx';
import { PhoneAction } from './phone-action.tsx';
import { PhoneRow, PhoneRows } from './phone-row.tsx';
import { ProviderCard } from './provider-card.tsx';
import { RunEvent } from './run-event.tsx';
import { SettingPart } from './setting-part.tsx';
import { StatusBadge } from './status-badge.tsx';
import { ViewBar } from './view-bar.tsx';

test('a page has one title that can take focus, and a way back', () => {
  renderUi(
    <PageBar
      title="Spring outbound"
      count="120 leads"
      parent={<CrumbLink href="/lists">Lists</CrumbLink>}
      actions={<Button>Import leads</Button>}
    />,
  );

  const title = screen.getByRole('heading', { level: 1, name: 'Spring outbound' });
  title.focus();
  expect(document.activeElement).toBe(title);
  expect(screen.getByRole('link', { name: 'Lists' }).getAttribute('href')).toBe('/lists');
});

test('a page can have another title and a way back on phones, in one heading', () => {
  renderUi(
    <PageBar
      title="Settings"
      phoneTitle="Workspace settings"
      phoneParent={<CrumbLink href="/more">More</CrumbLink>}
    />,
  );

  const spans = screen.getByRole('heading', { level: 1 }).querySelectorAll('span');
  expect(Array.from(spans, ({ textContent }) => textContent)).toEqual([
    'Settings',
    'Workspace settings',
  ]);
  expect(screen.getByRole('link', { name: 'More' }).getAttribute('href')).toBe('/more');
});

test('a settings part is a region named by its title', () => {
  renderUi(
    <SettingPart title="Limits" note="A run pauses before it would go over.">
      <Button>Save changes</Button>
    </SettingPart>,
  );

  const part = screen.getByRole('region', { name: 'Limits' });
  expect(within(part).getByRole('button', { name: 'Save changes' }).isConnected).toBe(true);
});

test('phone rows are a list of links', () => {
  renderUi(
    <PhoneRows label="Lists">
      <PhoneRow
        href="/lists/1"
        title="Spring outbound"
        note="120 leads"
        state={<StatusBadge status="done" />}
      />
      <PhoneRow component="button" title="Ines Falk" />
    </PhoneRows>,
  );

  const list = screen.getByRole('list', { name: 'Lists' });
  expect(within(list).getAllByRole('listitem')).toHaveLength(2);
  expect(within(list).getByRole('link').textContent).toBe('Spring outbound120 leadsFinished');
  expect(within(list).getByRole('button', { name: 'Ines Falk' }).getAttribute('type')).toBe(
    'button',
  );
});

test('bars show only the parts they are given', () => {
  renderUi(
    <>
      <ViewBar note="3 of 7 lists">Filters</ViewBar>
      <PhoneAction name="1,864 people match" value="500 credits">
        <Button>Add 500 people</Button>
      </PhoneAction>
      <PhoneAction>
        <Button>Save</Button>
      </PhoneAction>
    </>,
  );

  expect(readText()).toBe('Filters3 of 7 lists1,864 people match500 creditsAdd 500 peopleSave');
});

test('the landing sheet is a real table', () => {
  renderUi(
    <>
      <LandingSheet label="Example run">
        <LandingSheetRow number={1} company="Cinder Park" domain="cinderpark.com" cost="$0.03" />
      </LandingSheet>
      <ProviderCard name="Mailfinch" price="$0.03" answer="Not called" result="skipped" />
      <RunEvent time="02:14:05" label="Timed out" state="failed" />
    </>,
  );

  const table = screen.getByRole('table', { name: 'Example run' });
  expect(within(table).getAllByRole('columnheader')).toHaveLength(5);
  expect(within(table).getByRole('rowheader', { name: 'Cinder Park' }).isConnected).toBe(true);
  expect(screen.getByText('Not called').isConnected).toBe(true);
  expect(screen.getByText('Timed out').isConnected).toBe(true);
});

test('a title that can be renamed is a button inside the heading', () => {
  const rename = vi.fn();
  renderUi(<PageBar title="Enrich new leads" onPressTitle={rename} />);
  const title = screen.getByRole('heading', { level: 1, name: /Enrich new leads/ });
  fireEvent.click(within(title).getByRole('button', { name: 'Enrich new leads' }));
  expect(rename).toHaveBeenCalledOnce();
});
