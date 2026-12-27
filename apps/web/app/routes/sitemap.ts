import { appOrigin } from '../app-origin.server.ts';
import { writeSitemap } from '../landing/search-files.ts';

export function loader() {
  if (appOrigin === null) {
    return new Response('Not found', { status: 404 });
  }
  return new Response(writeSitemap(appOrigin), {
    headers: { 'content-type': 'application/xml; charset=utf-8' },
  });
}
