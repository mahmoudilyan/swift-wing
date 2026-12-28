import { sitesSchema } from '@swift-wing/shared';
import type { ScriptPlace, Site } from '@swift-wing/shared';

export const websitesAddress = '/settings/website-script';
export const newWebsiteAddress = `${websitesAddress}/new`;
export const adminNote = 'Only an admin of this workspace can change this.';
export const sitesRequest = { path: '/sites', schema: sitesSchema };
export const checkFailure = 'We could not check the site. Check your connection and try again.';

export function writeSiteAddress(siteId: string) {
  return `${websitesAddress}/${siteId}`;
}

export function writeSettingsAddress(siteId: string) {
  return `${websitesAddress}?${new URLSearchParams({ site: siteId }).toString()}`;
}

export function placeScript({ publicKey }: Pick<Site, 'publicKey'>, appUrl: string): ScriptPlace {
  return { appUrl, publicKey };
}
