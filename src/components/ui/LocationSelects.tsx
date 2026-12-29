import { useMemo } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

import { COUNTRIES, findCountry, statesFor } from '@/lib/countries';

import { Input } from './Input';
import { Select, type SelectOption } from './Select';

const COUNTRY_OPTIONS: SelectOption[] = COUNTRIES.map((c) => ({ value: c.name, label: c.name }));

type FieldProps = {
  label?: string;
  placeholder?: string;
  error?: string;
  containerStyle?: StyleProp<ViewStyle>;
};

/**
 * Country dropdown (searchable bottom sheet). The value is the country's English name, as the API stores it.
 * A saved value that is not in the list (older free-text profiles) is matched by code/alias, or still shown as-is.
 */
export function CountrySelect({
  value,
  onChange,
  label = 'Country',
  placeholder = 'Country',
  ...rest
}: FieldProps & { value: string; onChange: (name: string) => void }) {
  const resolved = findCountry(value)?.name ?? value.trim();
  const options = useMemo(
    () => (resolved && !COUNTRY_OPTIONS.some((o) => o.value === resolved) ? [{ value: resolved, label: resolved }, ...COUNTRY_OPTIONS] : COUNTRY_OPTIONS),
    [resolved],
  );
  return (
    <Select
      {...rest}
      label={label}
      placeholder={placeholder}
      sheetTitle="Select Country"
      searchable
      searchPlaceholder="Search country"
      options={options}
      value={resolved || null}
      onChange={onChange}
    />
  );
}

/**
 * State / province for the chosen country: a searchable dropdown where a list exists
 * (US, Canada, Australia, India, Pakistan, UK, Germany, Mexico, Nigeria, UAE, Saudi Arabia, Brazil),
 * otherwise a free-text "State / Region" field.
 */
export function StateSelect({
  country,
  value,
  onChange,
  label = 'State / Region',
  placeholder = 'State / Region',
  ...rest
}: FieldProps & { country: string; value: string; onChange: (state: string) => void }) {
  const states = statesFor(findCountry(country)?.code);
  const options = useMemo<SelectOption[] | undefined>(() => {
    if (!states) return undefined;
    const list = states.map((s) => ({ value: s, label: s }));
    const v = value.trim();
    return v && !states.includes(v) ? [{ value: v, label: v }, ...list] : list;
  }, [states, value]);
  if (!options) {
    return <Input {...rest} label={label} placeholder={placeholder} value={value} onChangeText={onChange} autoCapitalize="words" textContentType="addressState" />;
  }
  return (
    <Select
      {...rest}
      label={label}
      placeholder={placeholder}
      sheetTitle={`Select ${label}`}
      searchable
      searchPlaceholder="Search"
      options={options}
      value={value.trim() || null}
      onChange={onChange}
    />
  );
}

/** Clears a state that does not belong to a newly picked country (keeps free text when neither has a list). */
export function stateAfterCountryChange(prevCountry: string, nextCountry: string, state: string): string {
  const a = findCountry(prevCountry)?.code ?? prevCountry.trim();
  const b = findCountry(nextCountry)?.code ?? nextCountry.trim();
  if (a === b) return state;
  const list = statesFor(b);
  return list && list.includes(state.trim()) ? state : '';
}
