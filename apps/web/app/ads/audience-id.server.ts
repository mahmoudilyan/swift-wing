import { data } from 'react-router';
import { z } from 'zod';

export function requireAudienceId(text: string) {
  const { data: id } = z.uuid().safeParse(text);
  if (id === undefined) {
    throw data(null, { status: 404 });
  }
  return id;
}
