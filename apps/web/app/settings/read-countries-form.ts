import { companyCountriesSchema, countriesMissing } from '@swift-wing/shared';
import type { SettingsChange } from '@swift-wing/shared';

function readCodes(form: FormData, name: string) {
  return form.getAll(name).filter((value) => typeof value === 'string');
}

export function readCountriesForm(
  form: FormData,
): { change: SettingsChange; error?: never } | { change?: never; error: string } {
  const countries = companyCountriesSchema.safeParse(readCodes(form, 'country'));
  if (!countries.success) {
    return { error: countries.error.issues[0]?.message ?? countriesMissing };
  }
  const previous = readCodes(form, 'previous');
  return {
    change: {
      companyCountries: {
        countries: countries.data,
        previous: previous.length === 0 ? null : previous,
      },
    },
  };
}
