import { Button } from '@swift-wing/ui';
import { useId, useState } from 'react';
import { describeReachAd, listReachSteps, reachNotes } from './describe-reach.ts';
import type { Reach } from './describe-reach.ts';
import { FormNote } from './form-part.tsx';
import classes from './reach-without-list.module.css';

export function ReachWithoutList({ country }: Reach) {
  const titleId = useId();
  const stepsId = useId();
  const [isOpen, setIsOpen] = useState(false);
  return (
    <section className={classes['root']} aria-labelledby={titleId}>
      <h2 id={titleId} className={classes['title']}>
        Reach them without a list
      </h2>
      <p className={classes['text']}>{describeReachAd(country)}</p>
      <div>
        <Button
          aria-expanded={isOpen}
          aria-controls={isOpen ? stepsId : undefined}
          onClick={() => {
            setIsOpen(!isOpen);
          }}
        >
          {isOpen ? 'Hide the steps' : 'Show the steps'}
        </Button>
      </div>
      {isOpen && (
        <div id={stepsId} className={classes['opened']}>
          <ol aria-label="Steps to make the ad" className={classes['steps']}>
            {listReachSteps(country).map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          {reachNotes.map((note) => (
            <FormNote key={note}>{note}</FormNote>
          ))}
        </div>
      )}
    </section>
  );
}
