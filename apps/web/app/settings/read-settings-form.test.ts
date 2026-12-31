import { expect, test } from 'vitest';
import { readSettingsForm } from './read-settings-form.ts';

function createForm(values: Record<string, string>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(values)) {
    form.set(name, value);
  }
  return form;
}

const workspace = { hasWorkspace: 'true', name: ' Kestrel ', runLimit: '50', leadLimit: '1.2' };

test('reads limits as micros, and every email that is not chosen as off', () => {
  expect(
    readSettingsForm(createForm({ ...workspace, hasEmails: 'true', runPaused: 'on' })),
  ).toEqual({
    change: {
      workspace: { name: 'Kestrel', runLimitMicros: 500_000, leadLimitMicros: 12_000 },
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
    runLimitMicros: 500_000,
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

test.each(['', '0', '1.25', 'abc', '100001'])('refuses "%s" as the limit for one run', (limit) => {
  expect(readSettingsForm(createForm({ ...workspace, runLimit: limit })).errors).toEqual({
    runLimit: 'Enter 0.1 to 100,000 credits.',
  });
});

test.each(['0', '1.25', '1001'])('refuses "%s" as the limit for one lead', (limit) => {
  expect(readSettingsForm(createForm({ ...workspace, leadLimit: limit })).errors).toEqual({
    leadLimit: 'Enter 0.1 to 1,000 credits, or leave it empty.',
  });
});

test.each([
  ['  ', 'Enter a name.'],
  ['a'.repeat(201), 'Use 200 characters or fewer.'],
])('refuses the name "%s"', (name, message) => {
  expect(readSettingsForm(createForm({ ...workspace, name })).errors).toEqual({ name: message });
});
