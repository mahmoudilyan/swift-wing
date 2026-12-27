import { pageSize } from '@swift-wing/shared';
import { Button, Text } from '@swift-wing/ui';
import { Link, useSearchParams } from 'react-router';
import classes from './page-links.module.css';

type PageLinksProps = {
  itemCount: number;
  page: number;
};

export function PageLinks({ itemCount, page }: PageLinksProps) {
  const [searchParams] = useSearchParams();
  const addressOf = (wanted: number) => {
    const next = new URLSearchParams(searchParams);
    next.set('page', String(wanted));
    return `?${next.toString()}`;
  };
  const pageCount = Math.ceil(itemCount / pageSize);
  if (pageCount <= 1) {
    return null;
  }
  return (
    <nav aria-label="Pages" className={classes['root']}>
      {page > 1 && (
        <Button component={Link} to={addressOf(Math.min(page - 1, pageCount))}>
          Previous page
        </Button>
      )}
      <Text look="dense-cell">
        Page {page} of {pageCount}
      </Text>
      {page < pageCount && (
        <Button component={Link} to={addressOf(page + 1)}>
          Next page
        </Button>
      )}
    </nav>
  );
}
