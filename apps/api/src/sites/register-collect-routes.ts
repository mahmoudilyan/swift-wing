import { findCollectingSite, hideRowValues } from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import {
  maximumCollectBytes,
  siteKeyPattern,
  siteScriptSettingsSchema,
  visitorAddressesHeader,
} from '@swift-wing/shared';
import type { SiteScriptSettings } from '@swift-wing/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { HttpError } from '../http-error.ts';
import { createAddressLimit } from './limit-addresses.ts';
import { receiveVisit } from './receive-visit.ts';

type CollectOptions = { database: Database; now: () => Date };

const keySchema = z.object({ publicKey: z.string().regex(siteKeyPattern) });

function readHeader({ headers }: FastifyRequest, name: string) {
  const value = headers[name];
  return Array.isArray(value) ? value.join(',') : value;
}

export function registerCollectRoutes(server: FastifyInstance, { database, now }: CollectOptions) {
  const takeFromAddress = createAddressLimit();
  server.register((collecting, _options, done) => {
    collecting.removeAllContentTypeParsers();
    collecting.addContentTypeParser('*', { parseAs: 'string' }, (_request, body, parsed) => {
      parsed(null, body);
    });
    collecting.setErrorHandler<Error & { statusCode?: number }>(async (error, request, reply) => {
      if ((error.statusCode ?? 500) >= 500) {
        request.log.error({ err: hideRowValues(error) }, 'A website visit was not stored');
      }
      await reply.code(204).send();
    });
    collecting.post(
      '/collect',
      { bodyLimit: maximumCollectBytes, logLevel: 'error' },
      async (request, reply) => {
        await receiveVisit(database, {
          text: typeof request.body === 'string' ? request.body : '',
          origin: request.headers.origin,
          userAgent: request.headers['user-agent'],
          visitorAddresses: readHeader(request, visitorAddressesHeader) ?? '',
          at: now(),
          takeFromAddress,
        });
        await reply.code(204).send();
      },
    );
    done();
  });
  server.register((scripts, _options, done) => {
    scripts.get(
      '/site-scripts/:publicKey',
      { logLevel: 'error' },
      async (request): Promise<SiteScriptSettings> => {
        const key = keySchema.safeParse(request.params).data?.publicKey;
        const site = key === undefined ? undefined : await findCollectingSite(database, key);
        if (site === undefined) {
          throw new HttpError(404, 'This website does not exist.');
        }
        return siteScriptSettingsSchema.parse(site);
      },
    );
    done();
  });
}
