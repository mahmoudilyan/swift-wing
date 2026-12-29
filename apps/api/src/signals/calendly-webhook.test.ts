import { randomUUID } from 'node:crypto';
import { replaceSubscription, startClosing } from '@swift-wing/database';
import { maximumCalendlyBytes } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { openAdsApi } from '../../tests/open-ads-api.ts';

const { access, clock, database, deliver, fake, logLines, openWorkspace, query } =
  await openAdsApi();
const { calendly } = fake;
const minute = 60_000;

async function openCalendly() {
  const workspace = await openWorkspace();
  const { workspaceId } = workspace;
  const connectionId = await workspace.connect('calendly');
  const signingKey = `key-${randomUUID()}`;
  const subscriptionId = await replaceSubscription(database, {
    ...{ workspaceId, connectionId, replacesId: null, at: access.now() },
    seal: (recordId) =>
      access.vault?.seal(signingKey, { workspaceId, recordId, column: 'signing_key' }) ?? '',
  });
  if (subscriptionId === undefined) {
    throw new Error('There is no subscription');
  }
  return {
    ...{ workspaceId, connectionId, signingKey, subscriptionId },
    deliver: (body: string, signature = calendly.sign(body, signingKey, access.now())) =>
      deliver(subscriptionId, { body, signature }),
    listMessages: () =>
      query(
        `select invitee_id, change, email, person_name, meeting_type
         from calendly_messages where workspace_id = $1`,
        [workspaceId],
      ),
  };
}

function writeBooking(change: Parameters<typeof calendly.book>[0] = {}) {
  const booking = calendly.book(change);
  return { ...booking, body: calendly.writeMessage(booking, 'invitee.created') };
}

test('stores a signed message once, with nothing but who, what and when', async () => {
  const { deliver: send, listMessages, workspaceId } = await openCalendly();
  const { body, inviteeId } = writeBooking();

  expect(await Promise.all([send(body), send(body)])).toEqual([200, 200]);

  expect(await listMessages()).toEqual([
    {
      ...{ invitee_id: inviteeId, change: 'booked', email: 'noor@haddad.example' },
      ...{ person_name: 'Noor Haddad', meeting_type: 'Intro call' },
    },
  ]);
  const [row] = await query<{ text: string }>(
    'select calendly_messages::text as text from calendly_messages where workspace_id = $1',
    [workspaceId],
  );
  expect(row?.text).not.toMatch(/secret|555/);
});

test('stores nothing without the right signature, or five minutes too late', async () => {
  const connected = await openCalendly();
  const other = await openCalendly();
  const { body } = writeBooking();
  const signature = calendly.sign(body, connected.signingKey, access.now());

  expect(await deliver(connected.subscriptionId, { body })).toBe(401);
  expect(await connected.deliver(body, 't=1,v1=ab')).toBe(401);
  expect(await connected.deliver(`${body} `, signature)).toBe(401);
  expect(await other.deliver(body, signature)).toBe(401);
  clock.aheadMs = 6 * minute;
  expect(await connected.deliver(body, signature)).toBe(401);

  expect(await connected.listMessages()).toEqual([]);
  expect(await other.listMessages()).toEqual([]);
  clock.aheadMs = 4 * minute;
  expect(await connected.deliver(body, signature)).toBe(200);
  expect(await connected.listMessages()).toHaveLength(1);
  expect(await other.listMessages()).toEqual([]);
});

test('tells Calendly to stop when nobody listens any more', async () => {
  const { connectionId, deliver: send, listMessages, workspaceId } = await openCalendly();
  const { body } = writeBooking();
  expect(await deliver(randomUUID(), { body, signature: 't=1,v1=ab' })).toBe(410);
  expect(await deliver('nothing', { body })).toBe(410);

  await startClosing(database, { workspaceId, connectionId, at: access.now() });
  expect(await send(body)).toBe(410);
  expect(await listMessages()).toEqual([]);
});

test('keeps listening while the account is signed out', async () => {
  const { connectionId, deliver: send, listMessages } = await openCalendly();
  await query("update connections set status = 'signed_out', signed_out_at = now() where id = $1", [
    connectionId,
  ]);
  expect(await send(writeBooking().body)).toBe(200);
  expect(await listMessages()).toHaveLength(1);
});

test('takes messages that make no signal, and refuses one that is too large', async () => {
  const { deliver: send, listMessages } = await openCalendly();
  const moved = calendly.book({ cancelledAt: access.now().toISOString(), isMoved: true });
  expect(await send(calendly.writeMessage(moved, 'invitee.canceled'))).toBe(200);
  expect(await send(JSON.stringify({ event: 'invitee_no_show.created' }))).toBe(200);
  logLines.length = 0;
  expect(await send('{"event":"invitee.created","secret":"value"}')).toBe(200);
  expect(logLines.join('')).toContain('A message from Calendly could not be read');
  expect(logLines.join('')).not.toContain('value');
  expect(await send('x'.repeat(maximumCalendlyBytes + 1))).toBe(413);
  expect(await listMessages()).toEqual([]);
});
