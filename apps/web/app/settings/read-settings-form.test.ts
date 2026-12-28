import { expect, test } from 'vitest';
import { readSettingsForm } from './read-settings-form.ts';

function createForm(values: Record<string, string>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(values)) {
    form.set(name, value);
  }
  return form;
}

const workspace = { hasWorkspace: 'true', name: ' Kestrel ', runLimit: '300', leadLimit: '20' };

test('reads limits as micros, and every email that is not chosen as off', () => {
  expect(
    readSettingsForm(createForm({ ...workspace, hasEmails: 'true', runPaused: 'on' })),
  ).toEqual({
    change: {
      workspace: { name: 'Kestrel', runLimitMicros: 300_000, leadLimitMicros: 20_000 },
      emails: {
        runFinished: false,
        runPaused: true,
        failure: false,
        lowCredits: false,
        firstVisit: false,
      },
    },
  });
});

test('an empty limit for one lead means no limit', () => {
  expect(readSettingsForm(createForm({ ...workspace, leadLimit: '' })).change?.workspace).toEqual({
    name: 'Kestrel',
    runLimitMicros: 300_000,
    leadLimitMicros: null,
  });
});

test('a member sends only the emails', () => {
  expect(readSettingsForm(createForm({ hasEmails: 'true', name: 'Taken over' })).change).toEqual({
    emails: {
      runFinished: false,
      runPaused: false,
      failure: false,
      lowCredits: false,
      firstVisit: false,
    },
  });
});

test.each(['', '0', '1.5', 'abc', '1000001'])('refuses "%s" as the limit for one run', (limit) => {
  expect(readSettingsForm(createForm({ ...workspace, runLimit: limit })).errors).toEqual({
    runLimit: 'Enter a whole number from 1 to 1,000,000.',
  });
});

test.each(['0', '1.5', '10001'])('refuses "%s" as the limit for one lead', (limit) => {
  expect(readSettingsForm(createForm({ ...workspace, leadLimit: limit })).errors).toEqual({
    leadLimit: 'Enter a whole number from 1 to 10,000, or leave it empty.',
  });
});

test.each([
  ['  ', 'Enter a name.'],
  ['a'.repeat(201), 'Use 200 characters or fewer.'],
])('refuses the name "%s"', (name, message) => {
  expect(readSettingsForm(createForm({ ...workspace, name })).errors).toEqual({ name: message });
});
