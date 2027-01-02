import { describePermission, describeTick } from '@swift-wing/shared';
import { Icon } from '@swift-wing/ui';
import { useId } from 'react';
import type { Moments } from '../describe-time.ts';
import { AnswerList } from './answer-list.tsx';
import type { ShownTick } from './audience-ticks.ts';
import {
  describeGiven,
  describeNews,
  describeOtherAnswers,
  describeWaiting,
} from './describe-ticks.ts';
import { FormNote, FormPart, Statement } from './form-part.tsx';
import { permissionId } from './permission-id.ts';
import classes from './permission-part.module.css';
import type { AudienceForm } from './use-audience-form.ts';

const googlePolicyAddress = 'https://support.google.com/adspolicy/answer/6299717';

type TickProps = { form: AudienceForm; moments: Moments; tick: ShownTick };

function GivenTick({ form, moments, tick }: TickProps) {
  const { given, kind } = tick;
  return (
    <div className={classes['given']}>
      <Icon name="check" />
      <div className={classes['words']}>
        <p className={classes['text']}>{describeTick(kind, form.values.platforms)}</p>
        {given !== null && <FormNote>{describeGiven(given, moments)}</FormNote>}
      </div>
    </div>
  );
}

function OpenTick({ form, tick }: Omit<TickProps, 'moments'>) {
  const noteId = useId();
  const news = describeNews(tick);
  const waiting = form.counting.isCounting ? undefined : describeWaiting(tick);
  return (
    <div>
      <div role="status">{news !== undefined && <p className={classes['news']}>{news}</p>}</div>
      <Statement
        label={describeTick(tick.kind, form.values.platforms)}
        checked={tick.status === 'ticked'}
        describedBy={noteId}
        error={undefined}
        onChange={(isTicked) => {
          form.changeTick(tick.kind, isTicked);
        }}
      />
      <div id={noteId} className={classes['waiting']}>
        {waiting !== undefined && <FormNote>{waiting}</FormNote>}
      </div>
    </div>
  );
}

function TickPart(props: TickProps) {
  const { form, tick } = props;
  const { kind, status } = tick;
  return (
    <div className={classes['tick']}>
      {kind === 'agreement' && form.needs !== undefined && (
        <AnswerList answers={form.needs.answers} canBeNew={status !== 'given'} />
      )}
      {status === 'given' ? <GivenTick {...props} /> : <OpenTick {...props} />}
      {kind === 'google_first_party' && (
        <FormNote>
          <a href={googlePolicyAddress} target="_blank" rel="noreferrer">
            Read Google&apos;s Customer Match policy
          </a>
        </FormNote>
      )}
    </div>
  );
}

export function PermissionPart({ form, moments }: Omit<TickProps, 'tick'>) {
  const { needs, ticks, values } = form;
  return (
    <FormPart title="Permission" id={permissionId}>
      {needs === undefined ? (
        <FormNote>What you have to confirm shows here once the leads are counted.</FormNote>
      ) : (
        <>
          {ticks.map((tick) => (
            <TickPart key={tick.kind} form={form} moments={moments} tick={tick} />
          ))}
          {needs.otherAnswers > 0 && (
            <FormNote>{describeOtherAnswers(needs.otherAnswers)}</FormNote>
          )}
        </>
      )}
      <FormNote>{describePermission(values.platforms)}</FormNote>
    </FormPart>
  );
}
