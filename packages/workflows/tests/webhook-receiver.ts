import { createServer } from 'node:http';
import type { IncomingHttpHeaders } from 'node:http';
import { text } from 'node:stream/consumers';

type Answer = number | { status: number; headers: Record<string, string> };
export type ReceivedCall = { path: string; headers: IncomingHttpHeaders; body: string };

export async function startWebhookReceiver() {
  const calls: ReceivedCall[] = [];
  let choose: (call: ReceivedCall, count: number) => Answer = () => 204;
  const server = createServer((request, response) => {
    void text(request).then((body) => {
      const call = { path: request.url ?? '', headers: request.headers, body };
      calls.push(call);
      const answer = choose(call, calls.length);
      const { status, headers } =
        typeof answer === 'number' ? { status: answer, headers: {} } : answer;
      response.writeHead(status, headers).end();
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
