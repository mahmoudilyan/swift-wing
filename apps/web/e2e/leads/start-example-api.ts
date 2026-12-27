import { createServer } from 'node:http';
import { json } from 'node:stream/consumers';
import { z } from 'zod';

const { E2E_LEADS_API_PORT = '4338' } = process.env;

const answersSchema = z.record(
  z.string(),
  z.object({ status: z.number().default(200), body: z.unknown() }),
);

type SeenRequest = { place: string; query: string; body: unknown };

let answers: z.output<typeof answersSchema> = {};
let requests: SeenRequest[] = [];

const controls: Record<string, (body: unknown) => unknown> = {
  'GET /health': () => ({ status: 'ok' }),
  'GET /test/requests': () => requests,
  'POST /test/start': (body) => {
    answers = answersSchema.parse(body);
    requests = [];
    return {};
  },
  'POST /test/change': (body) => {
    answers = { ...answers, ...answersSchema.parse(body) };
    return {};
  },
};

const server = createServer((request, response) => {
  async function answer() {
    const { pathname, search } = new URL(request.url ?? '/', 'http://localhost');
    const place = `${request.method ?? 'GET'} ${pathname}`;
    const body: unknown =
      request.headers['content-type'] === 'application/json' ? await json(request) : null;
    const control = controls[place];
    if (control !== undefined) {
      return { status: 200, body: control(body) };
    }
    requests.push({ place, query: search, body });
    return answers[place] ?? { status: 404, body: { error: 'Nothing is here.' } };
  }

  void answer().then(({ body, status }) => {
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(JSON.stringify(body));
  });
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close());
}

server.listen(Number(E2E_LEADS_API_PORT), '127.0.0.1');
