import type { ListQuery } from '@swift-wing/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useNavigation } from 'react-router';
import { readListView, writeListView } from './list-view.ts';

const typingPause = 250;

export function useListView() {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const { location: next } = useNavigation();
  const isChanging = next?.pathname === pathname && next.search !== search;
  const shownSearch = isChanging ? next.search : search;
  const view = useMemo(() => readListView(shownSearch), [shownSearch]);
  const change = useCallback(
    (part: Partial<ListQuery>, options?: { replace: boolean }) =>
      navigate(
        { pathname: '/lists', search: writeListView({ ...view, page: 1, ...part }) },
        { preventScrollReset: true, ...options },
      ),
    [navigate, view],
  );
  return { change, isChanging, view };
}

export type ListViewState = ReturnType<typeof useListView>;

export function useListSearch({ change, view: { q } }: ListViewState) {
  const [typing, setTyping] = useState({ text: q, sent: q, seen: q });
  if (typing.seen !== q) {
    setTyping(typing.sent === q ? { ...typing, seen: q } : { text: q, sent: q, seen: q });
  }
  const { sent, text } = typing;

  useEffect(() => {
    const wanted = text.trim();
    if (wanted === sent) {
      return;
    }
    const timer = setTimeout(() => {
      setTyping((current) => ({ ...current, sent: wanted }));
      void change({ q: wanted }, { replace: true });
    }, typingPause);
    return () => {
      clearTimeout(timer);
    };
  }, [change, sent, text]);

  return {
    text,
    type: (typed: string) => {
      setTyping((current) => ({ ...current, text: typed }));
    },
  };
}
