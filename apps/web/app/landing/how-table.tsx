import { Attempt } from '@swift-wing/ui';
import styles from './how-it-works.module.css';
import { countCredits, sampleLeads } from './sample-leads.ts';

type Arrival = 'answered' | 'asking' | 'waiting';

type Lead = (typeof sampleLeads)[number];

const askingCredits = 0;

const arrivals: readonly Arrival[] = ['answered', 'answered', 'answered', 'asking'];

const coverResults = {
  notAsked: ['skipped', 'skipped', 'skipped'],
  asking: ['missed', 'asking', 'skipped'],
} as const;

function AttemptCover({ kind }: { kind: keyof typeof coverResults }) {
  return (
    <div className={`${styles['cover']} ${styles[kind]}`} aria-hidden="true">
      {coverResults[kind].map((result, index) => (
        <Attempt key={index} result={result} />
      ))}
    </div>
  );
}

function AttemptCells({ lead, arrival }: { lead: Lead; arrival: Arrival }) {
  return (
    <div role="none" className={styles['attempts']}>
      <div role="none" className={styles['final']}>
        {lead.attempts.map((result, index) => (
          <span key={index} role="cell" className={styles['attempt']}>
            <Attempt result={result} />
          </span>
        ))}
      </div>
      <AttemptCover kind="notAsked" />
      {arrival === 'asking' && <AttemptCover kind="asking" />}
    </div>
  );
}

function AnswerCells({ lead, arrival }: { lead: Lead; arrival: Arrival }) {
  return (
    <div role="none" className={styles['answer']}>
      <span role="cell" className={styles['email']} data-missed={lead.email === null}>
        <span className={styles['final']}>{lead.email ?? 'No match'}</span>
        {arrival === 'asking' && (
          <span className={`${styles['cover']} ${styles['asking']}`} aria-hidden="true">
            Asking the second
          </span>
        )}
      </span>
      <span role="cell" className={styles['credits']}>
        <span className={styles['final']}>
          {countCredits(lead.attempts)}
          <span className={styles['unit']}> credits</span>
        </span>
        {arrival === 'asking' && (
          <span className={`${styles['cover']} ${styles['asking']}`} aria-hidden="true">
            {askingCredits}
          </span>
        )}
      </span>
    </div>
  );
}

function LeadRow({ lead, index }: { lead: Lead; index: number }) {
  const arrival = arrivals[index] ?? 'waiting';
  return (
    <div role="row" className={styles['row']} data-arrival={arrival}>
      <span className={styles['number']} aria-hidden="true">
        {index + 1}
      </span>
      <div role="none" className={styles['lead']}>
        <span role="rowheader" className={styles['name']}>
          {lead.name}
        </span>
        <span role="cell" className={styles['company']}>
          {lead.company}
        </span>
      </div>
      <AttemptCells lead={lead} arrival={arrival} />
      <AnswerCells lead={lead} arrival={arrival} />
      <span role="cell" className={styles['outcome']}>
        <span className={styles['final']}>{lead.outcome}</span>
      </span>
    </div>
  );
}

const headerGroups = [
  { key: 'lead', names: ['Name', 'Company'] },
  { key: 'attempts', names: ['First', 'Second', 'Third'] },
  { key: 'answer', names: ['Work email', 'Credits'] },
  { key: 'outcome', names: ['How it ended'] },
] as const;

export function HowTable() {
  return (
    <div role="table" aria-label="Six sample leads after a run">
      <div role="rowgroup" className={styles['header']}>
        <div role="row" className={styles['headerRow']}>
          {headerGroups.map(({ key, names }) => (
            <div key={key} role="none" className={styles['names']} data-names={key}>
              {names.map((name) => (
                <span key={name} role="columnheader">
                  {name}
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>
      <div role="rowgroup">
        {sampleLeads.map((lead, index) => (
          <LeadRow key={lead.name} lead={lead} index={index} />
        ))}
      </div>
    </div>
  );
}
