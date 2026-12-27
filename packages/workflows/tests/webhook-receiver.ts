import { createServer } from 'node:http';
import type { IncomingHttpHeaders } from 'node:http';
import { text } from 'node:stream/consumers';

export type ReceivedCall = { path: string; headers: IncomingHttpHeaders; body: string };

export async function startWebhookReceiver() {
  const calls: ReceivedCall[] = [];
  let choose: (call: ReceivedCall, count: number) => number = () => 204;
  const server = createServer((request, response) => {
    void text(request).then((body) => {
      const call = { path: request.url ?? '', headers: request.headers, body };
      calls.push(call);
      response.writeHead(choose(call, calls.length)).end();
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  const port = typeof address === 'object' ? (address?.port ?? 0) : 0;
  return {
    url: `http://127.0.0.1:${String(port)}`,
    calls,
    answerWith: (change: typeof choose) => {
      choose = change;
    },
    reset: () => {
      calls.length = 0;
      choose = () => 204;
    },
    stop: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
