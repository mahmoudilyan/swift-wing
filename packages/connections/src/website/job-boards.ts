const guid = String.raw`[\da-f]{8}-[\da-f-]{27}`;
const boards: readonly { host: RegExp; job: RegExp }[] = [
  { host: /^(job-)?boards(\.eu)?\.greenhouse\.io$/, job: /^\/[^/]+\/jobs\/\d+/ },
  { host: /^jobs(\.eu)?\.lever\.co$/, job: new RegExp(`^/[^/]+/${guid}`) },
  { host: /^apply\.workable\.com$/, job: /^\/([^/]+\/)?j\/[\da-z]+/i },
  { host: /^[\w-]+\.workable\.com$/, job: /^\/(j|jobs)\/[^/]+/ },
  { host: /^jobs\.ashbyhq\.com$/, job: new RegExp(`^/[^/]+/${guid}`) },
  { host: /\.teamtailor\.com$/, job: /^(\/[a-z-]{2,5})?\/jobs\/\d+/i },
  { host: /\.bamboohr\.com$/, job: /^\/(careers\/\d+|jobs\/view\.php)/ },
  { host: /\.zohorecruit\.[a-z.]{2,6}$/, job: /^\/jobs\/[^/]+\/\d+/ },
  { host: /^(jobs|careers)\.smartrecruiters\.com$/, job: /^\/[^/]+\/\d+/ },
  { host: /\.recruitee\.com$/, job: /^\/o\/[^/]+/ },
  { host: /\.jobs\.personio\.(com|de)$/, job: /^\/job\/\d+/ },
  { host: /\.breezy\.hr$/, job: /^\/p\/[^/]+/ },
  { host: /\.applytojob\.com$/, job: /^\/apply\/[^/]+\/[^/]+/ },
];

function findBoard({ hostname }: URL) {
  return boards.find(({ host }) => host.test(hostname));
}

export function isJobBoard(url: URL) {
  return findBoard(url) !== undefined;
}

export function isBoardJob(url: URL) {
  return findBoard(url)?.job.test(url.pathname) ?? false;
}
