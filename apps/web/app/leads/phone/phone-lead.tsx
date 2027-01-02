import type { LeadDetail, ListColumn } from '@swift-wing/shared';
import { Button, FactList, FactRow, IconButton, Menu, PageBar } from '@swift-wing/ui';
import { useEffect, useId, useRef, useState } from 'react';
import { TextLink } from '../../components/text-action.tsx';
import { formatNumber } from '../../format-count.ts';
import { nameLead, readCell, readField, readValue } from '../describe-cell.ts';
import { describeLatestSignal } from '../describe-latest-signal.ts';
import { useList } from '../list-context.tsx';
import { ListMessage } from '../message-notice.tsx';
import { describeLookup, listFacts } from '../panels/describe-lookup.ts';
import { RetryButton } from '../panels/retry-button.tsx';
import { useClosing } from '../panels/use-closing.ts';
import { describeRole } from './describe-lead.ts';
import { EditValues } from './edit-values.tsx';
import classes from './phone-lead.module.css';

type PhoneLeadProps = { detail: LeadDetail; onChanged: () => Promise<void> };

const titleFields: readonly ListColumn['field'][] = ['name', 'job_title', 'company'];

function ContactButtons({ detail: { lead } }: Pick<PhoneLeadProps, 'detail'>) {
  const { columns } = useList().state.head;
  const email = readField(lead, columns, 'work_email');
  const phone = readField(lead, columns, 'phone');
  return (
    <div className={classes['contact']}>
      <Button
        component="a"
        {...(email === ''
          ? {}
          : { href: `mailto:${encodeURIComponent(email).replaceAll('%40', '@')}` })}
        variant="primary"
        size="form"
        icon="mail"
        isWide
        disabled={email === ''}
      >
        Email
      </Button>
      <Button
        component="a"
        {...(phone === '' ? {} : { href: `tel:${phone.replaceAll(/[^\d+]/gu, '')}` })}
        size="form"
        icon="phone"
        isWide
        disabled={phone === ''}
      >
        Call
      </Button>
    </div>
  );
}

function Values({ detail }: Pick<PhoneLeadProps, 'detail'>) {
  const { columns } = useList().state.head;
  const shown = columns.filter(({ field }) => !titleFields.includes(field));
  if (shown.length === 0) {
    return null;
  }
  return (
    <div className={classes['section']}>
      <FactList>
        {shown.map((column) => {
          const value =
            column.kind === 'waterfall'
              ? describeLookup(detail, column).value
              : readValue(detail.lead, column);
          return (
            <FactRow key={column.id} name={column.name}>
              {value === '' ? 'Empty' : value}
            </FactRow>
          );
        })}
      </FactList>
    </div>
  );
}

function LatestSignal({ lead }: Pick<LeadDetail, 'lead'>) {
  const { moments } = useList();
  const { latestSignal } = lead;
  return latestSignal === null ? null : (
    <div className={classes['section']}>
      <FactList>
        <FactRow name="Latest signal">
          <TextLink to={`/signals/hits/${latestSignal.hitId}`}>
            {describeLatestSignal(latestSignal, moments)}
          </TextLink>
        </FactRow>
      </FactList>
    </div>
  );
}

function describeResult({ value, note }: ReturnType<typeof describeLookup>, isFound: boolean) {
  return isFound ? (note ?? 'Found') : value;
}

function Lookup({ column, detail, onChanged }: PhoneLeadProps & { column: ListColumn }) {
  const { lead } = detail;
  const id = useId();
  const view = describeLookup(detail, column);
  const { isLive } = useList().state.head;
  return (
    <section aria-labelledby={id} className={classes['section']}>
      <h3 id={id} className={classes['sectionTitle']}>{`${column.name} lookup`}</h3>
      <FactList>
        <FactRow name="Result">{describeResult(view, readValue(lead, column) !== '')}</FactRow>
        {listFacts(view.lookup).map(({ isTotal, name, value }) => (
          <FactRow key={name} name={name} isTotal={isTotal}>
            {value}
          </FactRow>
        ))}
      </FactList>
      {view.canRetry && !isLive && (
        <RetryButton lead={lead} column={column} onRetried={onChanged} />
      )}
    </section>
  );
}

function hasResult({ lead, lookups }: LeadDetail, column: ListColumn) {
  const { isTyped, status } = readCell(lead, column);
  return (
    column.kind === 'waterfall' &&
    !isTyped &&
    (status !== 'not_run' || lookups.some(({ columnId }) => columnId === column.id))
  );
}

function LeadActions({ detail: { lead }, onEdit }: { detail: LeadDetail; onEdit: () => void }) {
  const { ask, state } = useList();
  const { isLive } = state.head;
  return (
    <Menu width={224} position="bottom-end">
      <Menu.Target>
        <IconButton icon="more" size="phone" label="More" />
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item disabled={isLive} onClick={onEdit}>
          Edit values
        </Menu.Item>
        <Menu.Item
          onClick={() => {
            ask({ kind: 'do-not-contact', leads: [lead] });
          }}
        >
          Don&apos;t contact
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item
          data-danger
          disabled={isLive}
          onClick={() => {
            ask({ kind: 'delete-leads', leads: [lead] });
          }}
        >
          Delete lead
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}

export function PhoneLead({ detail, onChanged }: PhoneLeadProps) {
  const { message, state } = useList();
  const [messageBefore] = useState(message);
  const close = useClosing();
  const root = useRef<HTMLDivElement>(null);
  const [isEditing, setIsEditing] = useState(false);
  const { lead, leadCount } = detail;
  const { columns } = state.head;
  const role = describeRole(lead, columns);

  useEffect(() => {
    root.current?.querySelector('h1')?.focus({ preventScroll: true });
  }, []);

  return (
    <div ref={root} className={classes['root']}>
      <PageBar
        title={
          isEditing
            ? 'Edit values'
            : `Lead ${formatNumber(lead.number)} of ${formatNumber(leadCount)}`
        }
        phoneParent={
          <IconButton
            icon="arrow-left"
            size="phone"
            label={isEditing ? 'Back to the lead' : 'Back to the list'}
            onClick={() => {
              if (isEditing) {
                setIsEditing(false);
              } else {
                close();
              }
            }}
          />
        }
        phoneAction={
          isEditing ? undefined : (
            <LeadActions
              detail={detail}
              onEdit={() => {
                setIsEditing(true);
              }}
            />
          )
        }
      />
      {isEditing ? (
        <EditValues
          lead={lead}
          onDone={() => {
            setIsEditing(false);
            void onChanged();
          }}
        />
      ) : (
        <>
          {message !== messageBefore && <ListMessage />}
          <div className={classes['person']}>
            <h2 className={classes['name']}>{nameLead(lead, columns)}</h2>
            {role !== '' && <p className={classes['role']}>{role}</p>}
            <ContactButtons detail={detail} />
          </div>
          <Values detail={detail} />
          <LatestSignal lead={lead} />
          {columns
            .filter((column) => hasResult(detail, column))
            .map((column) => (
              <Lookup key={column.id} column={column} detail={detail} onChanged={onChanged} />
            ))}
        </>
      )}
    </div>
  );
}
