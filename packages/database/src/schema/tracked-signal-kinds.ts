import { signalHoldReasons, signalKinds, signalSources } from '@swift-wing/shared';
import { pgEnum } from 'drizzle-orm/pg-core';

export const signalKind = pgEnum('signal_kind', signalKinds);
export const signalHoldReason = pgEnum('signal_hold_reason', signalHoldReasons);
export const signalSource = pgEnum('signal_source', signalSources);
