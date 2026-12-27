import { useEffect } from 'react';
import { channelMessageSchema, connectionChannel } from './sign-in-end.ts';
import type { ChannelMessage, SignInEnd } from './sign-in-end.ts';

const longestAnswer = 1000;
const longestClose = 500;

export function useClosingWindow(end: SignInEnd, address: string) {
  useEffect(() => {
    const channel = new BroadcastChannel(connectionChannel);
    const goOn = () => {
      window.location.replace(address);
    };
    let timer = setTimeout(goOn, longestAnswer);
    channel.onmessage = ({ data }: MessageEvent<unknown>) => {
      const message = channelMessageSchema.safeParse(data).data;
      if (message?.kind === 'received' && message.platform === end.platform) {
        clearTimeout(timer);
        timer = setTimeout(goOn, longestClose);
        window.close();
      }
    };
    channel.postMessage({ kind: 'ended', end } satisfies ChannelMessage);
    return () => {
      clearTimeout(timer);
      channel.close();
    };
  }, [address, end]);
}
