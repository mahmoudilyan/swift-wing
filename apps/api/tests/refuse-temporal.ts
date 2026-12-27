import { once } from 'node:events';
import { createServer } from 'node:http2';
import type { TemporalSettings } from '@swift-wing/workflows/client';

const unimplemented = 12;

export async function startRefusingTemporal(): Promise<{
  temporal: TemporalSettings;
  stop: () => void;
}> {
  const server = createServer();
  const sessions = new Set<{ destroy: () => void }>();
  server.on('session', (session) => sessions.add(session));
  server.on('stream', (stream) => {
    stream.respond(
      { 'content-type': 'application/grpc', 'grpc-status': unimplemented },
      { endStream: true },
    );
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  const port = typeof address === 'object' ? address?.port : undefined;
  return {
    temporal: { address: `127.0.0.1:${String(port)}`, namespace: 'default' },
    stop: () => {
      for (const session of sessions) {
        session.destroy();
      }
      server.close();
    },
  };
}
