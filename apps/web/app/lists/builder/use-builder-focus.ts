import { useEffect, useEffectEvent, useRef } from 'react';
import type { RefObject } from 'react';
import type { FocusRequest } from './builder-state.ts';

type BuilderFocus = {
  attempt: number;
  focus: FocusRequest | null;
  onOpen: (ruleId: string) => void;
};

const targets = {
  add: () => '[data-add-rule]',
  count: () => '[data-match-count]',
  field: (ruleId: string) => `[data-rule="${ruleId}"] input`,
  remove: (ruleId: string) =>
    `[data-rule="${ruleId}"] button[aria-label^="Take out"], [data-phone-rule="${ruleId}"]`,
};

function isShown(element: HTMLElement) {
  return element.offsetParent !== null;
}

export function useBuilderFocus(
  page: RefObject<HTMLElement | null>,
  { attempt, focus, onOpen }: BuilderFocus,
) {
  const follow = useEffectEvent((request: FocusRequest) => {
    const found = page.current?.querySelectorAll<HTMLElement>(
      targets[request.target](request.ruleId),
    );
    const target = Array.from(found ?? []).find(isShown);
    if (target !== undefined) {
      target.focus();
    } else if (request.target === 'field') {
      onOpen(request.ruleId);
    }
  });

  useEffect(() => {
    if (focus !== null) {
      follow(focus);
    }
  }, [focus]);

  useInvalidFocus(page, attempt);
}

export function useInvalidFocus(page: RefObject<HTMLElement | null>, attempt: number) {
  useEffect(() => {
    if (attempt > 0) {
      const invalid = page.current?.querySelectorAll<HTMLElement>(
        '[aria-invalid="true"], [data-failed="true"]:is(button)',
      );
      Array.from(invalid ?? [])
        .find(isShown)
        ?.focus();
    }
  }, [attempt, page]);
}

export function useArrivalFocus(page: RefObject<HTMLElement | null>, hasArrived: boolean) {
  const isExpected = useRef(false);

  useEffect(() => {
    if (hasArrived && isExpected.current) {
      isExpected.current = false;
      page.current?.querySelector<HTMLElement>('[data-company-tools] input')?.focus();
    }
  }, [hasArrived, page]);

  return () => {
    isExpected.current = true;
  };
}
