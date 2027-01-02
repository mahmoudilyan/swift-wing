import { countries } from '@swift-wing/shared';
import { Text } from '@swift-wing/ui';
import { countryChoices } from '../lists/companies/chip-choices.ts';
import { ChipField } from '../lists/companies/chip-field.tsx';
import type { TypedCountry } from './use-typed-country.ts';

export const companyQuestion = 'Where does your company work?';
const companyNote =
  'Every country where it is registered, has an office, or has people working on these ads';

type CompanyCountriesFieldProps = {
  effect: string | undefined;
  error: string | undefined;
  label: string;
  onChange: (countries: string[]) => void;
  typed: TypedCountry;
  values: readonly string[];
};

export function CompanyCountriesField({
  effect,
  error,
  label,
  onChange,
  typed,
  values,
}: CompanyCountriesFieldProps) {
  return (
    <ChipField
      label={label}
      note={companyNote}
      error={typed.error ?? error}
      closesOnChoice
      placeholder="Type a country"
      choices={countryChoices}
      maximum={countries.length}
      values={values}
      onChange={onChange}
      onType={typed.onType}
    >
      <div role="status">
        {effect !== undefined && (
          <Text look="dense-note" tone="soft">
            {effect}
          </Text>
        )}
      </div>
    </ChipField>
  );
}
