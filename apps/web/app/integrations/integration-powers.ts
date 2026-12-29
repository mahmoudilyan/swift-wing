import type { Platform, PlatformConnection } from '@swift-wing/shared';
import { describePowers } from '../connect/describe-choice.ts';

export type Powers = { can: readonly string[]; cannot: string };

export function listPowers({
  needsSignIn,
  platform,
}: Pick<PlatformConnection, 'needsSignIn' | 'platform'>): Powers {
  switch (platform) {
    case 'hubspot':
      return {
        can: [
          'Read contacts and their fields',
          ...(needsSignIn ? [] : ['Read companies, to know your customers']),
          'Create and update contacts',
        ],
        cannot: 'It never deletes anything or sends email',
      };
    case 'slack':
      return {
        can: ['See the names of your channels', 'Post messages to a channel'],
        cannot: "It can't read your messages",
      };
    case 'calendly':
      return {
        can: ['See who books or cancels a meeting, and when it starts'],
        cannot: 'It changes nothing in Calendly',
      };
    default:
      return describePowers(platform);
  }
}

export const sentNames: Record<Platform, string> = {
  linkedin: 'People added',
  meta: 'People added',
  google_ads: 'People added',
  hubspot: 'Contacts sent',
  slack: 'Messages posted',
  calendly: 'Bookings and cancellations',
};
