import { fireEvent, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, test, vi } from 'vitest';
import { renderUi } from '../tests/render-ui.tsx';
import { Button } from './button.tsx';
import { Chip } from './chip.tsx';
import { Menu } from './menu.ts';
import { PhoneRule } from './phone-rule.tsx';
import { PanelRule, RuleGroup, RuleLine } from './rule-row.tsx';
import { PanelSection, SidePanel } from './side-panel.tsx';
import { StepFork } from './step-fork.tsx';
import { NewStepSlot, StepLink, WorkflowStep } from './workflow-step.tsx';

function PanelWithOpener() {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <Button
        onClick={() => {
          setIsOpen(true);
        }}
      >
        Open
      </Button>
      {isOpen && (
        <SidePanel
          title="Work email"
          note="Judith Whitlock"
          onClose={() => {
            setIsOpen(false);
          }}
        >
          <PanelSection title="Lookups">None yet</PanelSection>
        </SidePanel>
      )}
    </>
  );
}

test('a side panel takes focus and gives it back on Escape', () => {
  renderUi(<PanelWithOpener />);
  const opener = screen.getByRole('button', { name: 'Open' });
  opener.focus();
  fireEvent.click(opener);

  const title = screen.getByRole('heading', { level: 2, name: 'Work email' });
  expect(screen.getByRole('complementary', { name: 'Work email' }).isConnected).toBe(true);
  expect(screen.getByRole('region', { name: 'Lookups' }).isConnected).toBe(true);
  expect(document.activeElement).toBe(title);

  fireEvent.keyDown(title, { key: 'Escape' });

  expect(screen.queryByRole('complementary')).toBe(null);
  expect(document.activeElement).toBe(opener);
});

test('Escape outside a side panel leaves it open', () => {
  renderUi(<PanelWithOpener />);
  const opener = screen.getByRole('button', { name: 'Open' });
  fireEvent.click(opener);

  fireEvent.keyDown(opener, { key: 'Escape' });
  expect(screen.getByRole('complementary').isConnected).toBe(true);

  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('complementary')).toBe(null);
});

test('Tab stays inside a side panel that covers the page', () => {
  renderUi(<PanelWithOpener />);
  fireEvent.click(screen.getByRole('button', { name: 'Open' }));
  const panel = screen.getByRole('complementary');
  const [start, end] = panel.querySelectorAll<HTMLElement>('[data-panel-edge]');

  end?.focus();
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2 }));

  start?.focus();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close' }));
});

test('a menu opens from its button and runs an item', async () => {
  const remove = vi.fn();
  renderUi(
    <Menu>
      <Menu.Target>
        <Button hasMenu>Actions</Button>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item data-danger onClick={remove}>
          Delete
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>,
  );
  const button = screen.getByRole('button', { name: 'Actions' });
  expect(button.getAttribute('aria-haspopup')).toBe('menu');

  fireEvent.click(button);
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));

  expect(remove).toHaveBeenCalledOnce();
});

test('query rules can be added and removed', () => {
  const add = vi.fn();
  const remove = vi.fn();
  const { rerender } = renderUi(
    <RuleGroup joiner="and" match="any" onAdd={add}>
      <RuleLine
        joiner="Where"
        field="Job title"
        operator="is any of"
        value={<Chip>Plant manager</Chip>}
        onRemove={remove}
        removeLabel="Remove the job title rule"
      />
    </RuleGroup>,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Remove the job title rule' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add rule' }));
  expect(remove).toHaveBeenCalledOnce();
  expect(add).toHaveBeenCalledOnce();

  rerender(
    <RuleGroup joiner="and" match="any" onAdd={add} isFull>
      <PanelRule field="Work email" operator="is" value="Verified" />
    </RuleGroup>,
  );
  expect(screen.getByRole('button', { name: 'Add rule' }).hasAttribute('disabled')).toBe(true);
});

test('a rule shows its problem, and a press on its box starts typing', () => {
  const line = {
    joiner: 'Where',
    field: 'Job title',
    operator: 'is any of',
    onRemove: vi.fn(),
    removeLabel: 'Take out Job title',
  };
  const { container, rerender } = renderUi(
    <RuleLine
      {...line}
      value={<input aria-label="Values" />}
      isFailed
      message={<p>Add at least one value.</p>}
    />,
  );
  const box = container.querySelector('[data-failed]');

  fireEvent.click(box ?? container);
  expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Values' }));
  expect(screen.getByText('Add at least one value.')).toBeTruthy();

  rerender(<RuleLine {...line} value={null} />);
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(container.querySelector('[data-failed]')).toBeNull();
});

test('a rule on a phone says why nobody matches it', () => {
  renderUi(<PhoneRule subject="Country is any of" values="Austria" problem="Leaves nobody" />);

  expect(screen.getByRole('button', { name: /Leaves nobody/ })).toBeTruthy();
});

test('workflow steps open, and new ones can be added between them', () => {
  const open = vi.fn();
  const add = vi.fn();
  const choose = vi.fn();
  renderUi(
    <>
      <WorkflowStep
        icon="mail"
        name="Find work email"
        note="Up to 9 credits a lead"
        count="120"
        state="selected"
        onOpen={open}
      />
      <StepLink onAdd={add} />
      <StepFork yes={{ word: 'Yes', count: '104' }} no={{ word: 'No' }} />
      <StepLink />
      <NewStepSlot onChoose={choose} />
    </>,
  );

  const step = screen.getByRole('button', { name: /Find work email/ });
  expect(step.getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(step);
  fireEvent.click(screen.getByRole('button', { name: 'Add a step here' }));
  fireEvent.click(screen.getByRole('button', { name: 'New step' }));

  expect(open).toHaveBeenCalledOnce();
  expect(add).toHaveBeenCalledOnce();
  expect(choose).toHaveBeenCalledOnce();
  expect(screen.getByText('104').isConnected).toBe(true);
});
