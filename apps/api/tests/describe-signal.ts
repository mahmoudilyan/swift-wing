export function describeSignal({ listId, siteId }: { listId: string; siteId: string }) {
  return {
    name: 'Sent a form',
    sheetId: listId,
    settings: { kind: 'form_sent', siteId, pathContains: '' },
    actions: [{ type: 'call_webhook', url: 'https://hooks.example.com/in' }],
  };
}
