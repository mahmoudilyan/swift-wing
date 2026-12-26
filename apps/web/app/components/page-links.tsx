import { Button, Group, Text } from '@mantine/core';
import { pageSize } from '@swift-wing/shared';
import { useEffect, useRef } from 'react';
import { Link } from 'react-router';

type PageLinksProps = {
  itemCount: number;
  page: number;
};

export function PageLinks({ itemCount, page }: PageLinksProps) {
  const position = useRef<HTMLParagraphElement>(null);
  const focusedPage = useRef(page);

  useEffect(() => {
    if (focusedPage.current !== page) {
      focusedPage.current = page;
      position.current?.focus();
    }
  }, [page]);

  const pageCount = Math.ceil(itemCount / pageSize);
  if (pageCount <= 1) {
    return null;
  }
  return (
    <Group component="nav" aria-label="Pages">
      {page > 1 && (
        <Button component={Link} to={`?page=${Math.min(page - 1, pageCount)}`} variant="default">
          Previous page
        </Button>
      )}
      <Text ref={position} tabIndex={-1}>
        Page {page} of {pageCount}
      </Text>
      {page < pageCount && (
        <Button component={Link} to={`?page=${page + 1}`} variant="default">
          Next page
        </Button>
      )}
    </Group>
  );
}
