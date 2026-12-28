import { expect, test } from 'vitest';
import { readWebsiteForm } from './read-website-form.ts';

function write(entries: [string, string][]) {
  const form = new FormData();
  for (const [name, value] of entries) {
    form.append(name, value);
  }
  return form;
}

test('a form becomes the change of a website', () => {
  const form = write([
    ['consent', 'wait'],
    ['readsForms', 'on'],
    ['quietPaths', 'careers'],
    ['quietPaths', '/app/'],
    ['officeAddresses', '81.2.69.142'],
    ['officeAddresses', '10.0.0.0/8'],
  ]);
  expect(readWebsiteForm(form)).toEqual({
    change: {
      consent: 'wait',
      readsForms: true,
      quietPaths: ['/careers', '/app'],
      officeAddresses: ['81.2.69.142', '10.0.0.0/8'],
    },
  });
});

test('empty lists and an unchecked box are part of the change', () => {
  expect(readWebsiteForm(write([['consent', 'always']]))).toEqual({
    change: { consent: 'always', readsForms: false, quietPaths: [], officeAddresses: [] },
  });
});

test('each wrong text is named at its own field', () => {
  const form = write([
    ['consent', 'always'],
    ['quietPaths', '/'],
    ['officeAddresses', 'office'],
  ]);
  expect(readWebsiteForm(form)).toEqual({
    errors: {
      quietPaths: '“/” is not the start of a page address, like /careers.',
      officeAddresses: '“office” is not an IP address, like 81.2.69.142.',
    },
  });
});
