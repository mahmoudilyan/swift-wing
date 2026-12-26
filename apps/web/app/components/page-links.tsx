import { Button, Group, Text } from '@mantine/core';
import { pageSize } from '@swift-wing/shared';
import { Link } from 'react-router';

type PageLinksProps = {
  itemCount: number;
  page: number;
};

export function PageLinks({ itemCount, page }: PageLinksProps) {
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
      <Text>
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
