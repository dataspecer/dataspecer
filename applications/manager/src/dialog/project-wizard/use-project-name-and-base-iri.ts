import { useState } from "react";

/**
 * Converts a string to a IRI friendly slug. If empty, returns an empty string.
 */
function stringToIriSlug(name: string): string {
  return name.toLowerCase().normalize("NFC").match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu)?.join("-") ?? "";
}

/**
 * Hook for managing a project name and its IRI. It will automatically update
 * IRI unless the user manually sets it.
 * @param defaultName
 * @param iriTemplate "{slug}" will be replaced with slug.
 */
export function useNameAndIri(defaultName: string, iriTemplate: string = "https://example.com/{slug}#") {
  const [name, setName] = useState(defaultName);
  const [manualBaseIri, setBaseIri] = useState<string>();
  const baseIri = manualBaseIri ??  iriTemplate.replaceAll("{slug}", stringToIriSlug(name) || stringToIriSlug(defaultName));

    return { name, setName, baseIri, setBaseIri };
}
