import { leadPageSchema, liveLeadsSchema, writeLeadView } from '@swift-wing/shared';
import type { EditedLead, LeadPage, LeadView, LiveLeads } from '@swift-wing/shared';
import { readJson, sendCommand } from '../../send-command.ts';
import type { Answer } from '../../send-command.ts';
import { listAnswerSchemas } from '../list-commands.ts';
import type { ListAnswer, ListCommand, ListIntent } from '../list-commands.ts';

export type CellEdit = { leadId: string; columnId: string; value: string };

type RowsRequest = { view: LeadView; offset: number; limit: number };

export type ListApi = {
  loadRows: (request: RowsRequest, signal: AbortSignal) => Promise<LeadPage | undefined>;
  loadLive: (leadIds: readonly string[], signal: AbortSignal) => Promise<LiveLeads | undefined>;
  saveCell: (edit: CellEdit) => Promise<Answer<EditedLead>>;
};

export function sendListCommand<Intent extends ListIntent>(
  listId: string,
  command: Extract<ListCommand, { intent: Intent }>,
  signal?: AbortSignal,
): Promise<Answer<ListAnswer<Intent>>> {
  const intent: Intent = command.intent;
  return sendCommand<ListAnswer<Intent>>({
    address: `/lists/${listId}/commands`,
    body: command,
    schema: listAnswerSchemas[intent],
    ...(signal === undefined ? {} : { signal }),
  });
}

export function createListApi(listId: string): ListApi {
  return {
    loadRows: ({ limit, offset, view }, signal) => {
      const query = new URLSearchParams([
        ...writeLeadView(view),
        ['offset', String(offset)],
        ['limit', String(limit)],
      ]);
      return readJson(`/lists/${listId}/rows?${query.toString()}`, leadPageSchema, signal);
    },
    loadLive: (leadIds, signal) =>
      readJson(`/lists/${listId}/live?rows=${leadIds.join(',')}`, liveLeadsSchema, signal),
    saveCell: (edit) => sendListCommand(listId, { intent: 'edit-cell', ...edit }),
  };
}
