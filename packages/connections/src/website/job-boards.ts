const guid = String.raw`[\da-f]{8}-[\da-f-]{27}`;
const vendorSites: ReadonlySet<string> = new Set(
  'about academy accounts api app apps assets blog career careers cdn community demo developer developers docs get go help info jobs learn legal login marketing marketplace media news partner partners resource resources security static status support trust try www'.split(
    ' ',
  ),
);
const boards: readonly { host: RegExp; job: RegExp; isShared?: boolean }[] = [
  {
    host: /^(job-)?boards(\.eu)?\.greenhouse\.io$/,
    job: /^\/[^/]+\/jobs\/\d+/,
    isShared: true,
  },
  { host: /^jobs(\.eu)?\.lever\.co$/, job: new RegExp(`^/[^/]+/${guid}`), isShared: true },
  { host: /^apply\.workable\.com$/, job: /^\/([^/]+\/)?j\/[\da-z]+/i, isShared: true },
  { host: /^[\w-]+\.workable\.com$/, job: /^\/(j|jobs)\/[^/]+/ },
  { host: /^jobs\.ashbyhq\.com$/, job: new RegExp(`^/[^/]+/${guid}`), isShared: true },
  { host: /\.teamtailor\.com$/, job: /^(\/[a-z-]{2,5})?\/jobs\/\d+/i },
  { host: /\.bamboohr\.com$/, job: /^\/(careers\/\d+|jobs\/view\.php)/ },
  { host: /\.zohorecruit\.[a-z.]{2,6}$/, job: /^\/jobs\/[^/]+\/\d+/ },
  {
    host: /^(jobs|careers)\.smartrecruiters\.com$/,
    job: /^\/[^/]+\/\d+/,
    isShared: true,
  },
  { host: /\.recruitee\.com$/, job: /^\/o\/[^/]+/ },
  { host: /\.jobs\.personio\.(com|de)$/, job: /^\/job\/\d+/ },
  { host: /\.breezy\.hr$/, job: /^\/p\/[^/]+/ },
  { host: /\.applytojob\.com$/, job: /^\/apply\/[^/]+\/[^/]+/ },
];

function findBoard({ hostname, pathname }: URL) {
  const board = boards.find(({ host }) => host.test(hostname));
  const namesCompany =
    board?.isShared === true
      ? /^\/[^/]/.test(pathname)
      : !vendorSites.has(hostname.split('.')[0] ?? '');
  return namesCompany ? board : undefined;
}

export function isJobBoard(url: URL) {
  return findBoard(url) !== undefined;
}

export function isBoardJob(url: URL) {
  return findBoard(url)?.job.test(url.pathname) ?? false;
}
