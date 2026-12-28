function findSender(request: Request, { host }: URL) {
  const sender = URL.parse(request.headers.get('referer') ?? '');
  return sender?.host === host ? sender : null;
}

export function findReturnPath(request: Request, url: URL) {
  const page = request.method === 'GET' ? url : findSender(request, url);
  return page === null ? '/lists' : `${page.pathname.replace(/^\/{2,}/, '/')}${page.search}`;
}
