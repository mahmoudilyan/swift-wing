import { Icon } from './icon.tsx';
import classes from './provider-card.module.css';

export type ProviderCardProps = {
  name: string;
  price: string;
  answer: string;
  result: 'missed' | 'matched' | 'skipped';
};

export function ProviderCard({ name, price, answer, result }: ProviderCardProps) {
  return (
    <div className={classes['root']} data-result={result}>
      <div className={classes['top']}>
        <span className={classes['name']}>{name}</span>
        <span className={classes['price']}>{price}</span>
      </div>
      <div className={classes['answer']}>
        {result !== 'skipped' && (
          <span className={classes['icon']}>
            <Icon name={result === 'missed' ? 'cross' : 'check'} />
          </span>
        )}
        <span>{answer}</span>
      </div>
    </div>
  );
}
