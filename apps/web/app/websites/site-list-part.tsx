import type { Site } from '@swift-wing/shared';
import { maximumEventsPerMonth, maximumSites } from '@swift-wing/shared';
import { Button, CheckList, CheckRow, SettingPart } from '@swift-wing/ui';
import { Link, useNavigation } from 'react-router';
import { formatNumber } from '../format-count.ts';
import type { Moments } from '../describe-time.ts';
import { describeSite } from './describe-site.ts';
import { newWebsiteAddress, writeSiteAddress } from './websites-page.ts';

type SiteListPartProps = {
  checkFormId: string;
  isAdmin: boolean;
  moments: Moments;
  sites: readonly Site[];
};

const fullHelp = `This site reached ${formatNumber(maximumEventsPerMonth)} events this month. New visits are not kept until the next month begins.`;
const silentHelp = 'Was the site changed? The check tells you whether the code is still there.';

function pickHelp(isFull: boolean, isSilent: boolean) {
  if (isFull) {
    return fullHelp;
  }
  return isSilent ? silentHelp : undefined;
}

type SiteRowProps = { checkFormId: string; moments: Moments; site: Site };

function SiteRow({ checkFormId, moments, site }: SiteRowProps) {
  const { formAction } = useNavigation();
  const { note, state } = describeSite(site, moments);
  const address = writeSiteAddress(site.id);
  const isChecking = formAction === address;
  const label = site.check === null ? 'Check now' : 'Check again';
  return (
    <CheckRow
      state={state}
      name={site.domain}
      note={note}
      help={pickHelp(site.isFull, state === 'failed')}
      action={
        <Button
          type="submit"
          form={checkFormId}
          formAction={address}
          isBusy={isChecking}
          aria-label={`${isChecking ? 'Checking' : label}: ${site.domain}`}
        >
          {isChecking ? 'Checking' : label}
        </Button>
      }
    />
  );
}

export function SiteListPart({ checkFormId, isAdmin, moments, sites }: SiteListPartProps) {
  return (
    <SettingPart title="Your websites" note="A site is live while visits come in." width={720}>
      <CheckList label="Your websites">
        {sites.map((site) => (
          <SiteRow key={site.id} checkFormId={checkFormId} moments={moments} site={site} />
        ))}
      </CheckList>
      {isAdmin && sites.length < maximumSites && (
        <div>
          <Button component={Link} to={newWebsiteAddress} icon="plus">
            Add website
          </Button>
        </div>
      )}
    </SettingPart>
  );
}
