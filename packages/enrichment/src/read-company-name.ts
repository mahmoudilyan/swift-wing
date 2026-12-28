import { foldText } from '@swift-wing/shared';

const longestName = 120;
const separator = /\s+[|\-–—•·:]+\s+|\s*\|\s*/u;
const genericTitles = new Set(
  [
    '403 forbidden',
    '404 not found',
    'coming soon',
    'default title',
    'home',
    'home page',
    'homepage',
    'index',
    'just a moment',
    'main',
    'my shop',
    'my store',
    'online shop',
    'online store',
    'opening soon',
    'shop',
    'store',
    'untitled',
    'welcome',
    'الرئيسية',
    'الصفحة الرئيسية',
    'المتجر',
    'قريبا',
    'متجر',
    'متجر الكتروني',
    'متجر إلكتروني',
    'متجري',
  ].map(foldText),
);

export function readCompanyName(title: string, domain: string) {
  const name = title
    .replaceAll(/[\s\p{Cc}\p{Bidi_Control}]+/gu, ' ')
    .trim()
    .split(separator)
    .map((part) => part.trim())
    .find((part) => {
      const folded = foldText(part);
      return folded !== '' && !genericTitles.has(folded);
    });
  return name === undefined ? domain : name.slice(0, longestName).trim();
}
