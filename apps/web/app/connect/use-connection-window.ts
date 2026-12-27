import { platformLabels } from '@swift-wing/shared';
import type { Platform } from '@swift-wing/shared';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { channelMessageSchema, connectionChannel, findEndAddress } from './sign-in-end.ts';
import type { ChannelMessage, SignInEnd } from './sign-in-end.ts';

const windowName = 'swiftwing-connection';
const windowSize = { width: 600, height: 720 };
const checkInterval = 500;
export const wideScreen = '(min-width: 48em)';

function openWindow() {
  if (!window.matchMedia(wideScreen).matches) {
    return null;
  }
  const left = Math.max(0, window.screenX + (window.outerWidth - windowSize.width) / 2);
  const top = Math.max(0, window.screenY + (window.outerHeight - windowSize.height) / 2);
  const place = `left=${Math.round(left)},top=${Math.round(top)}`;
  const size = `width=${windowSize.width},height=${windowSize.height}`;
  return window.open('', windowName, `popup,${size},${place}`);
}

export function useConnectionWindow(platform: Platform, returnTo: string) {
  const navigate = useNavigate();
  const button = useRef<HTMLButtonElement>(null);
  const windowField = useRef<HTMLInputElement>(null);
  const opened = useRef<Window | null>(null);
  const [isWaiting, setIsWaiting] = useState(false);
  const [hasStarted, setHasStarted] = useState(false);

  useEffect(() => {
    if (!hasStarted) {
      return;
    }
    const channel = new BroadcastChannel(connectionChannel);
    const takeEnd = async (end: SignInEnd) => {
      channel.postMessage({ kind: 'received', platform } satisfies ChannelMessage);
      setIsWaiting(false);
      if (end.outcome === 'cancelled') {
        button.current?.focus();
        return;
      }
      await navigate(findEndAddress({ ...end, returnTo }), { preventScrollReset: true });
    };
    channel.onmessage = ({ data }: MessageEvent<unknown>) => {
      const message = channelMessageSchema.safeParse(data).data;
      if (message?.kind === 'ended' && message.end.platform === platform) {
        void takeEnd(message.end);
      }
    };
    return () => {
      channel.close();
    };
  }, [hasStarted, navigate, platform, returnTo]);

  useEffect(() => {
    if (!isWaiting) {
      return;
    }
    const timer = setInterval(() => {
      if (opened.current?.closed === true) {
        setIsWaiting(false);
        button.current?.focus();
      }
    }, checkInterval);
    return () => {
      clearInterval(timer);
    };
  }, [isWaiting]);

  return {
    button,
    windowField,
    isWaiting,
    waitingWords: `Waiting for ${platformLabels[platform]}`,
    open: (form: HTMLFormElement) => {
      opened.current = openWindow();
      const isOwn = opened.current !== null;
      form.target = isOwn ? windowName : '';
      if (windowField.current !== null) {
        windowField.current.value = isOwn ? 'own' : 'same';
      }
      setHasStarted(isOwn);
      setIsWaiting(isOwn);
    },
    stopWaiting: () => {
      setIsWaiting(false);
      button.current?.focus();
    },
  };
}
