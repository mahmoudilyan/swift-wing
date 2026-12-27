import { describeFailure, isWrongSignature } from '@swift-wing/billing';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { HttpError } from '../http-error.ts';
import type { ConnectedBilling } from './connect-billing.ts';

async function receiveEvent(billing: ConnectedBilling, { body, headers, log }: FastifyRequest) {
  const signature = headers['stripe-signature'];
  try {
    return await billing.receiveEvent(
      Buffer.isBuffer(body) ? body : Buffer.alloc(0),
      typeof signature === 'string' ? signature : '',
    );
  } catch (error) {
    if (!isWrongSignature(error)) {
      throw error;
    }
    log.warn(
      { reason: describeFailure(error) },
      'A webhook has a wrong signature. Check STRIPE_WEBHOOK_SECRET and the server clock',
    );
    throw new HttpError(400, 'Invalid signature');
  }
}

export function registerStripeWebhook(server: FastifyInstance, billing: ConnectedBilling | null) {
  const unfinished = new Set<Promise<void>>();

  async function work(request: FastifyRequest, processEvent: () => Promise<void>) {
    try {
      await processEvent();
    } catch (error) {
      request.log.error(
        { reason: describeFailure(error) },
        'A Stripe event failed. The worker repeats it',
      );
    }
  }

  server.addHook('preClose', async () => {
    await Promise.all(unfinished);
  });
  server.register((webhooks, _options, done) => {
    webhooks.removeAllContentTypeParsers();
    webhooks.addContentTypeParser('*', { parseAs: 'buffer' }, (_request, body, parsed) => {
      parsed(null, body);
    });
    webhooks.post('/webhooks/stripe', async (request, reply) => {
      if (billing === null) {
        throw new HttpError(404, 'Payments are not set up on this server.');
      }
      const processEvent = await receiveEvent(billing, request);
      await reply.send({ received: true });
      const running = work(request, processEvent);
      unfinished.add(running);
      void running.finally(() => unfinished.delete(running));
    });
    done();
  });
}
