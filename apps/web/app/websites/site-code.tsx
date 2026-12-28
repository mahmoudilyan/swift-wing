import type { ScriptPlace } from '@swift-wing/shared';
import { Button, CodeBlock, SegmentedControl, SelectField } from '@swift-wing/ui';
import { useState } from 'react';
import { CopyButton } from './copy-button.tsx';
import {
  findGuide,
  installGuides,
  writeCode,
  writeInstructions,
  writeMail,
} from './install-guides.ts';
import classes from './websites.module.css';

const options = installGuides.map(({ id, name }) => ({ value: id, label: name }));

type SiteCodeProps = { domain: string; place: ScriptPlace | null };

export function SiteCode({ domain, place }: SiteCodeProps) {
  const [guideId, setGuideId] = useState<string>(installGuides[0].id);
  const guide = findGuide(guideId);
  const picker = {
    label: 'Where your website is made',
    options,
    value: guideId,
    onChange: setGuideId,
  };
  const instructions = place === null ? '' : writeInstructions(guide, place, domain);
  return (
    <div className={classes['code']}>
      <div className={classes['wideOnly']}>
        <SegmentedControl {...picker} />
      </div>
      <div className={classes['narrowOnly']}>
        <SelectField {...picker} look="form" />
      </div>
      <CodeBlock
        label="Code for your website"
        code={place === null ? null : writeCode(guide, place)}
        waitingText="The code shows up here once you have named your website."
      />
      <ol className={classes['steps']} aria-label={`Steps for ${guide.name}`}>
        {guide.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      {place !== null && (
        <div className={classes['buttons']}>
          <Button component="a" href={writeMail(instructions, domain)} variant="quiet" icon="mail">
            Email it to your developer
          </Button>
          <CopyButton text={instructions}>Copy instructions for a developer</CopyButton>
        </div>
      )}
    </div>
  );
}
