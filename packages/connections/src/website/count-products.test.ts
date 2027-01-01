import { expect, test } from 'vitest';
import { countShownProducts } from './count-products.ts';

const price = (text: string) =>
  `<span class="woocommerce-Price-amount amount"><bdi>${text}</bdi></span>`;
const button = (id: number) => `<a data-product_id="${String(id)}">Buy</a>`;

test('counts a product once, whatever its number of prices and links', () => {
  const sale = `${button(7)}${button(7)}<del>${price('20')}</del><ins>${price('10')}</ins>`;
  expect(countShownProducts(sale)).toBe(1);
  expect(countShownProducts(`${sale}${button(8)}${price('<span>$</span>1,200')}`)).toBe(2);
});

test('does not take an empty basket or a catalogue without prices for products', () => {
  expect(countShownProducts(price('0.00'))).toBeNull();
  expect(
    countShownProducts(`${button(7)}${price('0.00&nbsp;<span>&#1585;.&#1587;</span>')}`),
  ).toBeNull();
  expect(countShownProducts(`${button(7)}${button(8)}`)).toBeNull();
  expect(countShownProducts('')).toBeNull();
});
