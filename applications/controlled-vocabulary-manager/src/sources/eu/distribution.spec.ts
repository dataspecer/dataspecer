import { describe, expect, test } from "vitest"
import { carriesSkos, formatName, formatRank, stableDistributionUrl, variantRank } from "./distribution"

const FILE_TYPE = "http://publications.europa.eu/resource/authority/file-type/"

describe("formatName", () => {
  test("names the file types of the catalog", () => {
    expect(formatName(`${FILE_TYPE}RDF_XML`)).toBe("RDF/XML")
    expect(formatName(`${FILE_TYPE}RDF_TURTLE`)).toBe("Turtle")
    expect(formatName(`${FILE_TYPE}CSV`)).toBe("CSV")
  })

  test("uses the code of a file type without a name", () => {
    expect(formatName(`${FILE_TYPE}ZIP`)).toBe("ZIP")
    expect(formatName(`${FILE_TYPE}RDF`)).toBe("RDF")
  })

  test("names a distribution without a file type Other", () => {
    expect(formatName(undefined)).toBe("Other")
  })
})

describe("carriesSkos", () => {
  test("is true for the RDF formats including the generic RDF", () => {
    for (const format of ["RDF/XML", "Turtle", "RDF"]) {
      expect(carriesSkos(format)).toBe(true)
    }
  })

  test("is false for the other formats", () => {
    for (const format of ["CSV", "XML", "ZIP", "XLS", "XLSX", "JSON", "HTML", "Other"]) {
      expect(carriesSkos(format)).toBe(false)
    }
  })
})

describe("stableDistributionUrl", () => {
  const handler = (fileName: string, cellarUri = "") =>
    `https://op.europa.eu/o/opportal-service/euvoc-download-handler?cellarURI=${cellarUri}&fileName=${fileName}`
  const STABLE = "https://publications.europa.eu/resource/distribution/"

  test("puts each SKOS file in the folder of its variant", () => {
    expect(stableDistributionUrl("planned-availability", handler("planned-availability-skos.rdf")))
      .toBe(`${STABLE}planned-availability/rdf/skos_core/planned-availability-skos.rdf`)
    expect(stableDistributionUrl("country", handler("countries-skos-ap-act.rdf")))
      .toBe(`${STABLE}country/rdf/skos_ap_act/countries-skos-ap-act.rdf`)
    expect(stableDistributionUrl("eseg", handler("ESTAT-ESEG2016-skos-ap-eu.rdf")))
      .toBe(`${STABLE}eseg/rdf/skos_ap_eu/ESTAT-ESEG2016-skos-ap-eu.rdf`)
  })

  test("uses the file name, which can differ from the identifier", () => {
    expect(stableDistributionUrl("country", handler("countries-skos.rdf")))
      .toBe(`${STABLE}country/rdf/skos_core/countries-skos.rdf`)
  })

  test("gives the same address when the handler address names a version of the file", () => {
    const versioned = handler("number-fixed-skos.rdf", "http%3A%2F%2Fpublications.europa.eu%2Fresource%2Fcellar%2F2641c082.0001.03%2FDOC_1")
    expect(stableDistributionUrl("number-fixed", versioned)).toBe(stableDistributionUrl("number-fixed", handler("number-fixed-skos.rdf")))
  })

  test("encodes the file name", () => {
    expect(stableDistributionUrl("x", handler("a%20b%2Fc-skos.rdf"))).toBe(`${STABLE}x/rdf/skos_core/a%20b%2Fc-skos.rdf`)
  })

  test("gives null for a file that is not one of the SKOS files", () => {
    expect(stableDistributionUrl("x", handler("x.xml"))).toBeNull()
    expect(stableDistributionUrl("x", handler("x-skos.ttl"))).toBeNull()
    expect(stableDistributionUrl("x", handler("geonomChanges2021.ttl"))).toBeNull()
  })

  test("gives null for an address that is not of the download handler or names no file", () => {
    expect(stableDistributionUrl("x", "https://example.org/x-skos.rdf")).toBeNull()
    expect(stableDistributionUrl("x", "https://op.europa.eu/o/opportal-service/euvoc-download-handler?cellarURI=")).toBeNull()
    expect(stableDistributionUrl("x", "not an address")).toBeNull()
  })

  test("gives null for an identifier that cannot be a part of an address", () => {
    expect(stableDistributionUrl("a/b", handler("x-skos.rdf"))).toBeNull()
    expect(stableDistributionUrl("", handler("x-skos.rdf"))).toBeNull()
  })
})

describe("formatRank", () => {
  test("puts RDF/XML before Turtle, generic RDF, CSV, XML, JSON and the rest", () => {
    const formats = ["ZIP", "JSON", "XML", "CSV", "RDF", "Turtle", "RDF/XML"]
    expect([...formats].sort((a, b) => formatRank(a) - formatRank(b))).toEqual(
      ["RDF/XML", "Turtle", "RDF", "CSV", "XML", "JSON", "ZIP"],
    )
  })
})

describe("variantRank", () => {
  test("prefers plain SKOS to the application profiles", () => {
    const rank = (title: string) => variantRank({ en: `Countries ${title} distribution` })
    expect(rank("SKOS_CORE")).toBeLessThan(rank("SKOS_AP_EU"))
    expect(rank("SKOS_AP_EU")).toBeLessThan(rank("SKOS_AP_ACT"))
    expect(rank("SKOS_AP_ACT")).toBeLessThan(rank("IMMC_V3"))
  })

  test("reads the variant written with spaces as the one written with underscores", () => {
    const rank = (title: string) => variantRank({ en: `Dataset status ${title} distribution` })
    expect(rank("SKOS CORE")).toBe(rank("SKOS_CORE"))
    expect(rank("SKOS AP EU")).toBe(rank("SKOS_AP_EU"))
    expect(rank("SKOS AP ACT")).toBe(rank("SKOS_AP_ACT"))
    expect(rank("SKOS CORE")).toBeLessThan(rank("SKOS AP EU"))
  })

  test("reads a title with only SKOS AP as the profile for acts", () => {
    const rank = (title: string) => variantRank({ en: `Scoring ${title} distribution` })
    expect(rank("SKOS AP")).toBe(rank("SKOS_AP_ACT"))
    expect(rank("SKOS AP")).toBeGreaterThan(rank("SKOS_AP_EU"))
    expect(rank("SKOS AP")).toBeLessThan(rank("XML"))
  })

  test("ranks the XML distribution after every SKOS variant", () => {
    expect(variantRank({ en: "Dataset status XML distribution" })).toBe(3)
  })

  test("falls back to the first title when there is no English one", () => {
    expect(variantRank({ cs: "Země SKOS_CORE distribuce" })).toBe(0)
  })

  test("ranks a distribution without a title last", () => {
    expect(variantRank({})).toBe(3)
  })
})
