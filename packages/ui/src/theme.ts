import { colorsTuple, createTheme, Menu, Tooltip } from '@mantine/core';
import type { CSSVariablesResolver } from '@mantine/core';
import menuClasses from './menu.module.css';
import tooltipClasses from './tooltip.module.css';

export const theme = createTheme({
  primaryColor: 'ink',
  colors: { ink: colorsTuple('#0b2239') },
  fontFamily: 'var(--sw-font-text)',
  fontFamilyMonospace: 'var(--sw-font-mono)',
  headings: { fontFamily: 'var(--sw-font-text)', fontWeight: '700' },
  defaultRadius: 6,
  cursorType: 'pointer',
  focusRing: 'never',
  respectReducedMotion: true,
  breakpoints: { xs: '36em', sm: '48em', md: '64em', lg: '75em', xl: '88em' },
  components: {
    Menu: Menu.extend({
      classNames: menuClasses,
      defaultProps: { offset: 4, position: 'bottom-start', transitionProps: { duration: 0 } },
    }),
    Tooltip: Tooltip.extend({
      classNames: tooltipClasses,
      defaultProps: {
        interactive: true,
        offset: 4,
        openDelay: 400,
        transitionProps: { duration: 0 },
      },
    }),
  },
});

export const cssVariablesResolver: CSSVariablesResolver = () => ({
  variables: {},
  light: {
    '--mantine-color-body': 'var(--sw-color-paper)',
    '--mantine-color-text': 'var(--sw-color-ink)',
    '--mantine-color-dimmed': 'var(--sw-color-ink-soft)',
    '--mantine-color-placeholder': 'var(--sw-color-ink-soft)',
    '--mantine-color-error': 'var(--sw-color-miss)',
    '--mantine-color-default-border': 'var(--sw-color-rule)',
    '--mantine-color-disabled': 'var(--sw-color-rule-soft)',
    '--mantine-color-disabled-color': 'var(--sw-state-disabled)',
    '--mantine-color-disabled-border': 'var(--sw-state-disabled)',
  },
  dark: {},
});
