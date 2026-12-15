/**
 * Copies JSON data, replacing exact matches in both object keys and string
 * values. Each original string is looked up once, even when the replacement
 * is itself a key in the mapping.
 */
export function remapIds(mapping: ReadonlyMap<string, string>, value: unknown): unknown {
  if (typeof value === "string") {
    return mapping.get(value) ?? value;
  }
  if (Array.isArray(value)) {
    return value.map(item => remapIds(mapping, item));
  }
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [
      mapping.get(key) ?? key,
      remapIds(mapping, item),
    ]));
  }
  return value;
}
