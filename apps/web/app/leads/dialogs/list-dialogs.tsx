import type { Lead, ListColumn } from '@swift-wing/shared';
import { useEffect } from 'react';
import { useNavigate, useRevalidator } from 'react-router';
import { ConfirmDialog } from '../../components/confirm-dialog.tsx';
import { formatCount, formatNumber } from '../../format-count.ts';
import { describeBlockedLeads } from '../describe-blocked-leads.ts';
import { describeDeletedDates, forgetLeads } from '../describe-agreement.ts';
import { nameLead } from '../describe-cell.ts';
import { keepFocus } from '../keep-focus.ts';
import { useList } from '../list-context.tsx';
import type { ListDialog } from '../list-context.tsx';
import { noSelection, setSelected, writeSelection } from '../selection.ts';
import { sendListCommand } from '../store/list-api.ts';
import { dropColumn } from '../view-rules.ts';
import { NameDialog } from './name-dialog.tsx';

type DialogProps<Extra = object> = Extra & { onClose: () => void };

function hasName(columns: readonly ListColumn[], own: ListColumn, name: string) {
  return columns.some(
    (column) =>
      column.id !== own.id && column.name.trim().toLowerCase() === name.trim().toLowerCase(),
  );
}

function RenameColumn({ column, onClose }: DialogProps<{ column: ListColumn }>) {
  const { listId, state, store } = useList();
  return (
    <NameDialog
      title="Rename column"
      label="Column name"
      name={column.name}
      findProblem={(name) =>
        hasName(state.head.columns, column, name) ? 'Another column has this name.' : undefined
      }
      onClose={onClose}
      onSave={async (name) => {
        const { error } = await sendListCommand(listId, {
          intent: 'rename-column',
          columnId: column.id,
          name,
        });
        await store.refresh();
        return error ?? null;
      }}
    />
  );
}

function describeLostAgreement({ field }: ListColumn, columns: readonly ListColumn[]) {
  if (field === 'agreed_to_ads_on') {
    return ' The dates go from this list only. To stop ads for somebody everywhere, put them on do not contact.';
  }
  const hasDates = columns.some((column) => column.field === 'agreed_to_ads_on');
  return field === 'ads_agreement' && hasDates
    ? ' Without it, the dates in this list do not count.'
    : '';
}

const finalStatuses: readonly string[] = ['finished', 'ended', 'ending'];

function DeleteColumn({ column, onClose }: DialogProps<{ column: ListColumn }>) {
  const { changeView, listId, say, state, store } = useList();
  const isFilled = state.head.runBar?.runs.some(
    ({ columnId, status }) => columnId === column.id && !finalStatuses.includes(status),
  );
  useEffect(() => keepFocus, []);
  return (
    <ConfirmDialog
      title={`Delete ${column.name}?`}
      button="Delete column"
      busyButton="Deleting"
      isDanger
      onClose={onClose}
      onConfirm={async () => {
        const { error, value } = await sendListCommand(listId, {
          intent: 'delete-column',
          columnId: column.id,
        });
        await store.refresh();
        if (value === undefined) {
          return error;
        }
        changeView((view) => dropColumn(view, column.key));
        say((message) => describeDeletedDates(value.deletedDateCount) ?? message);
        return null;
      }}
    >
      {`Its values go too. Credits already used are not given back.${isFilled === true ? ' Its run ends.' : ''}${describeLostAgreement(column, state.head.columns)}`}
    </ConfirmDialog>
  );
}

type LeadsProps = DialogProps<{ leads: readonly Lead[] | null }>;

function useChosenLeads(leads: readonly Lead[] | null) {
  const { selectedCount, selection, state } = useList();
  const [only, ...others] = leads ?? [];
  const count = leads?.length ?? selectedCount;
  const isOne = only !== undefined && others.length === 0;
  return {
    count,
    chosen:
      leads === null
        ? selection
        : setSelected(
            noSelection,
            leads.map(({ id }) => id),
            true,
          ),
    words: isOne ? nameLead(only, state.head.columns) : formatCount(count, 'lead'),
  };
}

function DeleteLeads({ leads, onClose }: LeadsProps) {
  const { addressOf, listId, say, select } = useList();
  const { chosen, count, words } = useChosenLeads(leads);
  const { revalidate } = useRevalidator();
  const navigate = useNavigate();
  return (
    <ConfirmDialog
      title={`Delete ${words}?`}
      button={count === 1 ? 'Delete lead' : 'Delete leads'}
      busyButton="Deleting"
      isDanger
      onClose={onClose}
      onConfirm={async () => {
        const { error, value } = await sendListCommand(listId, {
          intent: 'delete-leads',
          selection: writeSelection(chosen),
        });
        if (value === undefined) {
          return error;
        }
        select(() => noSelection);
        await navigate(addressOf(''), { replace: true });
        await revalidate();
        say((message) => ({
          ...{ tone: 'plain', title: `${formatCount(value.deletedCount, 'lead')} deleted` },
          ...(chosen.kind === 'rows' ? forgetLeads(message?.agreement, [...chosen.rowIds]) : {}),
        }));
        return null;
      }}
    >
      {count === 1
        ? 'Its answers go too. Credits already used are not given back.'
        : 'Their answers go too. Credits already used are not given back.'}
    </ConfirmDialog>
  );
}

export const mostNotContacted = 1000;

function DoNotContact({ leads, onClose }: LeadsProps) {
  const { listId, moments, say, state } = useList();
  const { chosen, count, words } = useChosenLeads(leads);
  useEffect(() => keepFocus, []);
  return (
    <ConfirmDialog
      title={`Don't contact ${words}?`}
      button="Don't contact"
      busyButton="Saving"
      onClose={onClose}
      onConfirm={async () => {
        const leadIds = chosen.kind === 'rows' ? [...chosen.rowIds] : [];
        const { error, value } = await sendListCommand(listId, {
          intent: 'do-not-contact',
          leadIds,
        });
        if (value === undefined) {
          return error;
        }
        const { leadCount } = value;
        const blocked = { count, leadCount, listName: state.head.name, moments, words };
        say((message) => ({
          ...describeBlockedLeads(blocked),
          ...forgetLeads(message?.agreement, leadCount === 0 ? [] : leadIds),
        }));
        return null;
      }}
    >
      {count === 1
        ? 'This lead is left out of every workflow and audience in this workspace, also when another list has it.'
        : `These ${formatNumber(count)} leads are left out of every workflow and audience in this workspace, also when another list has them.`}
    </ConfirmDialog>
  );
}

type ListDialogsProps = { dialog: ListDialog | null; onClose: () => void };

export function ListDialogs({ dialog, onClose }: ListDialogsProps) {
  switch (dialog?.kind) {
    case 'rename-column':
      return <RenameColumn column={dialog.column} onClose={onClose} />;
    case 'delete-column':
      return <DeleteColumn column={dialog.column} onClose={onClose} />;
    case 'delete-leads':
      return <DeleteLeads leads={dialog.leads} onClose={onClose} />;
    case 'do-not-contact':
      return <DoNotContact leads={dialog.leads} onClose={onClose} />;
    default:
      return null;
  }
}
