import { once } from 'node:events';
import { createServer } from 'node:http';
import { readyPath } from '@swift-wing/shared';

type HealthServerOptions = { isReady: () => Promise<boolean>; port: number };

async function readStatus(url: string | undefined, isReady: () => Promise<boolean>) {
  if (url !== readyPath) {
    return 404;
  }
  return (await isReady()) ? 200 : 503;
}

export async function startHealthServer({ isReady, port }: HealthServerOptions) {
  const server = createServer((request, response) => {
    void readStatus(request.url, isReady).then((status) => response.writeHead(status).end());
  });
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  return {
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}
