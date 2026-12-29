import { SwiftwingProvider } from '@swift-wing/ui';
import { render } from '@testing-library/react';
import { createRoutesStub, Outlet } from 'react-router';
import { vi } from 'vitest';
import { z } from 'zod';

type StubRoutes = Parameters<typeof createRoutesStub>[0];

const Shell = () => (
  <SwiftwingProvider>
    <main>
      <Outlet />
    </main>
  </SwiftwingProvider>
);

const bodySchema = z.looseObject({ intent: z.string() });

export type SentCommand = z.output<typeof bodySchema>;

export function answerWith(answers: Partial<Record<string, object>>) {
  const sent: SentCommand[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((address: string, init?: { body?: string }) => {
      if (init?.body === undefined) {
        return Promise.resolve(Response.json(answers[address.split('?')[0] ?? ''] ?? {}));
      }
      const command = bodySchema.parse(JSON.parse(init.body));
      sent.push(command);
      return Promise.resolve(Response.json(answers[command.intent] ?? {}));
    }),
  );
  return sent;
}

export function standInForBrowser() {
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
  Element.prototype.scrollIntoView = vi.fn();
}

export function showPage(children: StubRoutes, address: string) {
  const Stub = createRoutesStub([{ path: '/', Component: Shell, children }]);
  return render(<Stub initialEntries={[address]} />);
}
