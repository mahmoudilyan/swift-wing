import { parseEnvironment } from '@swift-wing/shared';
import { buildServer } from './build-server.ts';
import { environmentSchema } from './environment.ts';

const { CLERK_PUBLISHABLE_KEY, CLERK_SECRET_KEY, HOST, PORT } = parseEnvironment(
  environmentSchema,
  process.env,
);
const server = buildServer({
  clerk: {
    publishableKey: CLERK_PUBLISHABLE_KEY,
    secretKey: CLERK_SECRET_KEY,
  },
  logger: true,
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => void server.close());
}

await server.listen({ host: HOST, port: PORT });
