const secretFields =
  '[type=password]:not([autocomplete=new-password]),[autocomplete*="cc-"i],[name*=card i]';
const readableFields = 'input:not([type]),[type=text],[type=email]';
const longestValue = 200;

function describe({ autocomplete, name, type, value }: HTMLInputElement) {
  return {
    words: ` ${type.replace('text', '')} ${autocomplete} ${name} `.toLowerCase(),
    value: value.trim().slice(0, longestValue),
  };
}

function isShown(field: HTMLInputElement) {
  return !field.disabled && field.getClientRects().length > 0;
}

export function readForm(form: HTMLFormElement) {
  if (form.querySelector(secretFields) !== null) {
    return undefined;
  }
  const fields = [...form.querySelectorAll<HTMLInputElement>(readableFields)]
    .filter(isShown)
    .map(describe);
  const find = (pattern: RegExp, isEmail = false) =>
    fields.find(
      ({ value, words }) =>
        pattern.test(words) &&
        value !== '' &&
        /e-?mail/.test(words) === isEmail &&
        value.includes('@') === isEmail,
    )?.value ?? '';
  const email = find(/./, true);
  const names = [
    find(/ (?:given|first)[-_ ]?name /),
    find(/ (?:(?:family|last)[-_ ]?|sur)name /),
  ].filter(Boolean);
  return email === ''
    ? undefined
    : {
        email,
        name: names.join(' ') || find(/ (?:(?:your|full|contact)[-_ ]?)?name /),
        company: find(/company|organi[sz]ation/),
      };
}
