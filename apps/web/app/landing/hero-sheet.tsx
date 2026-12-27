import styles from './hero-scene.module.css';
import { countCredits, findAnsweringSource, sampleLeads, waitingLead } from './sample-leads.ts';

type Lead = (typeof sampleLeads)[number];

const columnNames = ['', 'Name', 'Company', 'Work email', 'Answered by', 'Cost so far'];

function AnsweredCells({ lead }: { lead: Lead }) {
  const isMissed = lead.email === null;
  return (
    <>
      <span data-soft={isMissed}>{lead.email ?? 'No match'}</span>
      <span data-soft={isMissed}>{findAnsweringSource(lead.attempts)}</span>
      <span>{countCredits(lead.attempts)} credits</span>
    </>
  );
}

function CrashedCells({ lead }: { lead: Lead }) {
  return (
    <>
      <span>
        <span className={styles['beforeCrash']}>Asking the second source</span>
        <span className={styles['whileCrashed']}>Waiting for a worker</span>
        <span className={styles['afterResume']}>{lead.email}</span>
      </span>
      <span>
        <span className={styles['afterResume']}>{findAnsweringSource(lead.attempts)}</span>
      </span>
      <span>
        <span className={styles['beforeResume']}>0 credits</span>
        <span className={styles['afterResume']}>{countCredits(lead.attempts)} credits</span>
      </span>
    </>
  );
}

function WaitingCells() {
  return (
    <>
      <span />
      <span />
      <span />
    </>
  );
}

function LeadCells({ lead, index }: { lead: Lead; index: number }) {
  if (index < 3) {
    return <AnsweredCells lead={lead} />;
  }
  return index === 3 ? <CrashedCells lead={lead} /> : <WaitingCells />;
}

export function HeroSheet() {
  return (
    <div className={`${styles['layer']} ${styles['sheet']}`}>
      <div className={styles['sheetHeader']}>
        {columnNames.map((name) => (
          <span key={name}>{name}</span>
        ))}
      </div>
      {sampleLeads.map((lead, index) => (
        <div key={lead.name} className={styles['sheetRow']} data-active={index === 3}>
          <span>{index + 1}</span>
          <span>{lead.name}</span>
          <span>{lead.company}</span>
          <LeadCells lead={lead} index={index} />
        </div>
      ))}
      <div className={styles['sheetRow']}>
        <span>{sampleLeads.length + 1}</span>
        <span>{waitingLead.name}</span>
        <span>{waitingLead.company}</span>
        <WaitingCells />
      </div>
    </div>
  );
}
