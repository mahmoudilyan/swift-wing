import type { Site } from '@swift-wing/shared';
import {
  Button,
  CheckList,
  CheckRow,
  SegmentedControl,
  SettingPart,
  TextArea,
} from '@swift-wing/ui';
import { useState } from 'react';
import { Link } from 'react-router';
import { describeAge } from '../describe-time.ts';
import type { Moments } from '../describe-time.ts';
import { formatNumber } from '../format-count.ts';
import { CopyButton } from './copy-button.tsx';
import { privacyTexts } from './privacy-texts.ts';
import type { PrivacyLanguage } from './privacy-texts.ts';
import classes from './websites.module.css';
import { adminNote, newWebsiteAddress, writeSiteAddress } from './websites-page.ts';

type OtherHostsPartProps = {
  hosts: Site['otherHosts'];
  isAdmin: boolean;
  moments: Moments;
};

export function OtherHostsPart({ hosts, isAdmin, moments }: OtherHostsPartProps) {
  return (
    <SettingPart
      title="Seen on another domain"
      note="Your code is there too. What it sends from there is not kept."
      width={720}
    >
      <CheckList label="Seen on another domain">
        {hosts.map(({ count, host, lastSeenAt }) => (
          <CheckRow
            key={host}
            state="skipped"
            name={host}
            note={`Left out ${formatNumber(count)} ${count === 1 ? 'time' : 'times'}. Last seen: ${describeAge(lastSeenAt, moments).toLowerCase()}`}
            action={
              isAdmin && (
                <Button
                  component={Link}
                  to={`${newWebsiteAddress}?${new URLSearchParams({ address: host }).toString()}`}
                  aria-label={`Add website: ${host}`}
                >
                  Add website
                </Button>
              )
            }
          />
        ))}
      </CheckList>
    </SettingPart>
  );
}

const languages = [
  { value: 'en', label: 'English' },
  { value: 'ar', label: 'العربية' },
];

export function PrivacyPart() {
  const [language, setLanguage] = useState<PrivacyLanguage>('en');
  const text = privacyTexts[language];
  return (
    <SettingPart
      title="For your privacy page"
      note="A text to start from. Let a lawyer check it before you publish it."
      width={720}
    >
      <div className={classes['stack']}>
        <div>
          <SegmentedControl
            label="Language of the text"
            options={languages}
            value={language}
            onChange={(value) => {
              setLanguage(value === 'ar' ? 'ar' : 'en');
            }}
          />
        </div>
        <TextArea
          label="Text for your privacy page"
          value={text}
          readOnly
          lang={language}
          dir={language === 'ar' ? 'rtl' : 'ltr'}
        />
        <div>
          <CopyButton text={text}>Copy the text</CopyButton>
        </div>
      </div>
    </SettingPart>
  );
}

export function RemovePart({ isAdmin, site }: { isAdmin: boolean; site: Site }) {
  return (
    <SettingPart title="Remove website" note={`Stops ${site.domain} and deletes its visits.`}>
      {isAdmin ? (
        <div>
          <Button
            isDanger
            component={Link}
            to={`${writeSiteAddress(site.id)}/delete?${new URLSearchParams({ site: site.id }).toString()}`}
            preventScrollReset
          >
            Remove website
          </Button>
        </div>
      ) : (
        <p className={classes['text']}>{adminNote}</p>
      )}
    </SettingPart>
  );
}
