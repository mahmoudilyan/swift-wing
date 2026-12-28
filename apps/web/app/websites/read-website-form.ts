import { changeSiteSchema, officeAddressSchema, quietPathSchema } from '@swift-wing/shared';
import type { ChangeSite } from '@swift-wing/shared';

export type WebsiteErrors = { quietPaths?: string; officeAddresses?: string };
type WebsiteForm =
  { change: ChangeSite; errors?: never } | { change?: never; errors: WebsiteErrors };

function readTexts(form: FormData, name: string) {
  return form.getAll(name).filter((value) => typeof value === 'string');
}

export function readWebsiteForm(form: FormData): WebsiteForm {
  const quietPaths = readTexts(form, 'quietPaths');
  const officeAddresses = readTexts(form, 'officeAddresses');
  const wrongPath = quietPaths.find((text) => !quietPathSchema.safeParse(text).success);
  const wrongAddress = officeAddresses.find((text) => !officeAddressSchema.safeParse(text).success);
  if (wrongPath !== undefined || wrongAddress !== undefined) {
    return {
      errors: {
        ...(wrongPath === undefined
          ? {}
          : { quietPaths: `“${wrongPath}” is not the start of a page address, like /careers.` }),
        ...(wrongAddress === undefined
          ? {}
          : { officeAddresses: `“${wrongAddress}” is not an IP address, like 81.2.69.142.` }),
      },
    };
  }
  return {
    change: changeSiteSchema.parse({
      consent: form.get('consent'),
      readsForms: form.has('readsForms'),
      quietPaths,
      officeAddresses,
    }),
  };
}
