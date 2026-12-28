import { fireEvent, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { renderUi } from '../tests/render-ui.tsx';
import { Button } from './button.tsx';
import { IconButton } from './icon-button.tsx';
import { LandingButton } from './landing-button.tsx';
import { NavItem } from './nav-item.tsx';
import { PhoneRule } from './phone-rule.tsx';
import { PhoneTab } from './phone-tab.tsx';
import { TabLink, TabLinks } from './tab-links.tsx';

test('a button does not submit its form unless asked to', () => {
  renderUi(
    <>
      <Button>Filter</Button>
      <Button type="submit">Save changes</Button>
    </>,
  );

  expect(screen.getByRole('button', { name: 'Filter' }).getAttribute('type')).toBe('button');
  expect(screen.getByRole('button', { name: 'Save changes' }).getAttribute('type')).toBe('submit');
});

test('a busy button keeps focus and ignores presses', () => {
  const press = vi.fn();
  const submit = vi.fn();
  renderUi(
    <form onSubmit={submit}>
      <Button isBusy type="submit" icon="import" onClick={press}>
        Importing
      </Button>
    </form>,
  );
  const button = screen.getByRole('button', { name: 'Importing' });

  button.focus();
  fireEvent.click(button);

  expect(press).not.toHaveBeenCalled();
  expect(submit).not.toHaveBeenCalled();
  expect(button.getAttribute('aria-disabled')).toBe('true');
  expect(document.activeElement).toBe(button);
});

test('a disabled button is disabled for everyone', () => {
  const press = vi.fn();
  renderUi(
    <Button disabled onClick={press}>
      Run enrichment
    </Button>,
  );
  const button = screen.getByRole('button', { name: 'Run enrichment' });

  fireEvent.click(button);

  expect(press).not.toHaveBeenCalled();
  expect(button.hasAttribute('disabled')).toBe(true);
});

test('a disabled link button goes nowhere', () => {
  const press = vi.fn();
  renderUi(
    <>
      <Button component="a" href="/lists" disabled onClick={press}>
        Buy credits
      </Button>
      <IconButton component="a" href="/lists" disabled onClick={press} icon="plus" label="Add" />
    </>,
  );

  for (const name of ['Buy credits', 'Add']) {
    const link = screen.getByRole('link', { name });
    expect(fireEvent.click(link)).toBe(false);
    expect(link.getAttribute('aria-disabled')).toBe('true');
  }
  expect(press).not.toHaveBeenCalled();
});

test('a main button uses the larger phone size unless told otherwise', () => {
  renderUi(
    <>
      <Button variant="primary">Main</Button>
      <Button>Other</Button>
      <Button size="form">Form</Button>
    </>,
  );

  expect(screen.getByRole('button', { name: 'Main' }).getAttribute('data-size')).toBe('action');
  expect(screen.getByRole('button', { name: 'Other' }).getAttribute('data-size')).toBe('control');
  expect(screen.getByRole('button', { name: 'Form' }).getAttribute('data-size')).toBe('form');
});

test('an icon button is named by its label', () => {
  const press = vi.fn();
  renderUi(<IconButton icon="plus" label="New list" size="phone" onClick={press} />);

  fireEvent.click(screen.getByRole('button', { name: 'New list' }));

  expect(press).toHaveBeenCalledOnce();
});

test('the name of an icon button stays while the pointer is on it', async () => {
  renderUi(<IconButton icon="cross" label="Clear search" />);
  fireEvent.mouseEnter(screen.getByRole('button'));

  const name = await screen.findByText('Clear search');
  expect(name.getAttribute('role')).toBe('tooltip');
  expect(name.hasAttribute('data-interactive')).toBe(true);
});

test('links render as the component they are given', () => {
  renderUi(
    <>
      <LandingButton href="/sign-up">Start enriching</LandingButton>
      <NavItem icon="account" component="button" aria-expanded>
        Account
      </NavItem>
      <PhoneRule subject="Job title is any of" values="Plant manager" />
    </>,
  );

  expect(screen.getByRole('link', { name: 'Start enriching' }).getAttribute('href')).toBe(
    '/sign-up',
  );
  expect(screen.getByRole('button', { name: 'Account' }).getAttribute('type')).toBe('button');
  expect(
    screen.getByRole('button', { name: /Job title is any of\s*Plant manager/ }).isConnected,
  ).toBe(true);
});

test('navigation marks the current page only', () => {
  renderUi(
    <>
      <NavItem icon="lists" href="/lists" isCurrent>
        Lists
      </NavItem>
      <NavItem icon="ads" href="/ads">
        Ads
      </NavItem>
      <PhoneTab icon="history" href="/runs" isCurrent>
        Runs
      </PhoneTab>
      <TabLinks label="Settings">
        <TabLink href="/settings" isCurrent>
          Workspace
        </TabLink>
        <TabLink href="/settings/plan" isCurrent={false}>
          Plan
        </TabLink>
      </TabLinks>
    </>,
  );

  const current = screen.getAllByRole('link', { current: 'page' });
  expect(current.map((link) => link.textContent)).toEqual(['Lists', 'Runs', 'Workspace']);
  expect(screen.getByRole('navigation', { name: 'Settings' }).isConnected).toBe(true);
});

test('a disabled button can keep its focus, so that its reason can be read', () => {
  const press = vi.fn();
  renderUi(
    <Button disabled staysFocusable aria-describedby="reason" onClick={press}>
      Connect
    </Button>,
  );

  const button = screen.getByRole('button', { name: 'Connect' });
  button.focus();
  fireEvent.click(button);

  expect(press).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(button);
  expect(button.hasAttribute('disabled')).toBe(false);
  expect(button.getAttribute('aria-disabled')).toBe('true');
});
