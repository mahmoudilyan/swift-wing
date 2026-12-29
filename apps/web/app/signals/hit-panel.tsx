import { countries, describeHit, formatCredits, signalSourceLabels } from '@swift-wing/shared';
import type { SignalHitDetail, SignalSource } from '@swift-wing/shared';
import { Button, FactList, FactRow, PanelSection, SidePanel, StatusBadge } from '@swift-wing/ui';
import { useState } from 'react';
import { Link } from 'react-router';
import { ConfirmDialog } from '../components/confirm-dialog.tsx';
import { TextLink } from '../components/text-action.tsx';
import { describeMoment } from '../describe-time.ts';
import type { Moments } from '../describe-time.ts';
import { describeFacts } from './describe-facts.ts';
import { describeRow, describeStep, findFix, nameLead } from './describe-signals.ts';
import type { StatusWords } from './describe-signals.ts';
import { sendSignalCommand } from './signal-commands.ts';
import classes from './signals.module.css';

type DetailProps = { detail: SignalHitDetail; moments: Moments };

export function describeCompany({ country, industry, size }: SignalHitDetail['about']) {
  const place = countries.find(({ code }) => code === country?.toUpperCase())?.name ?? country;
  const people = size !== null && /^[\d,.+–-]+$/.test(size) ? `${size} people` : size;
  const parts = [industry, place, people].filter((part) => part !== null && part !== '');
  return parts.length === 0 ? undefined : parts.join(', ');
}

function describeSeconds(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  const parts = [
    ...(minutes === 0 ? [] : [`${String(minutes)} min`]),
    ...(rest === 0 && minutes > 0 ? [] : [`${String(rest)} s`]),
  ];
  return parts.join(' ');
}

function WhatHappened({ detail, moments }: DetailProps) {
  const { cameFrom, hit, visits } = detail;
  return (
    <PanelSection title={describeHit(hit.facts)}>
      <FactList>
        {visits.length === 0 && (
          <FactRow name="When">{describeMoment(hit.happenedAt, moments)}</FactRow>
        )}
        {visits.map(({ at, path, seconds }) => (
          <FactRow key={`${at} ${path}`} name={describeMoment(at, moments)}>
            <bdi>{path}</bdi>
            {seconds !== null && `, ${describeSeconds(seconds)}`}
          </FactRow>
        ))}
        {describeFacts(hit.facts, moments).map(({ link, name, value }) => (
          <FactRow key={name} name={name}>
            {link === undefined ? (
              <bdi>{value}</bdi>
            ) : (
              <TextLink to={link} target="_blank" rel="noreferrer">
                {value}
              </TextLink>
            )}
          </FactRow>
        ))}
        {cameFrom !== null && <FactRow name="Came from">{cameFrom}</FactRow>}
      </FactList>
    </PanelSection>
  );
}

const visitSources: readonly SignalSource[] = ['script', 'form', 'link'];

function HowWeKnow({ hit: { company, person, source } }: Pick<SignalHitDetail, 'hit'>) {
  return (
    <PanelSection title="How we know">
      <FactList>
        <FactRow name="Matched by">{signalSourceLabels[source]}</FactRow>
        {company !== null && company.name !== '' && (
          <FactRow name="Website">{company.domain}</FactRow>
        )}
        {person !== null && person.name !== null && (
          <FactRow name="Person">
            <bdi>{person.name}</bdi>
          </FactRow>
        )}
        {person !== null && person.email !== null && <FactRow name="Email">{person.email}</FactRow>}
      </FactList>
      {person === null && visitSources.includes(source) && (
        <p className={classes['soft']}>This names the company, not the person who visited.</p>
      )}
      {company === null && <p className={classes['soft']}>No company, this is a personal email.</p>}
    </PanelSection>
  );
}

type ShownStep = StatusWords & { fix: ReturnType<typeof findFix>; key: string };

