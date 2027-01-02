import { countries } from '@swift-wing/shared';
import { Text } from '@swift-wing/ui';
import { countryChoices } from '../lists/companies/chip-choices.ts';
import { ChipField } from '../lists/companies/chip-field.tsx';
import { describeCountries } from './describe-countries.ts';

export const companyQuestion = 'Where does your company work?';
const companyNote =
  'Every country where it is registered, has an office, or has people working on these ads';

type CompanyCountriesFieldProps = {
  error: string | undefined;
  label: string;
  onChange: (countries: string[]) => void;
  values: readonly string[];
};

export function CompanyCountriesField({
  error,
  label,
  onChange,
  values,
}: CompanyCountriesFieldProps) {
  return (
    <ChipField
      label={label}
      note={companyNote}
      error={error}
      placeholder="Type a country"
      choices={countryChoices}
      maximum={countries.length}
      values={values}
      onChange={onChange}
    >
      <div role="status">
        {values.length > 0 && (
          <Text look="dense-note" tone="soft">
            {describeCountries(values)}
          </Text>
        )}
      </div>
    </ChipField>
  );
}
