import * as N3 from "n3";
import { describe, expect, test } from "vitest";
import { DEFAULT_CONTROLLED_VOCABULARY, type ControlledVocabulary } from "@dataspecer/controlled-vocabulary-model";
import { dsvToRdf } from "./dsv-to-rdf.ts";
import type { ApplicationProfile } from "./dsv-model.ts";
import { DSV, DSV_USAGE_EXPECTATION, RDF } from "./vocabulary.ts";
import { createDefaultApplicationProfileBuilder } from "./default-dsv-model-builder.ts";

const PROFILE_IRI = "http://example.com/profile";
const CATALOG_IRI = "http://example.com/controlled-vocabulary-catalog/package-1";
const DSV_CONTROLLED_VOCABULARIES = "https://w3id.org/dsv/cv#controlledVocabularies";

const profile: ApplicationProfile = {
  iri: PROFILE_IRI,
  classProfiles: [],
  datatypePropertyProfiles: [],
  objectPropertyProfiles: [],
} as unknown as ApplicationProfile;

const vocabulary: ControlledVocabulary = {
  ...DEFAULT_CONTROLLED_VOCABULARY,
  id: "voc-1",
  title: { en: "Vocabulary" },
  references: "http://example.com/scheme",
};

async function parse(configuration: Parameters<typeof dsvToRdf>[1]): Promise<N3.Quad[]> {
  return new N3.Parser().parse(await dsvToRdf(profile, configuration));
}

function linksFromProfile(quads: N3.Quad[]): string[] {
  return quads
    .filter((quad) => quad.subject.value === PROFILE_IRI && quad.predicate.value === DSV_CONTROLLED_VOCABULARIES)
    .map((quad) => quad.object.value);
}

describe("dsvToRdf controlled vocabulary catalog link", () => {

  test("The application profile links to the embedded catalog.", async () => {
    const quads = await parse({
      controlledVocabularies: [vocabulary],
      controlledVocabularyCatalogIri: CATALOG_IRI,
    });

    expect(linksFromProfile(quads)).toStrictEqual([CATALOG_IRI]);
    // The linked resource is the catalog written into the same document.
    expect(quads.some((quad) => quad.subject.value === CATALOG_IRI
      && quad.predicate.value === RDF.type.value
      && quad.object.value === "http://www.w3.org/ns/dcat#Catalog")).toBe(true);
    expect(quads.some((quad) => quad.subject.value === PROFILE_IRI
      && quad.predicate.value === RDF.type.value
      && quad.object.value === DSV.ApplicationProfile.value)).toBe(true);
  });

  test("The link uses the dsv-cv prefix even without assignments.", async () => {
    const turtle = await dsvToRdf(profile, {
      controlledVocabularies: [vocabulary],
      controlledVocabularyCatalogIri: CATALOG_IRI,
    });

    expect(turtle).toContain("@prefix dsv-cv: <https://w3id.org/dsv/cv#>.");
    expect(turtle).toContain("dsv-cv:controlledVocabularies");
  });

  test("There is no link without controlled vocabularies to embed.", async () => {
    expect(linksFromProfile(await parse({ controlledVocabularyCatalogIri: CATALOG_IRI }))).toStrictEqual([]);
    expect(linksFromProfile(await parse({ controlledVocabularies: [], controlledVocabularyCatalogIri: CATALOG_IRI }))).toStrictEqual([]);
  });

  test("There is no link without a catalog IRI.", async () => {
    expect(linksFromProfile(await parse({ controlledVocabularies: [vocabulary] }))).toStrictEqual([]);
  });

});

describe("dsvToRdf controlled vocabulary assignment", () => {

  test("Writes the assignment with DSV-CV terms and dct:replaces.", async () => {
    const builder = createDefaultApplicationProfileBuilder({ iri: PROFILE_IRI });
    builder.classProfile({
      iri: "http://example.com/class-1",
      controlledVocabularyAssignments: [{
        iri: "http://example.com/assignment-1",
        controlledVocabularyIri: "http://example.com/vocabulary",
        usageExpectationIri: DSV_USAGE_EXPECTATION.may,
        replacesIri: "http://example.com/assignment-0",
      }],
    });

    const quads = new N3.Parser().parse(await dsvToRdf(builder.build(), {}));

    const actual = Object.fromEntries(quads
      .filter((quad) => quad.subject.value === "http://example.com/assignment-1")
      .map((quad) => [quad.predicate.value, quad.object.value]));
    expect(actual).toStrictEqual({
      [RDF.type.value]: "https://w3id.org/dsv/cv#Assignment",
      "https://w3id.org/dsv/cv#classProfile": "http://example.com/class-1",
      "https://w3id.org/dsv/cv#controlledVocabulary": "http://example.com/vocabulary",
      "https://w3id.org/dsv/cv#usageExpectation": "https://w3id.org/dsv/cv/usage-expectation#may",
      "http://purl.org/dc/terms/replaces": "http://example.com/assignment-0",
    });
  });

});
