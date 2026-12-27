import { expect, test } from 'vitest';
import { readPageFrame } from './read-page-frame.ts';

const shell = { pathname: '/', handle: undefined };
const lists = { pathname: '/lists', handle: {} };

test('names the deepest page', () => {
  expect(readPageFrame([shell, lists])).toEqual({ hidesPhoneTabs: false, pathname: '/lists' });
});

test('stays on the parent while a dialog is open over it', () => {
  const dialog = { pathname: '/lists/import', handle: { isOverlay: true } };

  expect(readPageFrame([shell, lists, dialog]).pathname).toBe('/lists');
});

test('hides the phone tabs when a page asks for it', () => {
  const builder = { pathname: '/lists/new', handle: { hidesPhoneTabs: true } };

  expect(readPageFrame([shell, builder]).hidesPhoneTabs).toBe(true);
});

test('ignores a handle of another shape', () => {
  const page = { pathname: '/ads', handle: { hidesPhoneTabs: 'yes' } };

  expect(readPageFrame([shell, page])).toEqual({ hidesPhoneTabs: false, pathname: '/ads' });
});
