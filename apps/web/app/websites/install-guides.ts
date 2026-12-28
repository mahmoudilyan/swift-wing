import { writeScriptAddress, writeSiteTag } from '@swift-wing/shared';
import type { ScriptPlace } from '@swift-wing/shared';

export type InstallGuide = {
  id: string;
  name: string;
  steps: readonly string[];
  isJavascript?: true;
};

export const installGuides = [
  {
    id: 'any',
    name: 'Any website',
    steps: [
      'Paste the code once into the part all your pages share, just before </body>.',
      'Publish your site.',
    ],
  },
  {
    id: 'tag-manager',
    name: 'Tag Manager',
    steps: [
      'In Google Tag Manager, open Tags and choose New.',
      'Under Tag Configuration, choose Custom HTML and paste the code.',
      'Under Triggering, choose All Pages, then save.',
      'Press Submit, then Publish.',
    ],
  },
  {
    id: 'wordpress',
    name: 'WordPress',
    steps: [
      'Under Plugins, Add Plugin, install and activate the free plugin WPCode.',
      'Open Code Snippets, Header & Footer, and paste the code into the Footer box.',
      'Press Save Changes. If you use a caching plugin, clear its cache.',
    ],
  },
  {
    id: 'shopify',
    name: 'Shopify',
    steps: [
      'In your Shopify admin, open Online Store, open the menu of your theme and choose Edit code.',
      'Open theme.liquid in the folder Layout, and paste the code on its own line just above </body>.',
      'Press Save. Shopify suggests that you duplicate the theme first.',
    ],
  },
  {
    id: 'webflow',
    name: 'Webflow',
    steps: [
      'Open Site settings, then Custom code.',
      'Paste the code under Footer code and press Save changes.',
      'Publish your site.',
    ],
  },
  {
    id: 'salla',
    name: 'Salla',
    isJavascript: true,
    steps: [
      'In Salla, open Store & Channels, then Store Design, and press Customize Version.',
      'Open Theme Customization and paste this code as JavaScript. Then save and publish the version.',
      'Salla allows this on the Pro and Special plans, with your own domain.',
    ],
  },
  {
    id: 'zid',
    name: 'Zid',
    steps: [
      'In Zid, open Apps, App Market, and activate Google Tag Manager with the ID of your container.',
      'In Google Tag Manager, add a tag of the type Custom HTML and paste the code.',
      'Under Triggering, choose All Pages. Save, press Submit, then Publish.',
      'Zid shows it after 10 to 15 minutes.',
    ],
  },
] as const satisfies readonly InstallGuide[];

export type GuideId = (typeof installGuides)[number]['id'];

export function findGuide(id: string): InstallGuide {
  return installGuides.find((guide) => guide.id === id) ?? installGuides[0];
}

export function writeCode({ isJavascript }: InstallGuide, place: ScriptPlace) {
  return isJavascript === true
    ? [
        "const signals = document.createElement('script');",
        'signals.async = true;',
        `signals.src = '${writeScriptAddress(place)}';`,
        'document.head.append(signals);',
      ].join('\n')
    : writeSiteTag(place);
}

export function writeInstructions(guide: InstallGuide, place: ScriptPlace, domain: string) {
  const address = new URL(place.appUrl).origin;
  return [
    `Please add this code to ${domain}, once on every page:`,
    writeCode(guide, place),
    guide.steps.map((step, index) => `${String(index + 1)}. ${step}`).join('\n'),
    `If the site has a content security policy, allow ${address} in script-src and connect-src.`,
    'It loads after the page, sets no cookies and says nothing about checkout, account or sign-in pages.',
  ].join('\n\n');
}

export function writeMail(instructions: string, domain: string) {
  const subject = `A line of code for ${domain}`;
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(instructions)}`;
}
