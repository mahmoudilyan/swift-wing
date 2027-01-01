import { readRetryAfter } from './asks-to-slow-down.ts';
import type { Page } from './fetch-page.ts';
import type { Turns } from './open-turns.ts';
import type { Visit } from './visit-page.ts';

type CountOptions = {
  now: () => Date;
  turns: Pick<Turns, 'notePause'>;
  visit: (url: string) => Promise<Visit>;
};

const productList = '/wp-json/wc/store/v1/products?per_page=1&min_price=1';
const priceLength = 200;

function readListedCount(answer: Visit) {
  if (answer.kind !== 'page' || answer.status !== 200) {
    return null;
  }
  const total = answer.headers['x-wp-total'];
  return typeof total === 'string' && /^\d{1,9}$/.test(total) ? Number(total) : null;
}

function hasPrice(text: string) {
  const words = text.replaceAll(/<[^<>]*(?:>|$)|&#?\w+;/g, ' ');
  const [number = ''] = /[\d٠-٩][\d٠-٩.,٫٬]*/.exec(words) ?? [];
  return /[1-9١-٩]/.test(number);
}

export function countShownProducts(html: string): number | null {
  const ids = [
    ...html.matchAll(
      /\bdata-product_id=["'](\d{1,12})|\bpost-(\d{1,12})\s[^"'<>]{0,500}\bproduct-type-/g,
    ),
  ].map(([, button, item]) => button ?? item);
  const prices = [...html.matchAll(/woocommerce-Price-amount[^<>]{0,100}>/g)].filter(
    ({ 0: start, index }) => {
      const from = index + start.length;
      return hasPrice(html.slice(from, from + priceLength));
    },
  );
  const count = Math.min(new Set(ids).size, prices.length);
  return count === 0 ? null : count;
}

export async function countProducts(
  page: Pick<Page, 'text' | 'url'>,
  { now, turns, visit }: CountOptions,
): Promise<number | null> {
  const answer = await visit(new URL(productList, page.url).href);
  if (answer.kind === 'slow_down') {
    await turns.notePause(readRetryAfter(answer.page, now()));
  }
  return readListedCount(answer) ?? countShownProducts(page.text);
}
