import type { AccountAccess, CalendlyAccount, TokenVault } from '@swift-wing/connections';
import type { AudienceTools } from '../audiences/audience-tools.ts';

export type CalendlyTools = AudienceTools & {
  appUrl: string;
  calendly: CalendlyAccount;
  vault: TokenVault;
};

export type CalendlyConnection = Pick<AccountAccess, 'accessToken' | 'connection'>;

export function openCalendly(tools: AudienceTools): CalendlyTools | undefined {
  const { appUrl, platforms, vault } = tools.access;
  const { calendly } = platforms;
  return calendly === undefined || appUrl === undefined || vault === undefined
    ? undefined
    : { ...tools, appUrl, calendly, vault };
}
