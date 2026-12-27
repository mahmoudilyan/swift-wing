import type { Lead } from '@swift-wing/shared';
import { PhoneRow, StatusBadge } from '@swift-wing/ui';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { nameLead } from '../describe-cell.ts';
import { useList } from '../list-context.tsx';
import { draftKey, findLeadAt } from '../store/list-state.ts';
import { useRowWindow } from '../use-row-window.ts';
import { describeLine, describeRole } from './describe-lead.ts';
import classes from './phone-leads.module.css';

const rowRem = 5.5625;

function PhoneLeadRow({ lead }: { lead: Lead }) {
  const { addressOf, state } = useList();
  const { columns } = state.head;
  const line = describeLine(
    lead,
    columns,
    ({ id }) => state.drafts.get(draftKey(lead.id, id))?.value,
  );
  const role = describeRole(lead, columns);
  return (
    <PhoneRow
      component={Link}
      to={addressOf(`/leads/${lead.id}`)}
      preventScrollReset
      discover="none"
      isOneLine
      title={nameLead(lead, columns)}
      note={role === '' ? undefined : role}
      state={
        line === null ? undefined : <StatusBadge status={line.status}>{line.words}</StatusBadge>
      }
    />
  );
}

export function PhoneLeads() {
  const { state, store } = useList();
  const [rows, setRows] = useState<HTMLElement | null>(null);
  const rowCount = state.matchCount;
  const { first, isVisible, last } = useRowWindow({ rows, scroller: null, rowRem, rowCount });

  useEffect(() => {
    if (isVisible) {
      store.show({ first, last });
    }
  }, [first, isVisible, last, store]);

  const shown = Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => first + index);
  return (
    <ul
      ref={setRows}
      role="list"
      aria-label="Leads"
      className={classes['rows']}
      style={{
        paddingTop: `${first * rowRem}rem`,
        paddingBottom: `${Math.max(0, rowCount - 1 - last) * rowRem}rem`,
      }}
    >
      {shown.map((index) => {
        const lead = findLeadAt(state, index);
        return (
          <li
            key={index}
            aria-setsize={rowCount}
            aria-posinset={index + 1}
            aria-busy={lead === undefined ? true : undefined}
            className={classes['row']}
          >
            {lead !== undefined && <PhoneLeadRow lead={lead} />}
          </li>
        );
      })}
    </ul>
  );
}
