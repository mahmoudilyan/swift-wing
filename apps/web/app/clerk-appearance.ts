export const clerkAppearance = {
  options: {
    unsafe_disableDevelopmentModeWarnings: import.meta.env.PROD,
  },
  variables: {
    colorBackground: 'var(--mantine-color-body)',
    colorDanger: 'var(--mantine-color-error)',
    colorForeground: 'var(--mantine-color-text)',
    colorInput: 'var(--mantine-color-default)',
    colorInputForeground: 'var(--mantine-color-text)',
    colorMutedForeground: 'var(--mantine-color-dimmed)',
    colorNeutral: 'var(--mantine-color-bright)',
    colorPrimary: 'var(--mantine-primary-color-filled)',
    colorPrimaryForeground: 'var(--mantine-primary-color-contrast)',
    fontFamily: 'var(--mantine-font-family)',
  },
  elements: {
    footerActionLink: { color: 'var(--mantine-color-anchor)' },
    formButtonPrimary: { '&::after': { display: 'none' } },
    navbarButton: { '&[data-active="true"]': { color: 'var(--mantine-color-anchor)' } },
    profileSectionPrimaryButton: { color: 'var(--mantine-color-anchor)' },
    profileSectionPrimaryButton__danger: { color: 'var(--mantine-color-error)' },
    profileSectionPrimaryButton__organizationDanger: { color: 'var(--mantine-color-error)' },
    socialButtonsBlockButtonText: { color: 'var(--mantine-color-text)' },
    tabButton: { '&[aria-selected="true"]': { color: 'var(--mantine-color-anchor)' } },
    tableHead: { color: 'var(--mantine-color-text)' },
    userButtonPopoverActionButton: { color: 'var(--mantine-color-text)' },
  },
};
