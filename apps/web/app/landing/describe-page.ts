import type { MetaDescriptor } from 'react-router';
import { licenseUrl, sourceUrl } from './landing-links.ts';

const headline = 'Lead enrichment that finishes the list';

const description =
  'Open source lead enrichment. Upload a CSV, pick what to find, and set a spending limit. Runs retry timeouts and resume after a crash.';

function describeSoftware(origin: string | null) {
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'Swiftwing',
    description,
    ...(origin === null ? {} : { url: `${origin}/` }),
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    license: licenseUrl,
    sameAs: sourceUrl,
  };
}

function describeAddress(origin: string): MetaDescriptor[] {
  return [
    { tagName: 'link', rel: 'canonical', href: `${origin}/` },
    { property: 'og:url', content: `${origin}/` },
    { property: 'og:image', content: `${origin}/open-graph.png` },
    { property: 'og:image:width', content: '1200' },
    { property: 'og:image:height', content: '630' },
    { property: 'og:image:alt', content: 'Swiftwing: lead enrichment that finishes the list.' },
  ];
}

export function describePage(origin: string | null): MetaDescriptor[] {
  return [
    { title: `${headline} | Swiftwing` },
    { name: 'description', content: description },
    { name: 'theme-color', content: '#1864ab' },
    { property: 'og:type', content: 'website' },
    { property: 'og:site_name', content: 'Swiftwing' },
    { property: 'og:locale', content: 'en_US' },
    { property: 'og:title', content: headline },
    { property: 'og:description', content: description },
    { name: 'twitter:card', content: 'summary_large_image' },
    ...(origin === null ? [] : describeAddress(origin)),
    { 'script:ld+json': describeSoftware(origin) },
  ];
}
