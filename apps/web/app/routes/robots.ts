import { appOrigin } from '../app-origin.server.ts';
import { writeRobots } from '../landing/search-files.ts';

export function loader() {
  return new Response(writeRobots(appOrigin), {
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });
}
