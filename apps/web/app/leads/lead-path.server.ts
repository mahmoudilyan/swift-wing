export function leadPath({ leadId, listId }: { leadId: string; listId: string }) {
  return `/lists/${encodeURIComponent(listId)}/rows/${encodeURIComponent(leadId)}`;
}
