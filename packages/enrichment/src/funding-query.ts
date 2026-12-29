export type NewsQuery = {
  names: readonly string[];
  arabicEdition: string | null;
  days: number;
};

export const newsPriceMicros = 140;
export const roundsPriceMicros = 40_000;
export const longestNewsDays = 30;
