import { randomBytes } from 'node:crypto';
import { Client } from 'pg';

export async function createEmptyDatabase(serverConnectionString: string, settings = '') {
  const name = `test_${randomBytes(8).toString('hex')}`;
  const client = new Client({ connectionString: serverConnectionString });
  await client.connect();
  try {
    await client.query(`create database ${name} ${settings}`);
  } finally {
    await client.end();
  }
  const url = new URL(serverConnectionString);
  url.pathname = `/${name}`;
  return url.href;
}
