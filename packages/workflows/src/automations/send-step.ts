import {
  claimDigest,
  claimSend,
  failDigest,
  saveDigest,
  saveHubspotAnswer,
  saveSend,
} from '@swift-wing/database';
import type { ClaimedStep, HubspotAsk } from '@swift-wing/database';
import type { AutomationTools } from './automation-tools.ts';
import { createCallWebhook } from './call-webhook.ts';
import { askToRepeat } from './delivery.ts';
import type { Delivery } from './delivery.ts';
import { createPostToSlack, writeGroupMessage, writeLeadMessage } from './post-to-slack.ts';
import { createSendToHubspot } from './send-to-hubspot.ts';
import { askHubspot } from './ask-hubspot.ts';
import { signalEnrollments } from './signal-automations.ts';

function readUnsent({ httpStatus }: Extract<Delivery, { kind: 'no_answer' }>) {
  return { status: 'not_sent', ...(httpStatus === undefined ? {} : { httpStatus }) } as const;
}

function createDeliver(tools: AutomationTools) {
  const callWebhook = createCallWebhook(tools);
  const postToSlack = createPostToSlack(tools);
  const sendToHubspot = createSendToHubspot(tools);
  return (claimed: ClaimedStep): Promise<Delivery> => {
    const { lead, signal, step, workspaceId } = claimed;
    switch (step.type) {
      case 'call_webhook':
        return callWebhook(claimed, step.url);
      case 'post_to_slack':
        return postToSlack({ workspaceId, step, text: writeLeadMessage(step, lead, signal) });
      case 'send_to_hubspot':
        return sendToHubspot(claimed, step);
    }
  };
}

async function answerQuestion(
  { access, database, now }: AutomationTools,
  stepResultId: string,
  question: HubspotAsk,
) {
  const answer = await askHubspot(access, question);
  if (answer.kind === 'no_answer') {
    throw askToRepeat(answer);
  }
  const { isInHubspot } = answer;
  await saveHubspotAnswer(database, { stepResultId, isInHubspot, at: now() });
}

export function createSendStep(tools: AutomationTools) {
  const { access, database, now, webhooks } = tools;
  const deliver = createDeliver(tools);
  return async (stepResultId: string): Promise<void> => {
    const claimed = await claimSend(database, {
      stepResultId,
      at: now(),
      platformsSetUp: access.platformsSetUp,
      canSign: webhooks.signingKey !== undefined,
    });
    if (claimed.kind === 'done') {
      return;
    }
    if (claimed.kind === 'ask') {
      await answerQuestion(tools, stepResultId, claimed);
      return;
    }
    const { sendId } = claimed;
    const delivery = await deliver(claimed);
    if (delivery.kind === 'answered') {
      await saveSend(database, { stepResultId, sendId, at: now(), answer: delivery.answer });
      return;
    }
    if (delivery.isUnsent) {
      await saveSend(database, { stepResultId, sendId, at: now(), answer: readUnsent(delivery) });
    }
    throw askToRepeat(delivery);
  };
}

export function createPostDigest(tools: AutomationTools) {
  const { access, database, now, signalWithStart } = tools;
  const postToSlack = createPostToSlack(tools);
  return async (digestId: string): Promise<void> => {
    const claimed = await claimDigest(database, {
      digestId,
      at: now(),
      platformsSetUp: access.platformsSetUp,
    });
    if (claimed.kind === 'done') {
      await signalEnrollments(signalWithStart, claimed.enrollmentIds);
      return;
    }
    const { sendId, step, workspaceId } = claimed;
    const text = writeGroupMessage(claimed, access.appUrl);
    const delivery = await postToSlack({ workspaceId, step, text });
    const answer = delivery.kind === 'answered' ? delivery.answer : readUnsent(delivery);
    const enrollmentIds = await saveDigest(database, { digestId, sendId, at: now(), answer });
    await signalEnrollments(signalWithStart, enrollmentIds);
    if (delivery.kind === 'no_answer') {
      throw askToRepeat(delivery);
    }
  };
}

export function createFailDigest({ database, now, signalWithStart }: AutomationTools) {
  return async (digestId: string): Promise<void> => {
    await signalEnrollments(signalWithStart, await failDigest(database, { digestId, at: now() }));
  };
}
