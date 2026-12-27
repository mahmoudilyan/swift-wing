const allowedPaths = [
  '/$',
  '/assets/',
  '/open-graph.png',
  '/favicon.svg',
  '/apple-touch-icon.png',
  '/sitemap.xml',
];

export function writeRobots(origin: string | null) {
  return [
    'User-agent: *',
    ...allowedPaths.map((path) => `Allow: ${path}`),
    'Disallow: /',
    ...(origin === null ? [] : ['', `Sitemap: ${origin}/sitemap.xml`]),
    '',
  ].join('\n');
}

export function writeSitemap(origin: string) {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    `  <url><loc>${origin}/</loc></url>`,
    '</urlset>',
    '',
  ].join('\n');
}
