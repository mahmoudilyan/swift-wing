import { once } from 'node:events';
import { createServer } from 'node:net';
import type { Socket } from 'node:net';
import { afterAll, expect, test } from 'vitest';
import { createMailer } from './create-mailer.ts';

const received: string[] = [];

function answer(socket: Socket, line: string) {
  if (line.startsWith('EHLO')) {
    socket.write('250 mail.example.com\r\n');
  } else if (line.startsWith('RCPT') && line.includes('refused')) {
    socket.write('550 No such user\r\n');
  } else if (line === 'DATA') {
    socket.write('354 Go on\r\n');
  } else if (/^(MAIL|RCPT|RSET|QUIT|\.$)/.test(line)) {
    socket.write('250 OK\r\n');
  }
}

const server = createServer((socket) => {
  socket.setEncoding('utf8').write('220 mail.example.com\r\n');
  socket.on('data', (chunk: string) => {
    for (const line of chunk.split('\r\n').filter((text) => text !== '')) {
      received.push(line);
      answer(socket, line);
    }
  });
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
const port = typeof address === 'object' && address !== null ? address.port : 0;
const mailer = createMailer({
  from: 'Swiftwing <hello@example.com>',
  url: `smtp://127.0.0.1:${port}?ignoreTLS=true`,
});

afterAll(() => {
  mailer.close();
  server.close();
});

test('sends plain text from the configured address', async () => {
  await mailer.send({ to: 'ada@example.com', subject: 'No credits left', text: 'Runs wait.' });

  expect(received).toEqual(
    expect.arrayContaining([
      'RCPT TO:<ada@example.com>',
      'From: Swiftwing <hello@example.com>',
      'Subject: No credits left',
      'Runs wait.',
    ]),
  );
});

test('fails when the server refuses the address', async () => {
  await expect(
    mailer.send({ to: 'refused@example.com', subject: 'Hello', text: 'Hello' }),
  ).rejects.toThrow('No such user');
});
