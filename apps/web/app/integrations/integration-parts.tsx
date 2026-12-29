import { integrationDays } from '@swift-wing/shared';
import type { IntegrationActivity, IntegrationUse } from '@swift-wing/shared';
import { FactList, FactRow, PanelSection } from '@swift-wing/ui';
import { TextLink } from '../components/text-action.tsx';
import { describeAge } from '../describe-time.ts';
import type { Moments } from '../describe-time.ts';
import { formatNumber } from '../format-count.ts';
import { findUseAddress, useKindLabels } from './integration-uses.ts';
import classes from './integrations.module.css';

export function UsedBy({ uses }: { uses: readonly IntegrationUse[] }) {
  return (
    <PanelSection title="Used by">
      {uses.length === 0 ? (
        <p className={classes['soft']}>Nothing uses it yet.</p>
      ) : (
        <ul role="list" className={classes['uses']}>
          {uses.map((use) => (
            <li key={`${use.kind} ${use.id}`} className={classes['use']}>
              <TextLink to={findUseAddress(use)}>
                <bdi>{use.name}</bdi>
              </TextLink>
              <span>{useKindLabels[use.kind]}</span>
            </li>
          ))}
        </ul>
      )}
    </PanelSection>
  );
}

type LastDaysProps = {
  activity: IntegrationActivity | undefined;
  moments: Moments;
  sentName: string;
};

export function LastDays({ activity, moments, sentName }: LastDaysProps) {
  const { failed = 0, lastSentAt = null, sent = 0 } = activity ?? {};
  return (
    <PanelSection title={`Last ${String(integrationDays)} days`}>
      <FactList>
        <FactRow name={sentName}>{formatNumber(sent)}</FactRow>
        {failed > 0 && <FactRow name="Failed">{formatNumber(failed)}</FactRow>}
        {lastSentAt !== null && (
          <FactRow name="Last one">{describeAge(lastSentAt, moments)}</FactRow>
        )}
      </FactList>
    </PanelSection>
  );
}
