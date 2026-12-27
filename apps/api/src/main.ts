import { parseEnvironment } from '@swift-wing/shared';
import { buildServer } from './build-server.ts';
import { environmentSchema } from './environment.ts';

const { HOST, PORT } = parseEnvironment(environmentSchema, process.env);
const server = buildServer({ logger: true });

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => void server.close());
}

await server.listen({ host: HOST, port: PORT });
