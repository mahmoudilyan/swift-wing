import type { ToolSlug } from '@swift-wing/shared';

export type Clue = string | RegExp;
export type ToolClues = {
  page?: readonly Clue[];
  tags?: readonly Clue[];
  mail?: readonly Clue[];
  records?: readonly Clue[];
};

const metaPixel =
  /(?:fbq\( ?["']init["'], ?|fb_pixel_id ?= ?|"facebook_pixel" ?: ?)["']\d{12,17}["']/;
const snapPixel =
  /(?:snaptr\( ?["']init["'], ?|snap_pixel_id ?= ?|"snapchat_pixel" ?: ?)["'][\da-f]{8}-[\da-f]{4}-/;
const tiktokPixel =
  /(?:ttq\.load\( ?|tiktok_pixel_id ?= ?|"tiktok_pixel" ?: ?)["'][\da-z]{18,22}["']/;

export const toolClues: Readonly<Record<ToolSlug, ToolClues>> = {
  magento: { page: ['text/x-magento-init', 'data-mage-init='] },
  prestashop: { page: [/var prestashop ?=/, 'content="prestashop"'] },
  bigcommerce: { page: [/cdn\d+\.bigcommerce\.com/] },
  ecwid: { page: ['app.ecwid.com/script.js'] },
  shopline: { page: ['cdn.myshopline.com', 'cdn.shoplineapp.com'] },
  odoo: { page: ['content="odoo"', 'web.assets_frontend'], records: ['_spf.odoo.com'] },
  wordpress: { page: [/["'(/]wp-(?:content|includes)\//] },
  elementor: { page: ['/plugins/elementor/'] },
  wix: { page: ['static.parastorage.com'] },
  squarespace: { page: ['assets.squarespace.com', 'static1.squarespace.com'] },
  webflow: { page: ['data-wf-site=', 'cdn.prod.website-files.com'] },
  framer: { page: ['framerusercontent.com/sites/'] },
  drupal: { page: ['data-drupal-selector=', 'content="drupal '] },
  joomla: { page: ['content="joomla!'] },
  meta_pixel: {
    page: [
      metaPixel,
      /facebook\.com\/tr\/?\?id=\d{12}/,
      '"pixel_type":"facebook_pixel"',
      '/plugins/facebook-for-woocommerce/',
      '/plugins/official-facebook-pixel/',
    ],
    tags: [metaPixel, /connect\.facebook\.net\/[^"' ]{0,20}\/?fbevents\.js/],
  },
  meta_business: { records: ['facebook-domain-verification='] },
  google_ads: {
    page: [/["'=]aw-\d{8,12}\b/, 'googleads.g.doubleclick.net/pagead/viewthroughconversion/'],
    tags: [/["'=]aw-\d{8,12}\b/, '"function":"__awct"'],
  },
  tiktok_pixel: {
    page: [tiktokPixel],
    tags: [tiktokPixel, 'analytics.tiktok.com/i18n/pixel'],
  },
  snap_pixel: { page: [snapPixel], tags: [snapPixel, 'sc-static.net/scevent.min.js'] },
  x_pixel: {
    page: [/twq\( ?["'](?:config|init)["'], ?["'][\da-z]{4,}["']/],
    tags: ['static.ads-twitter.com/uwt.js', '"function":"__twitter_website_tag"'],
  },
  linkedin_insight: {
    page: [/_linkedin_partner_id ?= ?["']?\d{4,}/],
    tags: [
      /_linkedin_partner_id ?= ?["']?\d{4,}/,
      'snap.licdn.com/li.lms-analytics',
      '"function":"__bzi"',
    ],
  },
  pinterest_tag: {
    page: [/pintrk\( ?["']load["'], ?["']\d{10,}["']/],
    tags: [/pintrk\( ?["']load["'], ?["']\d{10,}["']/, 's.pinimg.com/ct/core.js'],
  },
  microsoft_ads: {
    page: ['bat.bing.com/bat.js'],
    tags: ['bat.bing.com/bat.js', '"function":"__baut"'],
  },
  hubspot: {
    page: [/js(?:-[a-z]{2}\d)?\.(?:hs-scripts|hsforms|hs-analytics|hs-banner)\.(?:com|net)/],
    records: ['hubspotemail.net', 'hubspot-developer-verification='],
  },
  zoho: {
    page: [
      /salesiq\.zoho(?:public)?\.[a-z.]{2,6}\//,
      /(?:crm|forms|campaigns|bigin|desk)\.zoho(?:public)?\.[a-z.]{2,6}\//,
      'cdn.pagesense.io/js/',
      'zohostorefront',
    ],
    records: ['zcsend.net', 'zcsend.in', 'transmail.net', 'zohocrm.'],
  },
  salesforce: {
    page: [
      'pi.pardot.com/pd.js',
      'service.force.com/embeddedservice',
      'salesforceliveagent.com',
      'webto.salesforce.com',
    ],
    records: ['_spf.salesforce.com', 'pardot_', 'et._spf.pardot.com'],
  },
  pipedrive: { page: ['leadbooster-chat.pipedrive.com', 'webforms.pipedrive.com'] },
  bitrix24: { page: [/cdn(?:-ru)?\.bitrix24\.[a-z.]{2,6}\//] },
  freshworks: {
    page: ['wchat.freshchat.com', 'widget.freshworks.com', 'fw-cdn.com'],
    records: ['email.freshdesk.com', 'freshemail.io'],
  },
  highlevel: { page: ['widgets.leadconnectorhq.com', 'link.msgsndr.com'] },
  zapier: {
    page: ['interfaces.zapier.com', 'hooks.zapier.com/hooks/', 'cdn.zapier.com/packages/'],
    records: [/^zapier-/],
  },
  make: { page: [/hook\.(?:[a-z]{2}\d\.)?(?:make|integromat|celonis\.make)\.com\//] },
  n8n: { page: ['.n8n.cloud/webhook', '@n8n/chat'] },
  clay: { page: ['.claydar.com'] },
  apollo: { page: ['assets.apollo.io/micro/website-tracker'] },
  clearbit: { page: ['tag.clearbitscripts.com', 'x.clearbitjs.com'] },
  zoominfo: { page: ['ws.zoominfo.com/pixel', 'js.zi-scripts.com'] },
  leadfeeder: { page: ['sc.lfeeder.com', 'lftracker.leadfeeder.com'] },
  sixsense: { page: ['j.6sc.co'] },
  klaviyo: { page: ['static.klaviyo.com/onsite'], records: ['klaviyo-site-verification='] },
  mailchimp: {
    page: [/chimpstatic\.com\/mcjs-connected\/js\/users\/[\da-f]{10}/, 'list-manage.com/subscribe'],
    records: ['servers.mcsv.net', 'spf.mandrillapp.com'],
  },
  brevo: {
    page: ['sibautomation.com/sa.js', 'sibforms.com/serve', 'cdn.brevo.com/js/'],
    records: ['brevo-code:', 'sendinblue-code:', 'spf.brevo.com', 'spf.sendinblue.com'],
  },
  omnisend: { page: ['omnisnippet1.com', 'omnisrc.com'] },
  activecampaign: { page: ['trackcmp.net', '.activehosted.com/f/embed'] },
  mailerlite: { page: ['assets.mailerlite.com/js'], records: ['_spf.mlsend.com'] },
  marketo: { page: ['munchkin.marketo.net'] },
  moengage: { page: ['cdn.moengage.com'] },
  clevertap: { page: [/clevertap[^"' ]{0,40}\.(?:com|net)\/(?:js|sw)/] },
  insider: { page: ['.api.useinsider.com'] },
  braze: { page: ['js.appboycdn.com'] },
  onesignal: { page: ['cdn.onesignal.com/sdks/'] },
  sendgrid: { records: ['sendgrid.net'] },
  mailgun: { records: ['mailgun.org'] },
  amazon_ses: { records: ['amazonses.com'] },
  google_analytics: {
    page: [/["'=]g-(?=[a-z\d]{0,9}\d)[a-z\d]{10}\b/, /["'=]ua-\d{5,10}-\d{1,3}\b/],
    tags: [/["'=]g-(?=[a-z\d]{0,9}\d)[a-z\d]{10}\b/, '"function":"__gaawe"'],
  },
  google_tag_manager: { page: [/["'=]gtm-[a-z\d]{5,9}\b/] },
  microsoft_clarity: {
    page: [/clarity\.ms\/tag\/(?:[a-z\d]{8,}|["'] ?\+)/],
    tags: ['clarity.ms/tag/'],
  },
  hotjar: {
    page: [/hjid ?[:=] ?["']?\d{5,}/, /static\.hotjar\.com\/c\/hotjar-\d/],
    tags: ['static.hotjar.com/c/hotjar-', '"function":"__hjtc"'],
  },
  mixpanel: { page: ['cdn.mxpnl.com/libs'] },
  amplitude: { page: ['cdn.amplitude.com/'] },
  segment: { page: ['cdn.segment.com/analytics.js'] },
  posthog: { page: ['.i.posthog.com', 'app.posthog.com/static'] },
  heap: { page: ['cdn.heapanalytics.com', 'cdn.us.heap-api.com'] },
  fullstory: { page: ['fullstory.com/s/fs.js'] },
  plausible: { page: ['plausible.io/js/'] },
  matomo: { page: ['cdn.matomo.cloud', '/matomo.js'] },
  yandex_metrica: { page: ['mc.yandex.ru/metrika', 'mc.yandex.ru/watch/'] },
  crazy_egg: { page: [/script\.crazyegg\.com\/pages\/scripts\/\d/] },
  vwo: { page: ['dev.visualwebsiteoptimizer.com'] },
  optimizely: { page: ['cdn.optimizely.com/js/'] },
  contentsquare: { page: ['t.contentsquare.net/uxa/'] },
  mouseflow: { page: ['cdn.mouseflow.com/projects/'] },
  lucky_orange: { page: ['tools.luckyorange.com'] },
  triple_whale: { page: ['api.config-security.com'] },
  intercom: { page: ['widget.intercom.io/widget/', 'js.intercomcdn.com'] },
  zendesk: { page: ['static.zdassets.com'], records: ['mail.zendesk.com'] },
  tidio: { page: [/code\.tidio\.co\/[a-z\d]{10,}\.js/] },
  crisp: { page: ['client.crisp.chat'] },
  tawk: { page: ['embed.tawk.to/'] },
  drift: { page: ['js.driftt.com'] },
  livechat: { page: [/__lc\.license ?= ?["']?\d{5,}/] },
  gorgias: { page: ['config.gorgias.chat', 'config.gorgias.io'] },
  jivochat: { page: ['code.jivosite.com', 'code.jivo.ru'] },
  manychat: { page: ['widget.manychat.com'] },
  respond_io: { page: ['cdn.respond.io/webchat'] },
  wati: { page: ['.wati.io/'] },
  calendly: { page: ['assets.calendly.com/assets/external'] },
  typeform: { page: ['embed.typeform.com'] },
  jotform: { page: [/form\.jotform\.com\/(?:jsform\/)?\d/, 'cdn.jotfor.ms'] },
  tally: { page: ['tally.so/widgets/', 'tally.so/embed/'] },
  stripe: { page: ['js.stripe.com/'], records: ['stripe-verification='] },
  paypal: { page: ['paypal.com/sdk/js', 'paypalobjects.com/api/checkout'] },
  checkout_com: { page: ['cdn.checkout.com/js', 'checkout-web-components.checkout.com'] },
  tap: { page: ['goselljslib.b-cdn.net', 'tap-sdks.b-cdn.net', 'secure.gosell.io'] },
  myfatoorah: { page: [/(?:portal|sa|demo)\.myfatoorah\.com\/[a-z]/, '/plugins/myfatoorah'] },
  paytabs: { page: [/secure(?:-[a-z]+)?\.paytabs\.(?:com|sa)\//] },
  paymob: { page: [/(?:accept|ksa|uae|oman)\.paymob\.com\//] },
  klarna: { page: ['js.klarna.com/web-sdk', 'x.klarnacdn.net', 'js.klarna.com/'] },
  trustpilot: { page: ['widget.trustpilot.com/bootstrap'] },
  judge_me: { page: ['cdn.judge.me', 'cdnwidget.judge.me'] },
  yotpo: { page: ['staticw2.yotpo.com', 'cdn-widgetsrepository.yotpo.com'] },
  loox: { page: ['loox.io/widget/'] },
  smile: { page: ['js.smile.io', 'cdn.sweettooth.io'] },
  recharge: { page: ['rechargecdn.com'] },
  elfsight: { page: ['static.elfsight.com/platform', 'apps.elfsight.com/p/'] },
  onetrust: { page: ['cdn.cookielaw.org'] },
  cookiebot: { page: ['consent.cookiebot.com'] },
  google_workspace: { mail: [/\.(?:google|googlemail)\.com$/] },
  microsoft_365: { mail: ['.mail.protection.outlook.com', '.mx.microsoft'] },
  zoho_mail: {
    mail: [/\.(?:zoho|zohomail|zohocloud)\.[a-z.]{2,6}$/],
    records: ['zoho-verification=', 'include:zoho', 'include:one.zoho'],
  },
  atlassian: { records: ['atlassian-domain-verification='] },
  slack: { records: ['slack-domain-verification='] },
  notion: { records: ['notion-domain-verification='] },
  docusign: { records: [/^docusign=/] },
  openai: { records: ['openai-domain-verification='] },
  anthropic: { records: ['anthropic-domain-verification-', 'anthropic-domain-verification='] },
};
