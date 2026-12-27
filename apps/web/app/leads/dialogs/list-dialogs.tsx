import type { Lead, ListColumn } from '@swift-wing/shared';
import { useNavigate, useRevalidator } from 'react-router';
import { ConfirmDialog } from '../../components/confirm-dialog.tsx';
import { formatCount, formatNumber } from '../../format-count.ts';
import { nameLead } from '../describe-cell.ts';
import { useList } from '../list-context.tsx';
import type { ListDialog } from '../list-context.tsx';
import { noSelection, setSelected, writeSelection } from '../selection.ts';
import { sendListCommand } from '../store/list-api.ts';
import { dropColumn } from '../view-rules.ts';
import { NameDialog } from './name-dialog.tsx';

type DialogProps<Extra = object> = Extra & { onClose: () => void };

function RenameList({ onClose }: DialogProps) {
  const { listId, state } = useList();
  const { revalidate } = useRevalidator();
  return (
    <NameDialog
      title="Rename list"
      label="List name"
      name={state.head.name}
      onClose={onClose}
      onSave={async (name) => {
        const { error } = await sendListCommand(listId, { intent: 'rename-list', name });
        if (error !== undefined) {
          return error;
        }
        await revalidate();
        return null;
      }}
    />
  );
}

function DeleteList({ onClose }: DialogProps) {
  const { listId, state } = useList();
  const { leadCount, name } = state.head;
  const navigate = useNavigate();
  const leads =
    leadCount === 0
      ? 'It leaves any live list it is in.'
      : `Its ${formatCount(leadCount, 'lead')} go with it, and leave any live list they are in.`;
  return (
    <ConfirmDialog
      title={`Delete ${name}?`}
      button="Delete list"
      busyButton="Deleting"
      isDanger
      onClose={onClose}
      onConfirm={async () => {
        const { error } = await sendListCommand(listId, { intent: 'delete-list' });
        if (error === undefined) {
          await navigate('/lists');
        }
        return error ?? null;
      }}
    >
      {`${leads} Runs that are going will end.`}
    </ConfirmDialog>
  );
}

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

const finalStatuses: readonly string[] = ['finished', 'ended', 'ending'];

function DeleteColumn({ column, onClose }: DialogProps<{ column: ListColumn }>) {
  const { changeView, listId, state, store } = useList();
  const isFilled = state.head.runBar?.runs.some(
    ({ columnId, status }) => columnId === column.id && !finalStatuses.includes(status),
  );
  return (
    <ConfirmDialog
      title={`Delete ${column.name}?`}
      button="Delete column"
      busyButton="Deleting"
      isDanger
      onClose={onClose}
      onConfirm={async () => {
        const { error } = await sendListCommand(listId, {
          intent: 'delete-column',
          columnId: column.id,
        });
        await store.refresh();
        if (error === undefined) {
          changeView((view) => dropColumn(view, column.key));
        }
        return error ?? null;
      }}
    >
      {`Its values go too. Credits already used are not given back.${isFilled === true ? ' Its run ends.' : ''}`}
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
        say({ tone: 'plain', title: `${formatCount(value.deletedCount, 'lead')} deleted` });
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
  const { listId, say, state } = useList();
  const { chosen, count, words } = useChosenLeads(leads);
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
        const title =
          value.leadCount === 0
            ? 'Nobody was added to do not contact'
            : `${count === 1 ? words : formatCount(value.leadCount, 'lead')} will not be contacted`;
        say({
          tone: value.leadCount === 0 ? 'failed' : 'plain',
          title,
          text:
            value.leadCount === 0
              ? 'A lead needs an email, a LinkedIn URL, or a name and a company.'
              : `${state.head.name} keeps the lead${count === 1 ? '' : 's'}. Workflows and ads leave ${count === 1 ? 'it' : 'them'} out.`,
        });
        return null;
      }}
    >
      {count === 1
        ? 'This person is left out of every workflow and audience in this workspace, also when another list has them.'
        : `These ${formatNumber(count)} people are left out of every workflow and audience in this workspace, also when another list has them.`}
    </ConfirmDialog>
  );
}

type ListDialogsProps = { dialog: ListDialog | null; onClose: () => void };

export function ListDialogs({ dialog, onClose }: ListDialogsProps) {
  switch (dialog?.kind) {
    case 'rename-list':
      return <RenameList onClose={onClose} />;
    case 'delete-list':
      return <DeleteList onClose={onClose} />;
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
