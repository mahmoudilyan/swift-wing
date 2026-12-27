import { startPostgres } from '@swift-wing/database-testing';

export default async function provideTestServer() {
  const { connectionString, stop } = await startPostgres();
  process.env['TEST_DATABASE_SERVER_URL'] = connectionString;
  return stop;
}
