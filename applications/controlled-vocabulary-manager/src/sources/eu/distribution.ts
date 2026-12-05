import type { LanguageString } from "@dataspecer/core/core/core-resource"
import { fileTypeName, FORMAT_NAMES } from "../file-types"
import { rankIn } from "../sparql-utils"

export const UNKNOWN_FORMAT = "Other"

/**
 * The generic RDF file type the catalog uses for RDF files that are neither RDF/XML nor Turtle.
 */
const RDF_FORMAT = fileTypeName("RDF")

/**
 * The RDF formats the catalog distributes, in which the data of a vocabulary are SKOS.
 */
const RDF_FORMATS = [FORMAT_NAMES.RDF_XML, FORMAT_NAMES.RDF_TURTLE, RDF_FORMAT]

/**
 * The formats from the most to the least suitable to take the vocabulary from: the RDF formats first.
 * The other formats follow in no particular order.
 */
const FORMAT_ORDER = [...RDF_FORMATS, FORMAT_NAMES.CSV, FORMAT_NAMES.XML, FORMAT_NAMES.JSON]

/**
 * Parts of the titles of the distributions that tell the variant of SKOS of an RDF file, from the most
 * to the least suitable one: plain SKOS, then the application profiles of SKOS of the EU. They are matched
 * with the underscores of the titles read as spaces, since the catalog writes both "SKOS_CORE" and "SKOS CORE".
 * A title that only says "SKOS AP" names the profile for acts, the only one of the two the catalog does not
 * tell apart.
 */
const VARIANT_ORDER = [/\bSKOS CORE\b/, /\bSKOS AP EU\b/, /\bSKOS AP( ACT)?\b/]

/**
 * What an identifier of a vocabulary in the catalog looks like when it can be a part of an address.
 */
export const PLAIN_IDENTIFIER = /^[A-Za-z0-9._-]+$/

/**
 * Start of the stable addresses of the files of the distributions at the Publications Office.
 * The address of a file is this, the identifier of the vocabulary, a folder and the name of the file. 
 * It does not name a version of the file, so it is not tied to one.
 */
const STABLE_DISTRIBUTION_URL = "https://publications.europa.eu/resource/distribution/"

/**
 * The folders of the stable addresses of the SKOS files, by the ending of the name of the file.
 */
const STABLE_FOLDERS: ReadonlyArray<readonly [suffix: string, folder: string]> = [
  ["-skos.rdf", "rdf/skos_core"],
  ["-skos-ap-act.rdf", "rdf/skos_ap_act"],
  ["-skos-ap-eu.rdf", "rdf/skos_ap_eu"],
]

/**
 * The stable address at the Publications Office of the SKOS file that the address from the catalog is the download
 * handler of (its parameter fileName names the file). Null when the address is not of the handler, names no file or
 * a file that is not one of the SKOS files, or when the identifier of the vocabulary cannot be a part of an address.
 * - identifier = identifier of the vocabulary in the catalog, such as "planned-availability"
 */
export function stableDistributionUrl(identifier: string, catalogUrl: string): string | null {
  if (!PLAIN_IDENTIFIER.test(identifier)) {
    return null
  }
  let handlerUrl: URL
  try {
    handlerUrl = new URL(catalogUrl)
  } catch {
    return null
  }
  const fileName = handlerUrl.searchParams.get("fileName")
  if (!handlerUrl.pathname.endsWith("/euvoc-download-handler") || fileName === null) {
    return null
  }
  const folder = STABLE_FOLDERS.find(([suffix]) => fileName.endsWith(suffix))?.[1]
  return folder === undefined
    ? null
    : `${STABLE_DISTRIBUTION_URL}${identifier}/${folder}/${encodeURIComponent(fileName)}`
}

/**
 * Short name of the format of a distribution, such as "RDF/XML".
 * - fileTypeIri = IRI of the file type, undefined when the distribution has none
 */
export function formatName(fileTypeIri: string | undefined): string {
  return fileTypeIri === undefined ? UNKNOWN_FORMAT : fileTypeName(fileTypeIri)
}

/**
 * Whether the data of a vocabulary distributed in the format are SKOS: they are in an RDF format.
 */
export function carriesSkos(format: string): boolean {
  return RDF_FORMATS.includes(format)
}

/**
 * Position of the format in the order of suitability, smaller is better.
 */
export function formatRank(format: string): number {
  return rankIn(FORMAT_ORDER, format)
}

/**
 * Position of the variant named in the title of the distribution in the order of suitability, smaller is better.
 * The English title is used, or the first one when there is none. A title that names no variant is the last.
 */
export function variantRank(title: LanguageString): number {
  const text = (title.en ?? Object.values(title)[0] ?? "").replaceAll("_", " ")
  const index = VARIANT_ORDER.findIndex((variant) => variant.test(text))
  return index === -1 ? VARIANT_ORDER.length : index
}
