import { z } from 'zod';
import { buildUrl } from '../build-url.ts';
import type { SlackDestination, SlackPostResult } from '../destination.ts';
import { notReachedCode } from '../http.ts';
import type { Send } from '../http.ts';
import { PlatformError } from '../platform-error.ts';
import type { SlackSettings } from '../platform-settings.ts';
import { chooseWaitMs } from '../sending-limits.ts';

const channelsSchema = z.object({
  ok: z.literal(true),
  channels: z.array(
    z.object({ id: z.string(), name: z.string(), is_private: z.boolean().default(false) }),
  ),
  response_metadata: z.object({ next_cursor: z.string().optional() }).optional(),
});

const postedSchema = z.object({ ok: z.literal(true) });

function readPostProblem(error: PlatformError): SlackPostResult | undefined {
  const isUnsent = error.kind === 'rate_limited' || error.platformCode === notReachedCode;
  if (isUnsent) {
    return { outcome: 'not_sent', retryAfterMs: chooseWaitMs({ error, earlierWaits: 0 }) };
  }
  if (error.kind === 'not_found') return { outcome: 'channel_missing' };
  return error.kind === 'temporary' ? { outcome: 'unknown' } : undefined;
}

export function createSlackRequests({
  settings,
  send,
}: {
  settings: SlackSettings;
  send: Send;
}): Pick<SlackDestination, 'listChannels' | 'postMessage'> {
  return {
    listChannels: async ({ accessToken }) => {
      const channels: { id: string; name: string; isPrivate: boolean }[] = [];
      let cursor: string | undefined;
      do {
        const { data } = await send({
          operation: 'listChannels',
          url: buildUrl(settings.url, '/api/conversations.list', {
            types: 'public_channel,private_channel',
            exclude_archived: 'true',
            limit: '200',
            cursor,
          }),
          accessToken,
          schema: channelsSchema,
        });
        for (const { id, name, is_private: isPrivate } of data.channels) {
          channels.push({ id, name, isPrivate });
        }
        cursor = data.response_metadata?.next_cursor;
      } while (cursor);
      return channels;
    },

    postMessage: async ({ accessToken, channelId, text }) => {
      try {
        await send({
          operation: 'postMessage',
          method: 'POST',
          url: buildUrl(settings.url, '/api/chat.postMessage'),
          accessToken,
          json: { channel: channelId, text, unfurl_links: false, unfurl_media: false },
          schema: postedSchema,
        });
        return { outcome: 'posted' };
      } catch (error) {
        const result = error instanceof PlatformError ? readPostProblem(error) : undefined;
        if (!result) throw error;
        return result;
      }
    },
  };
}
