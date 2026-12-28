import { pageSize } from '@swift-wing/shared';
import { Button, Text } from '@swift-wing/ui';
import { Link, useSearchParams } from 'react-router';
import classes from './page-links.module.css';

type PageLinksProps = {
  itemCount: number;
  page: number;
  size?: number;
};

export function PageLinks({ itemCount, page, size = pageSize }: PageLinksProps) {
  const [parameters] = useSearchParams();
  const addressOf = (other: number) => {
    const changed = new URLSearchParams(parameters);
    changed.set('page', String(other));
    return `?${changed.toString()}`;
  };
  const pageCount = Math.ceil(itemCount / size);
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
