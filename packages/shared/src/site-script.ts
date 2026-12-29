import { z } from 'zod';
import { siteConsentSchema } from './site-contract.ts';

export const siteScriptPath = '/signals.js';
export const siteScriptParameter = 'site';
export const collectPath = '/collect';
export const visitorAddressesHeader = 'x-visitor-addresses';

export const siteScriptSettingsSchema = z.object({
  consent: siteConsentSchema,
  readsForms: z.boolean(),
  quietPaths: z.array(z.string()),
});
export type SiteScriptSettings = z.output<typeof siteScriptSettingsSchema>;

export type ScriptPlace = { appUrl: string; publicKey: string };

export function writeScriptAddress({ appUrl, publicKey }: ScriptPlace) {
  const address = new URL(siteScriptPath, appUrl);
  address.searchParams.set(siteScriptParameter, publicKey);
  return address.href;
}

export function writeSiteTag(place: ScriptPlace) {
  return `<script async src="${writeScriptAddress(place)}"></script>`;
}
