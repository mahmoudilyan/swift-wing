import { fireEvent, screen } from '@testing-library/react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { expect, test, vi } from 'vitest';
import { renderUi } from '../tests/render-ui.tsx';
import { Button } from './button.tsx';
import { Dialog } from './dialog.tsx';
import { TextField } from './text-field.tsx';

function DialogWithOpener({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <Button
        onClick={() => {
          setIsOpen(true);
        }}
      >
        New list
      </Button>
      <Dialog
        isOpen={isOpen}
        onClose={() => {
          setIsOpen(false);
        }}
        title="Name your list"
        actions={
          <>
            <Button>Cancel</Button>
            <Button variant="primary">Create</Button>
          </>
        }
      >
        {children}
      </Dialog>
    </>
  );
}

function openDialog(children: ReactNode) {
  renderUi(<DialogWithOpener>{children}</DialogWithOpener>);
  const opener = screen.getByRole('button', { name: 'New list' });
  opener.focus();
  fireEvent.click(opener);
  return opener;
}

test('focus starts on the first field and returns to the opener', () => {
  const opener = openDialog(<TextField label="Name" />);
  expect(screen.getByRole('dialog', { name: 'Name your list' }).isConnected).toBe(true);
  expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Name' }));

  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Name' }), { key: 'Escape' });

  expect(screen.queryByRole('dialog')).toBe(null);
  expect(document.activeElement).toBe(opener);
});

test('focus starts on the main action when there is no field', () => {
  openDialog('Its leads are deleted too.');

  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Create' }));
});

test('the cross closes a dialog, pressing outside does not', () => {
  openDialog(<TextField label="Name" />);
  const overlay = document.querySelector('.mantine-Modal-overlay');
  const inner = document.querySelector('.mantine-Modal-inner');

  for (const outside of [overlay, inner]) {
    if (outside === null) {
      throw new Error('The dialog has no backdrop');
    }
    fireEvent.mouseDown(outside);
    fireEvent.click(outside);
  }
  expect(screen.getByRole('dialog').isConnected).toBe(true);

  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog')).toBe(null);
});

test('a busy dialog stays open', () => {
  const close = vi.fn();
  renderUi(
    <Dialog isOpen isBusy onClose={close} title="Importing" note="Do not close this tab.">
      <TextField label="Name" />
    </Dialog>,
  );

  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Name' }), { key: 'Escape' });
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));

  expect(close).not.toHaveBeenCalled();
});

test('focus can start on the title', () => {
  renderUi(
    <Dialog
      isOpen
      onClose={vi.fn()}
      title="Import a CSV"
      startsAt="title"
      actions={<Button>Cancel</Button>}
    >
      <TextField label="Name" />
    </Dialog>,
  );
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Import a CSV' }));
});
