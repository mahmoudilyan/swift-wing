import { Title } from '@mantine/core';
import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

type FocusedTitleProps = {
  children: ReactNode;
};

export function FocusedTitle({ children }: FocusedTitleProps) {
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    title.current?.focus();
  }, []);

  return (
    <Title ref={title} order={1} tabIndex={-1}>
      {children}
    </Title>
  );
}
