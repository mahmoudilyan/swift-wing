import { isCalendlySignature, readCalendlyMessage } from '@swift-wing/connections';
import type { ConnectionAccess } from '@swift-wing/connections';
import { findSubscription, storeMeetings } from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import { calendlySignatureHeader, maximumCalendlyBytes } from '@swift-wing/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { HttpError } from '../http-error.ts';

type WebhookOptions = { access: ConnectionAccess; database: Database };

const parameters = z.object({ subscriptionId: z.uuid() });

function isGone() {
  return new HttpError(410, 'Nobody listens to these messages any more.');
}

async function requireSigned({ access, database }: WebhookOptions, request: FastifyRequest) {
  const { data } = parameters.safeParse(request.params);
  const subscription = data && (await findSubscription(database, data.subscriptionId));
  if (subscription === undefined) {
    throw isGone();
  }
  const { id, signingKey: sealed, workspaceId } = subscription;
  const signingKey = access.vault?.open(sealed, {
    ...{ workspaceId, recordId: id, column: 'signing_key' },
  });
  if (signingKey === undefined) {
    throw new HttpError(503, 'Calendly is not set up on this server.');
  }
  const header = request.headers[calendlySignatureHeader];
  const body = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
  const isSigned = isCalendlySignature({
    ...{ body, signingKey, now: access.now() },
    header: typeof header === 'string' ? header : '',
  });
  if (!isSigned) {
    request.log.warn('A message from Calendly has a wrong signature or is too old');
    throw new HttpError(401, 'Invalid signature');
  }
  return { subscriptionId: id, text: body.toString('utf8') };
}

async function receiveMessage(options: WebhookOptions, request: FastifyRequest) {
  const { subscriptionId, text } = await requireSigned(options, request);
  const message = readCalendlyMessage(text);
  if (message.status === 'unreadable') {
    request.log.error('A message from Calendly could not be read');
  }
  const { access, database } = options;
  const meetings = message.status === 'meeting' ? [message.meeting] : [];
  if (!(await storeMeetings(database, { subscriptionId, meetings, at: access.now() }))) {
    throw isGone();
  }
}

export function registerCalendlyWebhook(server: FastifyInstance, options: WebhookOptions) {
  server.register((webhooks, _options, done) => {
    webhooks.removeAllContentTypeParsers();
    webhooks.addContentTypeParser('*', { parseAs: 'buffer' }, (_request, body, parsed) => {
      parsed(null, body);
    });
    webhooks.post(
      '/webhooks/calendly/:subscriptionId',
      { bodyLimit: maximumCalendlyBytes },
      async (request) => {
        await receiveMessage(options, request);
        return { received: true };
      },
    );
    done();
  });
}
