import type { Database } from '../create-database.ts';
import { notices } from '../schema/index.ts';
import type { noticeKind } from '../schema/index.ts';

export type NewNotice = {
  workspaceId: string;
  kind: (typeof noticeKind.enumValues)[number];
  key: string;
  subject: string;
  text: string;
  path: `/${string}`;
};

export async function recordNotice(
  database: Pick<Database, 'insert'>,
  notice: NewNotice,
): Promise<boolean> {
  const { rowCount } = await database
    .insert(notices)
    .values(notice)
    .onConflictDoNothing({ target: [notices.workspaceId, notices.key] });
  return rowCount === 1;
}
