import { Title } from '@mantine/core';
import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

type FocusedTitleProps = {
  children: ReactNode;
  isPageTitle?: boolean;
};

export function FocusedTitle({ children, isPageTitle = false }: FocusedTitleProps) {
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    title.current?.focus({ preventScroll: isPageTitle });
  }, [isPageTitle]);

  return (
    <Title ref={title} order={1} tabIndex={-1} style={{ overflowWrap: 'anywhere' }}>
      {children}
    </Title>
  );
}
