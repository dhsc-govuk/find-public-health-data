/** A camelCase name as the API writes it, in snake_case: `areaType` is `area_type`. */
export function snakeCase(name: string): string {
  return name.replace(/(?<=[a-z0-9])[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

/** A response body with every object key in snake_case, as the API writes its fields. */
export function snakeKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(snakeKeys);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, field]) => [snakeCase(key), snakeKeys(field)]),
  );
}

/** A snake_case name from the API in the camelCase the code uses: `area_type` is `areaType`. */
export function camelCase(name: string): string {
  return name.replace(/_([a-z0-9])/g, (_match, letter: string) => letter.toUpperCase());
}

/** A response body from the API with every object key in camelCase, undoing `snakeKeys`. */
export function camelKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(camelKeys);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, field]) => [camelCase(key), camelKeys(field)]),
  );
}
