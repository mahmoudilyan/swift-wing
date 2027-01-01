import { readDomain } from '@swift-wing/shared';

export function leadsToWebsite(link: string | null | undefined, website: string | undefined) {
  const domain = readDomain(link ?? '');
  return (
    website !== undefined &&
    domain !== undefined &&
    (domain === website || domain.endsWith(`.${website}`))
  );
}
