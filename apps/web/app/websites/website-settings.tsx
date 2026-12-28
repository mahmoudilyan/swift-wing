import type { Site } from '@swift-wing/shared';
import { SettingPart } from '@swift-wing/ui';
import { useEffect, useRef, useState } from 'react';
import { Form } from 'react-router';
import type { Moments } from '../describe-time.ts';
import { OtherHostsPart, PrivacyPart, RemovePart } from './other-parts.tsx';
import { readWebsiteForm } from './read-website-form.ts';
import type { WebsiteErrors } from './read-website-form.ts';
import { SiteCode } from './site-code.tsx';
import { QuietPart, SeenPart } from './watch-parts.tsx';
import { placeScript } from './websites-page.ts';

type WebsiteSettingsProps = {
  appUrl: string;
  formId: string;
  isAdmin: boolean;
  moments: Moments;
  serverErrors: WebsiteErrors | undefined;
  site: Site;
};

export function WebsiteSettings({
  appUrl,
  formId,
  isAdmin,
  moments,
  serverErrors,
  site,
}: WebsiteSettingsProps) {
  const form = useRef<HTMLFormElement>(null);
  const [errors, setErrors] = useState<WebsiteErrors>({});

  useEffect(() => {
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [errors, serverErrors]);

  return (
    <Form
      ref={form}
      id={formId}
      method="post"
      noValidate
      preventScrollReset
      onSubmit={(event) => {
        const found = readWebsiteForm(new FormData(event.currentTarget)).errors;
        setErrors(found ?? {});
        if (found !== undefined) {
          event.preventDefault();
        }
      }}
    >
      <input type="hidden" name="siteId" value={site.id} />
      <SettingPart
        title="Code"
        note={`The line for ${site.domain}. It loads after your page and weighs 4 kB.`}
        width={720}
      >
        <SiteCode domain={site.domain} place={placeScript(site, appUrl)} />
      </SettingPart>
      <SeenPart isAdmin={isAdmin} site={site} />
      <QuietPart isAdmin={isAdmin} site={site} errors={{ ...serverErrors, ...errors }} />
      {site.otherHosts.length > 0 && (
        <OtherHostsPart hosts={site.otherHosts} isAdmin={isAdmin} moments={moments} />
      )}
      <PrivacyPart />
      <RemovePart isAdmin={isAdmin} site={site} />
    </Form>
  );
}
