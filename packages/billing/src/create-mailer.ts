import { createTransport } from 'nodemailer';
import type { EmailSettings } from './read-settings.ts';

export type Email = { to: string; subject: string; text: string };

export type Mailer = { send: (email: Email) => Promise<void>; close: () => void };

const patienceMs = 10_000;

export function createMailer({ from, url }: Pick<EmailSettings, 'from' | 'url'>): Mailer {
  const transport = createTransport(
    {
      url,
      connectionTimeout: patienceMs,
      greetingTimeout: patienceMs,
      socketTimeout: patienceMs,
    },
    { from },
  );
  return {
    async send(email) {
      await transport.sendMail(email);
    },
    close: () => {
      transport.close();
    },
  };
}
