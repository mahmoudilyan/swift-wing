import { cleanup, render } from '@testing-library/react';
import type { RenderResult } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, vi } from 'vitest';
import { SwiftwingProvider } from '../src/swiftwing-provider.tsx';

class StillResizeObserver {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.stubGlobal('ResizeObserver', StillResizeObserver);
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

export function renderUi(content: ReactNode): RenderResult {
  return render(content, { wrapper: SwiftwingProvider });
}

export function renderCells(cells: ReactNode): RenderResult {
  return renderUi(
    <table>
      <tbody>
        <tr>{cells}</tr>
      </tbody>
    </table>,
  );
}

export function readText() {
  return Array.from(document.querySelectorAll('body > div > :not(style)'))
    .map((element) => element.textContent)
    .join('');
}
