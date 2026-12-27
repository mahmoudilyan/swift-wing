import type { UIMatch } from 'react-router';
import { z } from 'zod';

export const pageHandleSchema = z.object({
  hidesPhoneTabs: z.boolean().optional(),
  isOverlay: z.boolean().optional(),
});

export type PageHandle = z.input<typeof pageHandleSchema>;

export function readPageFrame(matches: readonly Pick<UIMatch, 'handle' | 'pathname'>[]) {
  const pages = matches.map(({ handle, pathname }) => ({
    pathname,
    ...pageHandleSchema.safeParse(handle).data,
  }));
  return {
    hidesPhoneTabs: pages.some(({ hidesPhoneTabs }) => hidesPhoneTabs === true),
    pathname: pages.findLast(({ isOverlay }) => isOverlay !== true)?.pathname ?? '/',
  };
}
