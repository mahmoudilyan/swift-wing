import type { ScriptPlace, Site } from '@swift-wing/shared';
import { SettingPart } from '@swift-wing/ui';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { SiteCode } from './site-code.tsx';
import classes from './websites.module.css';
import { writeSettingsAddress } from './websites-page.ts';

export function NamePart({ children }: { children: ReactNode }) {
  return (
    <SettingPart
      title="1. Name your website"
      note="Visits from any other address are ignored, even with your code on it."
    >
      {children}
    </SettingPart>
  );
}

type CodePartProps = { site: Site | null; place: ScriptPlace | null };

export function CodePart({ place, site }: CodePartProps) {
  return (
    <SettingPart
      title="2. Add the code"
      note="Once, just before the end of every page. It loads after your page and weighs 4 kB."
      width={720}
    >
      <SiteCode domain={site?.domain ?? ''} place={place} />
      {site?.consent === 'always' && (
        <p className={classes['quiet']}>
          Does your site have to ask visitors first?{' '}
          <Link className={classes['link']} to={writeSettingsAddress(site.id)}>
            Let the script wait for your cookie banner
          </Link>
          .
        </p>
      )}
    </SettingPart>
  );
}
