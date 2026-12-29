export const maximumWatchedCompanies = 1000;

export type ListedCompanies = { companyCount: number; withoutWebsite: number };

export function canBeWatched({ companyCount, withoutWebsite }: ListedCompanies) {
  const watched = Math.min(companyCount, maximumWatchedCompanies);
  return { watched, overLimit: companyCount - watched, withoutWebsite };
}
