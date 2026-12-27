export function findReturnPath(request: Request, url: URL) {
  const page = request.method === 'GET' ? url : URL.parse(request.headers.get('referer') ?? '');
  return page === null ? '/lists' : `${page.pathname}${page.search}`;
}