export function listSteps({ hit, steps }: SignalHitDetail, moments: Moments): ShownStep[] {
  if (steps.length === 0) {
    const { fix, status, words } = describeRow(hit, moments);
    return [{ fix, key: 'outcome', status, words }];
  }
  return steps.map((step, index) => ({
    ...describeStep(step),
    fix: step.state === 'failed' ? findFix(step) : null,
    key: `${String(index)} ${step.workflow.id}`,
  }));
}

function WhatSwiftwingDid({ detail, moments }: DetailProps) {
  const { creditMicros, steps } = detail;
  const workflows = new Map(steps.map(({ workflow }) => [workflow.id, workflow.name]));
  return (
    <PanelSection title="What Swiftwing did">
      <ul role="list" className={classes['steps']}>
        {listSteps(detail, moments).map(({ fix, key, status, words }) => (
          <li key={key} className={classes['step']}>
            <StatusBadge status={status}>{words}</StatusBadge>
            {fix !== null && <TextLink to={fix.to}>{fix.words}</TextLink>}
          </li>
        ))}
      </ul>
      {creditMicros > 0 && (
        <FactList>
          <FactRow name="Total" isTotal>
            {formatCredits(creditMicros)}
          </FactRow>
        </FactList>
      )}
      {workflows.size > 0 && (
        <div className={classes['links']}>
          {Array.from(workflows, ([id, name]) => (
            <TextLink key={id} to={`/workflows/${id}`}>
              <bdi>{name}</bdi>
            </TextLink>
          ))}
        </div>
      )}
    </PanelSection>
  );
}

function nameKind({ company }: SignalHitDetail['hit']) {
  return company === null ? 'person' : 'company';
}

type WrongDialogProps = Pick<SignalHitDetail, 'hit'> & {
  onClose: () => void;
  onMarked: () => Promise<void>;
};

function WrongDialog({ hit, onClose, onMarked }: WrongDialogProps) {
  async function mark() {
    const { error } = await sendSignalCommand({ intent: 'mark-wrong', hitId: hit.id });
    if (error !== undefined) {
      return error;
    }
    await onMarked();
    return null;
  }

  return (
    <ConfirmDialog
      title={`Is this the wrong ${nameKind(hit)}?`}
      button="Mark as wrong"
      busyButton="Marking"
      onConfirm={mark}
      onClose={onClose}
    >
      <bdi>{nameLead(hit)}</bdi> stays in what happened, marked as wrong. Steps that have not run
      yet are stopped where that is possible.
    </ConfirmDialog>
  );
}

export type HitPanelProps = DetailProps & {
  onChanged: () => Promise<void>;
  onClose: () => void;
};

export function HitPanel({ detail, moments, onChanged, onClose }: HitPanelProps) {
  const [isAsking, setIsAsking] = useState(false);
  const { about, hit, listName } = detail;
  const isWrong = hit.outcome.state === 'wrong';
  return (
    <SidePanel title={nameLead(hit)} note={describeCompany(about)} onClose={onClose}>
      <WhatHappened detail={detail} moments={moments} />
      <HowWeKnow hit={hit} />
      <WhatSwiftwingDid detail={detail} moments={moments} />
      {(hit.lead !== null || !isWrong) && (
        <PanelSection>
          <div className={classes['actions']}>
            {hit.lead !== null && (
              <Button
                icon="add-to-list"
                component={Link}
                to={`/lists/${hit.lead.listId}/leads/${hit.lead.leadId}`}
              >
                Open in list
              </Button>
            )}
            {!isWrong && (
              <Button
                variant="quiet"
                onClick={() => {
                  setIsAsking(true);
                }}
              >
                {`Wrong ${nameKind(hit)}`}
              </Button>
            )}
          </div>
          {hit.lead !== null && listName !== null && (
            <p className={classes['soft']}>
              In <bdi>{listName}</bdi>
            </p>
          )}
        </PanelSection>
      )}
      {isAsking && (
        <WrongDialog
          hit={hit}
          onMarked={onChanged}
          onClose={() => {
            setIsAsking(false);
          }}
        />
      )}
    </SidePanel>
  );
}
