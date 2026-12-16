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
