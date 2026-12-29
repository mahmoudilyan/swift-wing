import { readDomain, readEmail } from './lead-values.ts';

const mailNames = new Set(
  'aol fastmail gmail gmx googlemail hotmail icloud live mail maktoob msn outlook proton protonmail rocketmail tutanota yahoo yandex ymail zoho zohomail'.split(
    ' ',
  ),
);
const mailDomains = new Set(
  '126.com 163.com att.net bk.ru btinternet.com cock.li comcast.net daum.net duck.com emirates.net.ae etisalat.ae free.fr hanmail.net hey.com hushmail.com inbox.ru laposte.net libero.it list.ru mac.com me.com naver.com orange.fr pm.me qq.com rediffmail.com sfr.fr sina.com t-online.de tuta.com tuta.io verizon.net wanadoo.fr web.de windowslive.com wp.pl ya.ru'.split(
    ' ',
  ),
);
const countryEnding = /^(?:com|net|org|co|[a-z]{2})(?:\.[a-z]{2})?$/;

function isFreeMailDomain(domain: string) {
  const [name = '', ...ending] = domain.split('.');
  return mailDomains.has(domain) || (mailNames.has(name) && countryEnding.test(ending.join('.')));
}

export function findCompanyDomain(value: string) {
  const domain = readDomain(value);
  return domain === undefined || isFreeMailDomain(domain) ? null : domain;
}

export function findCompanyOfEmail(value: string) {
  return findCompanyDomain(readEmail(value)?.split('@').at(-1) ?? '');
}
