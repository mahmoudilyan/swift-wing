import type { Site, SiteConsent } from '@swift-wing/shared';
import {
  maximumOfficeAddresses,
  maximumQuietPaths,
  quietPathSchema,
  siteConsentSchema,
} from '@swift-wing/shared';
import { Checkbox, CodeBlock, SelectField, SettingPart, TextListField } from '@swift-wing/ui';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { WebsiteErrors } from './read-website-form.ts';
import classes from './websites.module.css';

const identifyCode = "window.swiftwing?.identify({ email: 'sara@example.com' });";
const allowCode = 'window.swiftwingAllowed = true;\nwindow.swiftwing?.allow();';
const stopCode = 'window.swiftwing?.stop();';

const consentOptions = [
  { value: 'always', label: 'Watch from the first page' },
  { value: 'wait', label: 'Ask the banner on the site' },
];

type PartProps = { isAdmin: boolean; site: Site };

type SeenChoiceProps = {
  children: ReactNode;
  names: string;
};

function SeenChoice({ children, names }: SeenChoiceProps) {
  return (
    <div className={classes['choice']}>
      {children}
      <span className={classes['quiet']}>{names}</span>
    </div>
  );
}

export function SeenPart({ isAdmin, site }: PartProps) {
  const [readsForms, setReadsForms] = useState(site.readsForms);
  return (
    <SettingPart
      title="What it sees"
      note="A visit gets a name once somebody gives their work email. All others are only counted."
      width={720}
    >
      <div className={classes['choices']}>
        <SeenChoice names="Always on">
          <Checkbox
            label="Which pages are read, and for how long"
            checked
            disabled
            onChange={() => undefined}
          />
        </SeenChoice>
        <SeenChoice names="Names the person">
          <Checkbox
            label="The work email in a form somebody sends"
            name="readsForms"
            checked={readsForms}
            disabled={!isAdmin}
            onChange={setReadsForms}
          />
        </SeenChoice>
      </div>
      <div className={classes['stack']}>
        <p className={classes['quiet']}>
          Do people sign in on your site? This line, with their own email in it, names them too.
        </p>
        <CodeBlock label="Code that names who signed in" code={identifyCode} />
      </div>
    </SettingPart>
  );
}

function FieldRow({ children, name }: { children: ReactNode; name: string }) {
  return (
    <div className={classes['fieldRow']}>
      <span className={classes['fieldName']} aria-hidden="true">
        {name}
      </span>
      {children}
    </div>
  );
}

function HiddenTexts({ name, texts }: { name: string; texts: readonly string[] }) {
  return texts.map((text) => <input key={text} type="hidden" name={name} value={text} />);
}

function tidyPath(text: string) {
  return quietPathSchema.safeParse(text).data ?? text;
}

function ConsentRow({ isAdmin, site }: PartProps) {
  const [consent, setConsent] = useState<SiteConsent>(site.consent);
  const label = "People who haven't said yes to cookies";
  return (
    <>
      <FieldRow name={label}>
        <SelectField
          label={label}
          isLabelHidden
          name="consent"
          options={consentOptions}
          value={consent}
          disabled={!isAdmin}
          onChange={(value) => {
            setConsent(siteConsentSchema.parse(value));
          }}
        />
      </FieldRow>
      {consent === 'wait' && (
        <div className={classes['stack']}>
          <p className={classes['quiet']}>
            Nothing is stored or sent until your banner runs this, once somebody says yes and on
            every later page:
          </p>
          <CodeBlock label="Code for somebody who says yes" code={allowCode} />
          <p className={classes['quiet']}>And this when they change their mind:</p>
          <CodeBlock label="Code for somebody who says no" code={stopCode} />
        </div>
      )}
    </>
  );
}

type QuietPartProps = PartProps & { errors: WebsiteErrors };

export function QuietPart({ errors, isAdmin, site }: QuietPartProps) {
  const [quietPaths, setQuietPaths] = useState<readonly string[]>(site.quietPaths);
  const [officeAddresses, setOfficeAddresses] = useState<readonly string[]>(site.officeAddresses);
  return (
    <SettingPart
      title="Who it leaves alone"
      note="Nothing about them is kept, not even a count. Browsers that ask not to be tracked are always left alone."
      width={720}
    >
      <ConsentRow isAdmin={isAdmin} site={site} />
      <FieldRow name="Visits to these pages">
        <TextListField
          label="Visits to these pages"
          isLabelHidden
          texts={quietPaths}
          onChange={(texts) => {
            setQuietPaths([...new Set(texts.map(tidyPath))]);
          }}
          maxTexts={maximumQuietPaths}
          placeholder="/careers"
          describeText={(text) => `${text} and below`}
          disabled={!isAdmin}
          error={errors.quietPaths}
        />
      </FieldRow>
      <HiddenTexts name="quietPaths" texts={quietPaths} />
      <FieldRow name="Your own office">
        <TextListField
          label="Your own office"
          isLabelHidden
          texts={officeAddresses}
          onChange={setOfficeAddresses}
          maxTexts={maximumOfficeAddresses}
          placeholder="81.2.69.142"
          disabled={!isAdmin}
          error={errors.officeAddresses}
          note="The internet address of your office. We never keep the address of a visitor."
        />
      </FieldRow>
      <HiddenTexts name="officeAddresses" texts={officeAddresses} />
    </SettingPart>
  );
}
